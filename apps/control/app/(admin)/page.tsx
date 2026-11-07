import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { Empty, Kpis, PageHeader, Status, Td, Th } from "@/components/ui";

export const metadata = { title: "Companies" };
const TONE = { provisioning: "info", trial: "info", active: "good", past_due: "warn", paused: "muted", offboarded: "muted" } as const;

export default async function TenantsPage() {
  await requireAdmin();
  const db = await supabaseServer();
  const [{ data: tenants }, { data: latest }] = await Promise.all([
    db.from("tenants").select("id, slug, name, plan, status, region, schema_version, app_version, release_wave, created_at").order("created_at", { ascending: false }),
    db.from("releases").select("version, schema_version").order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const list = tenants ?? [];
  const behind = list.filter((t) => latest && t.schema_version !== latest.schema_version && t.status !== "offboarded").length;
  return (
    <>
      <PageHeader eyebrow="Yantra control" title="Companies" />
      <Kpis items={[
        { label: "Companies", value: String(list.length) },
        { label: "Active", value: String(list.filter((t) => t.status === "active").length), tone: "good" },
        { label: "Trial", value: String(list.filter((t) => t.status === "trial").length) },
        { label: "Behind latest schema", value: String(behind), tone: behind ? "warn" : undefined, note: latest ? `latest ${latest.schema_version}` : undefined },
      ]} />
      <p className="text-sm text-muted">Each company has its own database, storage and web deployment. This registry holds where they are, never their business data.</p>
      {!list.length ? <Empty title="No companies yet" /> : (
        <div className="overflow-x-auto rounded-ui border border-line bg-white">
          <table className="w-full text-sm">
            <thead><tr><Th>Company</Th><Th>Slug</Th><Th>Plan</Th><Th>Region</Th><Th>Schema</Th><Th>Wave</Th><Th>Status</Th></tr></thead>
            <tbody>
              {list.map((t) => (
                <tr key={t.id} className="border-t border-line-2 hover:bg-band">
                  <Td><Link href={`/tenants/${t.id}`} className="font-medium underline-offset-2 hover:underline">{t.name}</Link></Td>
                  <Td mono>{t.slug}</Td>
                  <Td className="capitalize">{t.plan}</Td>
                  <Td mono>{t.region}</Td>
                  <Td mono className={latest && t.schema_version !== latest.schema_version ? "text-warn" : ""}>{t.schema_version ?? "—"}</Td>
                  <Td mono>{t.release_wave ?? ""}</Td>
                  <Td><Status tone={TONE[t.status as keyof typeof TONE] ?? "muted"}>{t.status.replace("_", " ")}</Status></Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
