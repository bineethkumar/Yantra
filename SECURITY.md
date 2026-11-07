# Yantra security design

Target: OWASP ASVS 4.0 Level 2 for the web app, with isolation per company.

## 1. Isolation per company

- Each company has its **own Supabase project** (Postgres, Auth, Storage) in the
  region chosen at signup, and its **own Vercel project**. There is no shared
  business database and no `company_id` filter to get wrong.
- The control center database holds only the registry (where each company lives,
  plan, versions). It never stores business data or companies' service keys.
- The control center web app holds **no cloud admin tokens**. Provisioning and
  migrations run from `scripts/` on an operator machine.
- A company's service-role key lives only in that company's Vercel project as a
  *sensitive* (write-only) variable.

## 2. Sign-in and two-step verification

- Supabase Auth with TOTP two-step sign-in (RFC 6238). Roles marked "require
  two-step" (always: owner, admin, anyone with settings/users admin, payroll or
  cost access) are sent to set it up and to enter a code on every sign-in.
- **The database enforces it too**: every protected table has a restrictive RLS
  policy `mfa_gate` that checks the JWT `aal` claim, so an aal1 session for such a
  role reads and writes nothing, even through the API directly.
- Passwords: 12+ characters with upper, lower and a number; breached-password check
  on; changing a password needs recent authentication.
- Sessions: 1-hour access tokens, refresh-token rotation with reuse detection,
  re-sign-in every 14 days, 3 days of inactivity ends a session. "Sign out of all
  devices" in My security.
- Sign-in errors are generic (no account enumeration). Rate limits: 5 sign-ins per
  15 min per IP+email, 6 two-step attempts per 10 min, 120 actions per minute per user,
  30 public-link requests per minute per IP. Put Vercel Firewall rate rules in front
  for the network layer.
- No public sign-up: people join by invite. Deactivating a person bans the auth user
  and RLS ignores inactive profiles.
- The control center requires two-step sign-in for every admin, always
  (`is_platform_admin()` is false without `aal2`).

## 3. Authorization

- Role matrix (module × none/view/edit/approve/admin) plus flags (`see_costs`,
  `see_all_time`, `run_payroll`, `manage_branding`).
- Checked **twice**: in every Server Action (`secureAction`) and in Postgres RLS
  (`has_permission`, `has_flag`, `module_enabled`). Turning a module off hides its
  data at the database.
- Costs (unit cost, markup) are behind a separate `costs_gate` policy.
- Money-critical steps are single `security definer` functions with their own
  permission + two-step checks: `send_pay_app` (creates the invoice atomically, refuses
  mismatched totals and double billing), `record_payment`, `approve_change_order`,
  `award_bid`, `next_document_number`, `start_conversation`.

## 4. Data integrity

- No hard deletes: `DELETE`/`TRUNCATE` revoked on business tables. Records are voided
  with a reason.
- Sent proposals, pay apps and invoices are locked by triggers; only payment progress,
  viewed time, QuickBooks id and voiding are allowed after sending.
- Time punches are append-only; managers add corrections with a reason.
- Chat messages can't be deleted; edits may change only the text and are marked.
- Money is stored in integer cents; all totals are recomputed on the server from
  saved data (browser numbers are previews only).
- **Audit log**: every insert/update on business tables is recorded by trigger with
  actor, two-step level and changed fields. `UPDATE`/`DELETE` on the log are revoked
  for everyone, including owners. Exports, sign-ins and settings changes are logged too.

## 5. Encryption

- In transit: TLS 1.2+ everywhere (Vercel, Supabase). HSTS with preload, 2 years.
- At rest: Supabase encrypts databases, backups and storage with AES-256.
- **Field-level**: payroll IDs and phone numbers are encrypted in the app with
  AES-256-GCM (random 96-bit IV, 128-bit tag) before they reach the database. The
  additional authenticated data binds each value to its person and field, so a value
  copied to another row won't decrypt. Format `v1:iv:tag:ciphertext` supports key
  rotation: add `FIELD_ENCRYPTION_KEY_V2`, set `FIELD_ENCRYPTION_ACTIVE=v2`, re-save;
  old values stay readable until rewritten. Only masked values reach the browser.
- Clock-station PINs are hashed with scrypt and a per-PIN salt; compared in constant time.
- Keys come from environment variables only and are never logged. The provisioning
  script writes each new field key once to a 0600 file under `.secrets/` (git-ignored)
  for your password manager. **If a field key is lost, those fields can't be recovered.**

## 6. Web hardening

- Per-request CSP with nonce and `strict-dynamic`; `object-src 'none'`,
  `frame-ancestors 'none'`, `form-action 'self'`, connect only to the company's own
  Supabase.
- `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, permissions policy,
  COOP/CORP, `Cache-Control: private, no-store` on app pages, `poweredByHeader` off.
- Server Actions verify Origin/Host (CSRF). Redirect targets after sign-in are
  checked (no open redirects).
- All input validated with zod; unknown fields dropped; database errors are not
  shown to users except for intended messages.
- Uploads: allow-list of types, checked against real file signatures, size limits,
  random storage paths, private bucket, 60-second signed links. SVG logos are refused.
- CSV exports neutralize formula injection.
- Public token links use 192-bit random tokens, validated and rate-limited; the
  tables behind them are not exposed, only narrow functions.

## 7. Support access

Yantra staff can reach a company's data only through a support grant: reason
required (10+ characters), expires after 1 hour, recorded in the control audit log.

## 8. Operations checklist

- [ ] Supabase: enable Point-in-Time Recovery on paid companies; daily backups are on by default.
- [ ] Supabase: network restrictions on the database port; SSL enforcement on.
- [ ] Vercel: Firewall rate-limit rules for `/login`, `/mfa/*`, `/pay/*`, `/s/*`.
- [ ] Vercel: deployment protection on preview URLs.
- [ ] Email: SPF, DKIM and DMARC for the sending domain.
- [ ] Rotate field-encryption keys yearly and on staff changes.
- [ ] `npm run audit:deps` in CI; Dependabot on.
- [ ] Annual third-party penetration test before large customers.

## Reporting a vulnerability

Email security@yantra.app. Please don't test against other companies' sites.
