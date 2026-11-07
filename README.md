# Yantra

Bids, proposals, jobs, AIA billing, invoices, time, chat and field work for
specialty contractors. Every company gets **its own database, its own storage and
its own web deployment**, so a problem at one company can never expose another.

```
apps/web        The company app (Next.js 16). One deployment per company.
apps/control    Yantra's control center: company registry, plans, waves, support access.
packages/core   Shared business math: money, proposal pricing, AIA G702/G703,
                invoice splits, permissions, time rules, numbering, modules. Unit tested.
supabase/tenant/migrations    The company database (RLS on every table, audit log, locks).
supabase/control/migrations   The control center database (no business data).
supabase/tests                SQL security tests (run against plain Postgres).
scripts/        Operator scripts: provision a company, roll out migrations in waves.
```

## What's in the company app

| Area | Highlights |
| --- | --- |
| Bids | Board by stage, search, new bid with automatic estimate number |
| Proposals | Split screen: line entry on the left, the QuickBooks-style estimate updating live on the right. Markup per line, project management, delivery, Standard or Virginia tax, show/hide qty and unit, (1) Installation, rounds (Proposal 1, 2… then Revision 1, 2… after award). Sent rounds are locked. |
| Jobs | Contract to date, change orders (approve adds them to the schedule of values), schedule of values that must equal the contract, job chat room |
| AIA billing | G703 entry by amount or % complete, live G702 summary, retainage. **Sending a pay app creates its invoice in the same database transaction**; the invoice total must equal G702 line 8 and a pay app can be invoiced only once. |
| Invoices | Splits: % of contract, fixed amount, by SOV line, remaining balance, retainage release. Live preview, send (locks it), customer link, record check/ACH/wire payments across invoices, void with reason. |
| Time | Web clock with location flag (never blocks), paid/unpaid breaks, weekly regular/overtime, time off requests and approvals, team view, payroll hours CSV (hours only, no job cost codes) |
| Chat | Job rooms, groups and direct messages in real time; record cards for invoices, pay apps, change orders and jobs |
| Field & workspace | Materials (request → approve → order → receive), documents with versions and expiry, assignments (recurring), incident reports, production board |
| Settings | Company details, branding (accent color, logo), numbering patterns, tax, retainage, modules per plan, role matrix with extra permissions, people (invite, deactivate, encrypted payroll ID), my security (2FA devices, password, sign out everywhere), audit log |
| Public pages | `/pay/<token>` invoice view for customers, `/s/<token>` submittal decision for architects |

The mobile app is not in this build.

## Run it locally

Requirements: Node 20.9+, a Supabase project (or the Supabase CLI for a local stack).

```bash
npm install --legacy-peer-deps
cp apps/web/.env.example apps/web/.env.local      # fill in the values
# Apply supabase/tenant/migrations/*.sql in order (SQL editor, psql or `supabase db push`)
npm run dev                                        # http://localhost:3000
```

First owner: create the user in Supabase Auth, then insert a `profiles` row with
`role_key = 'owner'` and a `company_settings` row. In production the provisioning
script does this for you.

Control center: create a second Supabase project, apply
`supabase/control/migrations`, add yourself to `platform_admins`, then
`cp apps/control/.env.example apps/control/.env.local` and `npm run dev:control`
(http://localhost:3100).

## Checks

```bash
npm test                         # core math (20 tests)
npm run typecheck                # all workspaces
# Database security tests on a throwaway Postgres 15+:
psql -d test -f supabase/tests/00_supabase_stub.sql
for f in supabase/tenant/migrations/*.sql; do psql -d test -v ON_ERROR_STOP=1 -f "$f"; done
psql -d test -v ON_ERROR_STOP=1 -f supabase/tests/01_security.sql   # → ALL SECURITY TESTS PASSED
```

Migrations are safe to re-run (verified by running them twice).

## Adding a company

1. Control center → New company (name, slug, plan, region, owner).
2. On an operator machine: `npm run tenant:create -- --job <id shown on the company page>`.
   See `scripts/README.md` for the tokens it needs.

## Shipping a schema change

1. Add `supabase/tenant/migrations/00NN_name.sql` (idempotent: `if not exists`, `drop … if exists`).
2. Run the SQL security tests.
3. Add a release in the control center.
4. `npm run tenants:migrate -- --wave 0`, then waves 1, 2, 3. A failure stops the rollout.

See `SECURITY.md` for the security design.
