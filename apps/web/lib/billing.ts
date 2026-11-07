import "server-only";
import { computePayApp, type G702Summary, type JobBillingState, type SovLine, type SovLinePeriod } from "@yantra/core";
import type { supabaseServer } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof supabaseServer>>;

/** Contract to date, gross invoiced and retainage held for one job. All in cents. */
export async function jobBillingState(db: Db, jobId: string): Promise<JobBillingState & { original: number; approvedChanges: number }> {
  const [{ data: job }, { data: cos }, { data: invs }] = await Promise.all([
    db.from("jobs").select("original_contract").eq("id", jobId).single(),
    db.from("change_orders").select("amount").eq("job_id", jobId).eq("status", "approved"),
    db.from("invoices").select("gross, retainage_withheld, kind, total").eq("job_id", jobId).neq("status", "void").neq("status", "draft"),
  ]);
  const original = Number(job?.original_contract ?? 0);
  const approvedChanges = (cos ?? []).reduce((s, c) => s + Number(c.amount), 0);
  const billed = (invs ?? []).filter((i) => i.kind !== "retainage_release");
  const released = (invs ?? []).filter((i) => i.kind === "retainage_release").reduce((s, i) => s + Number(i.total), 0);
  return {
    original,
    approvedChanges,
    contractToDate: original + approvedChanges,
    invoicedGross: billed.reduce((s, i) => s + Number(i.gross), 0),
    retainageHeld: billed.reduce((s, i) => s + Number(i.retainage_withheld), 0) - released,
  };
}

/**
 * Everything needed to price a pay app on the server: SOV lines with D (previous
 * work) and previous stored materials rolled forward from the last sent pay app,
 * previous certificates (line 7), and the previous G and retainage totals.
 */
export async function payAppContext(db: Db, payAppId: string) {
  const { data: pa, error } = await db.from("pay_apps").select("*, jobs(id, job_no, name, original_contract, customer_id)").eq("id", payAppId).single();
  if (error || !pa) throw new Error("Pay application not found");
  const job = pa.jobs as { id: string; job_no: string; name: string; original_contract: number; customer_id: string | null };
  const [{ data: sov }, { data: earlier }, { data: lines }, { data: cos }] = await Promise.all([
    db.from("sov_lines").select("*").eq("job_id", job.id).eq("status", "active").order("position"),
    db.from("pay_apps").select("id, number, summary").eq("job_id", job.id).lt("number", pa.number).in("status", ["sent", "certified", "paid"]).order("number"),
    db.from("pay_app_lines").select("*").eq("pay_app_id", pa.id),
    db.from("change_orders").select("amount").eq("job_id", job.id).eq("status", "approved"),
  ]);
  const last = (earlier ?? []).at(-1);
  const { data: lastLines } = last ? await db.from("pay_app_lines").select("*").eq("pay_app_id", last.id) : { data: [] as never[] };
  const lastBySov = new Map((lastLines ?? []).map((l) => [l.sov_line_id as string, l]));
  const sovLines: SovLine[] = (sov ?? []).map((s) => {
    const prev = lastBySov.get(s.id);
    return {
      id: s.id, itemNo: s.item_no, description: s.description, scheduledValue: Number(s.scheduled_value),
      previousWork: prev ? Number(prev.previous_work) + Number(prev.this_period_work) : 0,
      previousStored: prev ? Number(prev.stored_now) : 0,
    };
  });
  const byLine = new Map((lines ?? []).map((l) => [l.sov_line_id as string, l]));
  const period: SovLinePeriod[] = sovLines.map((s) => ({
    lineId: s.id,
    thisPeriodWork: Number(byLine.get(s.id)?.this_period_work ?? 0),
    storedNow: Number(byLine.get(s.id)?.stored_now ?? s.previousStored),
  }));
  const summaries = (earlier ?? []).map((e) => e.summary as G702Summary | null).filter((x): x is G702Summary => Boolean(x));
  const previousCertificates = summaries.reduce((s, x) => s + x.currentPaymentDue, 0);
  const lastSummary = summaries.at(-1);
  const netChangeOrders = (cos ?? []).reduce((s, c) => s + Number(c.amount), 0);
  const retainage = { workPercent: Number(pa.retainage_work_percent), storedPercent: Number(pa.retainage_stored_percent) };
  const result = computePayApp({ originalContractSum: Number(job.original_contract), netChangeOrders, lines: sovLines, period, retainage, previousCertificates });
  return {
    payApp: pa as { id: string; number: number; period_to: string; status: string; retainage_work_percent: number; retainage_stored_percent: number; summary: G702Summary | null },
    job, sovLines, period, retainage, previousCertificates, netChangeOrders, result,
    previous: { totalCompletedAndStored: lastSummary?.totalCompletedAndStored ?? 0, totalRetainage: lastSummary?.totalRetainage ?? 0 },
  };
}
