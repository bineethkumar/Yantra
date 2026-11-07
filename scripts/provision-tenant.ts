/**
 * Provisions one company on its own infrastructure:
 *   1. a new Supabase project (own Postgres, auth, storage) in the chosen region
 *   2. every tenant migration (RLS, audit log, locks), tracked per version
 *   3. auth hardening: TOTP two-step sign-in on, 12+ char passwords, leaked-password
 *      check, short sessions, no public sign-ups
 *   4. company settings, plan modules, and an invite for the owner
 *   5. its own Vercel project with sensitive env vars, domain and a production deploy
 *
 * Usage (operator machine):  npm run tenant:create -- --job <provisioning job id>
 * Needs: CONTROL_SUPABASE_URL, CONTROL_SERVICE_ROLE_KEY, SUPABASE_ACCESS_TOKEN,
 *        SUPABASE_ORG_ID, VERCEL_TOKEN, YANTRA_GITHUB_REPO_ID, [VERCEL_TEAM_ID], [YANTRA_GIT_REF]
 * Re-running a failed job resumes: each step checks what already exists.
 */
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MODULE_CATALOG, planIncludes, type Plan } from "../packages/core/src/index";
import { arg, control, migrateTenant, need, sleep, supabaseMgmt, vercel } from "./lib";

interface Tenant { id: string; slug: string; name: string; plan: Plan; region: string; status: string; supabase_project_ref: string | null; supabase_url: string | null; vercel_project_id: string | null }
interface Job { id: string; tenant_id: string; kind: string; status: string; log: { at: string; msg: string; owner?: { email: string; name: string } }[] }

const ctl = control();
const jobId = arg("job");
if (!jobId || !/^[0-9a-f-]{36}$/.test(jobId)) { console.error("Usage: npm run tenant:create -- --job <uuid>"); process.exit(2); }

const [job] = await ctl.get<Job[]>(`provisioning_jobs?id=eq.${jobId}&select=*`);
if (!job || job.kind !== "create") { console.error("Job not found or not a create job."); process.exit(2); }
const [tenant] = await ctl.get<Tenant[]>(`tenants?id=eq.${job.tenant_id}&select=*`);
if (!tenant) { console.error("Tenant not found."); process.exit(2); }
const owner = job.log.find((l) => l.owner)?.owner;
if (!owner) { console.error("Owner details missing from the job."); process.exit(2); }

const log = job.log.slice();
async function step(name: string, msg: string) {
  console.log(`▸ ${msg}`);
  log.push({ at: new Date().toISOString(), msg });
  await ctl.patch(`provisioning_jobs?id=eq.${job!.id}`, { step: name, log, status: "running" });
}

