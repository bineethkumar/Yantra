import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, PageHeader, Status, Td, Th } from "@/components/ui";
import { TenantControls } from "./tenant-controls";

export const metadata = { title: "Company" };

export default async function TenantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAdmin();
  const db = await supabaseServer();
  const { data: t } = await db.from("tenants").select("*").eq("id", id).maybeSingle();
  if (!t) notFound();
  const [{ data: jobs }, { data: domains }, { data: grants }, { data: audit }, { data: usage }] = await Promise.all([
    db.from("provisioning_jobs").select("id, kind, step, status, log, started_at, finished_at").eq("tenant_id", id).order("started_at", { ascending: false }).limit(20),
    db.from("tenant_domains").select("domain, is_primary, verified_at").eq("tenant_id", id),
    db.from("support_access_grants").select("id, reason, expires_at, created_at").eq("tenant_id", id).order("created_at", { ascending: false }).limit(10),
    db.from("control_audit").select("at, action, details").eq("tenant_id", id).order("at", { ascending: false }).limit(15),
    db.from("usage_daily").select("day, active_users, storage_mb").eq("tenant_id", id).order("day", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const now = new Date().toISOString();
  return (
    <>
      <PageHeader eyebrow={`Company · ${t.slug}`} title={t.name} actions={<Status tone={t.status === "active" ? "good" : t.status === "past_due" ? "warn" : "info"}>{t.status.replace("_", " ")}</Status>} />
      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="flex flex-col gap-6">
          <Card title="Infrastructure (isolated per company)">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
              {([
                ["Supabase project", t.supabase_project_ref], ["Supabase URL", t.supabase_url], ["Region", t.region], ["Vercel project", t.vercel_project_id],
                ["Schema version", t.schema_version], ["App version", t.app_version], ["Release wave", String(t.release_wave)], ["Service key", t.vault_secret_ref ? `in vault (${t.vault_secret_ref})` : "not set"],
                ["Active users (latest day)", usage ? String(usage.active_users) : "—"], ["Storage", usage ? `${usage.storage_mb} MB` : "—"],
              ] as const).map(([k, v]) => (
                <div key={k} className="flex flex-col border-b border-line-2 pb-1.5"><dt className="caps-sm text-muted">{k}</dt><dd className="break-all font-mono text-[13px]">{v ?? "—"}</dd></div>
              ))}
            </dl>
            <p className="mt-3 text-xs text-muted">Domains: {(domains ?? []).map((d) => `${d.domain}${d.is_primary ? " (primary)" : ""}${d.verified_at ? "" : " · unverified"}`).join(", ")}</p>
          </Card>
          <Card title="Provisioning and deploy jobs">
            <table className="w-full text-sm">
              <thead><tr><Th>Started</Th><Th>Kind</Th><Th>Step</Th><Th>Status</Th></tr></thead>
              <tbody>
                {(jobs ?? []).map((j) => (
                  <tr key={j.id} className="border-t border-line-2 align-top">
                    <Td className="whitespace-nowrap">{new Date(j.started_at).toLocaleString("en-US")}</Td>
                    <Td>{j.kind}</Td>
                    <Td><span className="font-mono text-xs">{j.step}</span>{(j.log as { msg: string }[]).slice(-3).map((l, i) => <span key={i} className="block text-xs text-muted">{l.msg}</span>)}</Td>
                    <Td><Status tone={j.status === "succeeded" ? "good" : j.status === "failed" ? "bad" : "info"}>{j.status}</Status></Td>
                  </tr>
                ))}
              </tbody>
            </table>
            {(jobs ?? []).some((j) => j.status === "running" && j.step === "queued") ? <p className="mt-3 rounded-ui bg-band px-3 py-2 font-mono text-xs">npm run tenant:create -- --job {(jobs ?? []).find((j) => j.step === "queued")?.id}</p> : null}
          </Card>
          <Card title="Recent control actions">
            {(audit ?? []).map((a, i) => <div key={i} className="flex justify-between border-t border-line-2 py-1.5 text-xs first:border-0"><span>{new Date(a.at).toLocaleString("en-US")}</span><span className="font-mono">{a.action}</span></div>)}
          </Card>
        </div>
        <aside className="flex flex-col gap-6">
          <TenantControls tenant={{ id: t.id, status: t.status, plan: t.plan, wave: t.release_wave }} />
          <Card title="Support access">
            <p className="mb-3 text-xs text-muted">Support can open a company&apos;s data only with a reason, for one hour. Every grant is logged here and in the company&apos;s own audit log.</p>
            {(grants ?? []).map((g) => (
              <div key={g.id} className="border-t border-line-2 py-1.5 text-xs first:border-0"><span className={g.expires_at > now ? "font-semibold text-warn" : "text-muted"}>{g.expires_at > now ? "ACTIVE until " : "Expired "}{new Date(g.expires_at).toLocaleTimeString("en-US")}</span><span className="block">{g.reason}</span></div>
            ))}
          </Card>
        </aside>
      </div>
    </>
  );
}
