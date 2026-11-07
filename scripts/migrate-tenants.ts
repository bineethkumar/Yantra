/**
 * Rolls schema migrations out to companies in waves, one company at a time.
 * Stops at the first failure so a bad migration never reaches more companies.
 *
 * Usage:  npm run tenants:migrate -- --wave 0            (internal test company first)
 *         npm run tenants:migrate -- --wave 1 [--dry-run]
 *         npm run tenants:migrate -- --tenant <slug>
 */
import { arg, control, migrateTenant, migrationFiles } from "./lib";

interface Tenant { id: string; slug: string; name: string; status: string; release_wave: number; schema_version: string | null; supabase_project_ref: string | null }

const ctl = control();
const wave = arg("wave");
const only = arg("tenant");
const dry = process.argv.includes("--dry-run");
if (wave == null && !only) { console.error("Pass --wave <0-3> or --tenant <slug>."); process.exit(2); }

const latest = migrationFiles().at(-1)?.version ?? "0000";
const filter = only ? `slug=eq.${encodeURIComponent(only)}` : `release_wave=eq.${Number(wave)}`;
const tenants = await ctl.get<Tenant[]>(`tenants?${filter}&status=in.(trial,active,past_due,paused)&select=id,slug,name,status,release_wave,schema_version,supabase_project_ref&order=slug`);
const pending = tenants.filter((t) => t.supabase_project_ref && (t.schema_version ?? "0000") < latest);
console.log(`Latest schema ${latest}. ${pending.length} of ${tenants.length} companies need it.`);
if (dry) { for (const t of pending) console.log(`  would migrate ${t.slug} (${t.schema_version ?? "none"} → ${latest})`); process.exit(0); }

for (const t of pending) {
  const [job] = await ctl.post<{ id: string }[]>("provisioning_jobs", { tenant_id: t.id, kind: "migrate", step: "running", log: [{ at: new Date().toISOString(), msg: `Migrating to ${latest}` }] });
  const log: { at: string; msg: string }[] = [];
  try {
    const v = await migrateTenant(t.supabase_project_ref!, (m) => { console.log(`  [${t.slug}] ${m}`); log.push({ at: new Date().toISOString(), msg: m }); });
    await ctl.patch(`tenants?id=eq.${t.id}`, { schema_version: v });
    await ctl.patch(`provisioning_jobs?id=eq.${job!.id}`, { step: "done", status: "succeeded", log, finished_at: new Date().toISOString() });
    console.log(`✓ ${t.slug} → ${v}`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    log.push({ at: new Date().toISOString(), msg: `Failed: ${msg.slice(0, 300)}` });
    await ctl.patch(`provisioning_jobs?id=eq.${job!.id}`, { status: "failed", log, finished_at: new Date().toISOString() });
    console.error(`✗ ${t.slug}: ${msg}\nStopped. No further companies were touched.`);
    process.exit(1);
  }
}
console.log("Wave complete.");
