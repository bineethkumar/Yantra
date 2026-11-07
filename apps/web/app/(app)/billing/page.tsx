import Link from "next/link";
import { formatUSD } from "@yantra/core";
import { requirePermission } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { one } from "@/lib/rel";
import { Empty, PageHeader, Status, Td, Th } from "@/components/ui";

export const metadata = { title: "Billing" };

export default async function BillingPage() {
  await requirePermission("billing", "view");
  const db = await supabaseServer();
  const { data } = await db.from("pay_apps").select("id, number, period_to, status, summary, jobs(id, job_no, name)").neq("status", "void").order("period_to", { ascending: false }).limit(200);
  const drafts = (data ?? []).filter((p) => p.status === "draft");
  return (
    <>
      <PageHeader eyebrow="Money · AIA" title="Pay applications" />
      {drafts.length ? <p className="text-sm text-muted">{drafts.length} draft{drafts.length > 1 ? "s" : ""} waiting to be sent.</p> : null}
      {!data?.length ? (
        <Empty title="No pay applications yet">Open a job, set up its schedule of values, then start a pay application.</Empty>
      ) : (
        <div className="overflow-x-auto rounded-ui border border-line bg-white">
          <table className="w-full text-sm">
            <thead><tr><Th>Job</Th><Th>Application</Th><Th>Period to</Th><Th right>Completed & stored</Th><Th right>Payment due</Th><Th>Status</Th></tr></thead>
            <tbody>
              {data.map((p) => {
                const j = one(p.jobs as unknown as { id: string; job_no: string; name: string } | null);
                const s = p.summary as { totalCompletedAndStored: number; currentPaymentDue: number } | null;
                return (
                  <tr key={p.id} className="border-t border-line-2 hover:bg-band">
                    <Td><Link href={`/jobs/${j?.id}`} className="font-mono">{j?.job_no}</Link> <span className="text-muted">{j?.name}</span></Td>
                    <Td><Link href={`/billing/${p.id}`} className="font-medium underline-offset-2 hover:underline">#{p.number}</Link></Td>
                    <Td>{p.period_to}</Td>
                    <Td right mono>{s ? formatUSD(s.totalCompletedAndStored) : "—"}</Td>
                    <Td right mono>{s ? formatUSD(s.currentPaymentDue) : "—"}</Td>
                    <Td><Status tone={p.status === "draft" ? "muted" : p.status === "paid" ? "good" : "info"}>{p.status}</Status></Td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
