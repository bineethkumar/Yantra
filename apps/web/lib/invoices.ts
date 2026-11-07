import "server-only";
import type { SovBillable } from "@yantra/core";
import type { supabaseServer } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof supabaseServer>>;

/** SOV lines with what has already been invoiced against each (sent, non-void invoices). */
export async function invoiceSovBillables(db: Db, jobId: string): Promise<SovBillable[]> {
  const [{ data: sov }, { data: billed }] = await Promise.all([
    db.from("sov_lines").select("id, item_no, description, scheduled_value").eq("job_id", jobId).eq("status", "active").order("position"),
    db.from("invoice_lines").select("source_id, amount, invoices!inner(job_id, status)").eq("source_type", "sov_line").eq("invoices.job_id", jobId).not("invoices.status", "in", "(void)"),
  ]);
  const totals = new Map<string, number>();
  for (const b of billed ?? []) if (b.source_id) totals.set(b.source_id, (totals.get(b.source_id) ?? 0) + Number(b.amount));
  return (sov ?? []).map((s) => ({ id: s.id, label: `${s.item_no} ${s.description}`, scheduledValue: Number(s.scheduled_value), billedToDate: totals.get(s.id) ?? 0 }));
}
