import { requirePermission } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { Empty, PageHeader, Td, Th } from "@/components/ui";

export const metadata = { title: "Audit log" };

const TABLES = ["bids", "proposals", "proposal_lines", "jobs", "change_orders", "sov_lines", "pay_apps", "invoices", "payments", "time_punches", "time_off_requests", "company_settings", "roles", "profiles", "enabled_modules"];

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ table?: string; action?: string; record?: string; before?: string }> }) {
  await requirePermission("audit", "view");
  const sp = await searchParams;
  const db = await supabaseServer();
  let q = db.from("audit_log").select("id, at, actor, actor_aal, table_name, record_id, action, changes, ip").order("id", { ascending: false }).limit(100);
  if (sp.table && TABLES.includes(sp.table)) q = q.eq("table_name", sp.table);
  if (sp.action && /^[a-z_]{3,20}$/.test(sp.action)) q = q.eq("action", sp.action);
  if (sp.record && /^[0-9a-zA-Z-]{1,64}$/.test(sp.record)) q = q.eq("record_id", sp.record);
  if (sp.before && /^\d+$/.test(sp.before)) q = q.lt("id", Number(sp.before));
  const [{ data: rows }, { data: people }] = await Promise.all([q, db.from("profiles").select("user_id, full_name")]);
  const names = new Map((people ?? []).map((p) => [p.user_id, p.full_name]));
  const last = rows?.at(-1);
  const qs = (extra: Record<string, string>) => new URLSearchParams({ ...(sp.table ? { table: sp.table } : {}), ...(sp.action ? { action: sp.action } : {}), ...(sp.record ? { record: sp.record } : {}), ...extra }).toString();

  return (
    <>
      <PageHeader eyebrow="Security" title="Audit log" />
      <p className="text-sm text-muted">Every change is recorded here and can't be edited or removed, not even by owners.</p>
      <form className="flex flex-wrap gap-2" action="/audit">
        <select name="table" defaultValue={sp.table ?? ""} aria-label="Table" className="min-h-[40px] rounded-ui border border-line bg-white px-3 text-sm"><option value="">All records</option>{TABLES.map((t) => <option key={t} value={t}>{t.replace(/_/g, " ")}</option>)}</select>
        <select name="action" defaultValue={sp.action ?? ""} aria-label="Action" className="min-h-[40px] rounded-ui border border-line bg-white px-3 text-sm"><option value="">All actions</option>{["insert", "update", "void", "approve", "send", "login", "export", "setting", "support_access"].map((a) => <option key={a}>{a}</option>)}</select>
        <input name="record" defaultValue={sp.record ?? ""} placeholder="Record ID" aria-label="Record ID" className="min-h-[40px] w-72 rounded-ui border border-line bg-white px-3 font-mono text-sm" />
        <button type="submit" className="min-h-[40px] rounded-ui border border-ink px-4 text-sm font-medium">Filter</button>
      </form>
      {!rows?.length ? <Empty title="No entries" /> : (
        <div className="overflow-x-auto rounded-ui border border-line bg-white">
          <table className="w-full text-[13px]">
            <thead><tr><Th>When</Th><Th>Who</Th><Th>Action</Th><Th>Record</Th><Th>Changes</Th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line-2 align-top">
                  <Td className="whitespace-nowrap">{new Date(r.at).toLocaleString("en-US")}</Td>
                  <Td>{r.actor ? names.get(r.actor) ?? "Former user" : "System"}{r.actor_aal === "aal2" ? <span className="caps-sm ml-1.5 text-good">2FA</span> : null}{r.ip ? <span className="block font-mono text-[11px] text-muted">{String(r.ip)}</span> : null}</Td>
                  <Td className="font-medium">{r.action}</Td>
                  <Td><span className="capitalize">{r.table_name.replace(/_/g, " ")}</span>{r.record_id ? <a href={`/audit?record=${r.record_id}`} className="block font-mono text-[11px] text-muted hover:underline">{r.record_id.slice(0, 13)}</a> : null}</Td>
                  <Td><code className="block max-w-[520px] whitespace-pre-wrap break-all text-[11px] text-muted">{summarize(r.changes)}</code></Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows && rows.length === 100 && last ? <a href={`/audit?${qs({ before: String(last.id) })}`} className="self-start text-sm underline underline-offset-2">Older entries</a> : null}
    </>
  );
}

const HIDDEN = /(_enc|pin_hash|token|password|secret)$/;
function summarize(changes: unknown): string {
  if (!changes || typeof changes !== "object") return "";
  return Object.entries(changes as Record<string, unknown>)
    .filter(([k]) => !HIDDEN.test(k))
    .slice(0, 12)
    .map(([k, v]) => {
      const val = v && typeof v === "object" && "from" in (v as object) ? `${JSON.stringify((v as { from: unknown }).from)} → ${JSON.stringify((v as { to: unknown }).to)}` : JSON.stringify(v);
      return `${k}: ${String(val).slice(0, 120)}`;
    })
    .join("\n");
}