try {
  // 1. Supabase project -------------------------------------------------------
  let ref = tenant.supabase_project_ref;
  if (!ref) {
    await step("supabase_create", `Creating Supabase project in ${tenant.region}`);
    const p = await supabaseMgmt.createProject({ name: `yantra-${tenant.slug}`, organization_id: need("SUPABASE_ORG_ID"), region: tenant.region, db_pass: randomBytes(24).toString("base64url") });
    ref = p.ref ?? p.id;
    await ctl.patch(`tenants?id=eq.${tenant.id}`, { supabase_project_ref: ref, supabase_url: `https://${ref}.supabase.co` });
  }
  await step("supabase_wait", "Waiting for the database to come up");
  for (let i = 0; i < 90; i++) {
    const s = await supabaseMgmt.project(ref);
    if (s.status === "ACTIVE_HEALTHY") break;
    if (i === 89) throw new Error(`Project not healthy after 15 minutes (status ${s.status})`);
    await sleep(10_000);
  }
  const keys = await supabaseMgmt.apiKeys(ref);
  const anon = keys.find((k) => k.name === "anon")?.api_key;
  const service = keys.find((k) => k.name === "service_role")?.api_key;
  if (!anon || !service) throw new Error("Could not read project API keys");
  const url = `https://${ref}.supabase.co`;
  const site = `https://${tenant.slug}.yantra.app`;
  await ctl.patch(`tenants?id=eq.${tenant.id}`, { supabase_anon_key: anon });

  // 2. Migrations -------------------------------------------------------------
  await step("migrate", "Running tenant migrations");
  const version = await migrateTenant(ref, (m) => console.log(`  ${m}`));
  await ctl.patch(`tenants?id=eq.${tenant.id}`, { schema_version: version });

  // 3. Auth hardening ---------------------------------------------------------
  await step("auth", "Hardening sign-in (two-step, password rules, sessions)");
  await supabaseMgmt.authConfig(ref, {
    site_url: site,
    uri_allow_list: `${site}/**`,
    disable_signup: true,                       // people join only by invite
    mfa_totp_enroll_enabled: true,
    mfa_totp_verify_enabled: true,
    mfa_max_enrolled_factors: 5,
    password_min_length: 12,
    password_required_characters: "abcdefghijklmnopqrstuvwxyz:ABCDEFGHIJKLMNOPQRSTUVWXYZ:0123456789",
    password_hibp_enabled: true,                // refuse passwords seen in breaches
    security_update_password_require_reauthentication: true,
    security_refresh_token_reuse_interval: 10,
    refresh_token_rotation_enabled: true,
    jwt_exp: 3600,
    sessions_timebox: 60 * 60 * 24 * 14,        // re-sign-in at least every 14 days
    sessions_inactivity_timeout: 60 * 60 * 24 * 3,
    mailer_otp_exp: 900,
    rate_limit_email_sent: 30,
    external_email_enabled: true,
    external_phone_enabled: false,
  });

  // 4. Company data -----------------------------------------------------------
  await step("seed", "Saving company settings, modules and inviting the owner");
  const tenantRest = async (path: string, init: RequestInit) => {
    const res = await fetch(`${url}${path}`, { ...init, headers: { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=representation", ...(init.headers ?? {}) } });
    const text = await res.text();
    if (!res.ok) throw new Error(`${path} failed (${res.status}): ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  };
  await tenantRest("/rest/v1/company_settings", { method: "POST", body: JSON.stringify({ id: true, name: tenant.name }) });
  await tenantRest("/rest/v1/enabled_modules", { method: "POST", body: JSON.stringify([
    ...MODULE_CATALOG.map((m) => ({ key: m.key, enabled: planIncludes(tenant.plan, m) && !m.addOn })),
    // Always-on areas that aren't switchable modules but are gated by module_enabled() in RLS.
    ...["payments", "settings", "users", "audit"].map((key) => ({ key, enabled: true })),
  ]) });
  let ownerId: string | undefined;
  try {
    const invited = await tenantRest("/auth/v1/invite", { method: "POST", body: JSON.stringify({ email: owner.email.toLowerCase(), data: {} }), headers: { Prefer: "" } });
    ownerId = invited?.id;
  } catch (e) {
    if (!/already/i.test(String(e))) throw e;
    const list = await tenantRest(`/auth/v1/admin/users?per_page=1000`, { method: "GET", headers: { Prefer: "" } });
    ownerId = (list?.users ?? []).find((u: { email: string }) => u.email === owner.email.toLowerCase())?.id;
  }
  if (!ownerId) throw new Error("Owner invite failed");
  await tenantRest("/rest/v1/profiles", { method: "POST", body: JSON.stringify({ user_id: ownerId, email: owner.email.toLowerCase(), full_name: owner.name, role_key: "owner" }) });

  // 5. Web deployment ---------------------------------------------------------
  let projectId = tenant.vercel_project_id;
  if (!projectId) {
    await step("vercel_create", "Creating the company's own web project");
    const p = await vercel.createProject({ name: `yantra-${tenant.slug}`, framework: "nextjs", rootDirectory: "apps/web", serverlessFunctionRegion: tenant.region.startsWith("us-west") ? "sfo1" : "iad1" });
    projectId = p.id;
    await ctl.patch(`tenants?id=eq.${tenant.id}`, { vercel_project_id: projectId });

    // Field-encryption key: generated here, stored as a sensitive (write-only) Vercel variable,
    // and written once to a 0600 file for the operator's password manager. Losing it = losing encrypted fields.
    const fieldKey = randomBytes(32).toString("base64");
    mkdirSync(join(import.meta.dirname, "..", ".secrets"), { recursive: true, mode: 0o700 });
    const keyFile = join(import.meta.dirname, "..", ".secrets", `${tenant.slug}-field-key-v1.txt`);
    writeFileSync(keyFile, `${fieldKey}\n`, { mode: 0o600, flag: "wx" });
    console.log(`  Field encryption key written to ${keyFile}. Move it to the password manager, then delete the file.`);

    await vercel.setEnv(projectId, [
      { key: "NEXT_PUBLIC_SUPABASE_URL", value: url },
      { key: "NEXT_PUBLIC_SUPABASE_ANON_KEY", value: anon },
      { key: "NEXT_PUBLIC_SITE_URL", value: site },
      { key: "YANTRA_PLAN", value: tenant.plan },
      { key: "SUPABASE_SERVICE_ROLE_KEY", value: service, sensitive: true },
      { key: "FIELD_ENCRYPTION_KEY_V1", value: fieldKey, sensitive: true },
      { key: "FIELD_ENCRYPTION_ACTIVE", value: "v1" },
    ]);
    await vercel.addDomain(projectId, `${tenant.slug}.yantra.app`);
  }
  await step("deploy", "Deploying");
  const d = await vercel.deploy(`yantra-${tenant.slug}`, need("YANTRA_GITHUB_REPO_ID"), process.env.YANTRA_GIT_REF ?? "main");
  console.log(`  Deployment ${d.id} → https://${d.url}`);

  await ctl.patch(`tenants?id=eq.${tenant.id}`, { status: "trial", vault_secret_ref: `vercel:${projectId}:SUPABASE_SERVICE_ROLE_KEY` });
  log.push({ at: new Date().toISOString(), msg: "Done" });
  await ctl.patch(`provisioning_jobs?id=eq.${job.id}`, { step: "done", status: "succeeded", log, finished_at: new Date().toISOString() });
  console.log(`✓ ${tenant.name} is ready at ${site}. The owner (${owner.email}) has an invite email.`);
} catch (e) {
  const msg = e instanceof Error ? e.message : String(e);
  // Never log keys: messages come from API error bodies, which don't echo secrets.
  log.push({ at: new Date().toISOString(), msg: `Failed: ${msg.slice(0, 300)}` });
  await ctl.patch(`provisioning_jobs?id=eq.${job.id}`, { status: "failed", log, finished_at: new Date().toISOString() }).catch(() => undefined);
  console.error(`✗ ${msg}`);
  process.exit(1);
}
