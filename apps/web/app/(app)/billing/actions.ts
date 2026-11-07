"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { invoiceFromPayApp } from "@yantra/core";
import { secureAction, UserError } from "@/lib/action";
import { payAppContext } from "@/lib/billing";

const saveSchema = z.object({
  payAppId: z.uuid(),
  retainagePercent: z.coerce.number().min(0).max(50),
  lines: z.array(z.object({ sovLineId: z.uuid(), thisPeriodWork: z.coerce.number().int().min(0).max(1e12), storedNow: z.coerce.number().int().min(0).max(1e12) })).max(400),
});

/** Saves this period's entries (column E and F). D is always rolled forward on the server. */
export const savePayApp = secureAction({ module: "billing", level: "edit", schema: saveSchema }, async ({ payAppId, retainagePercent, lines }, { db }) => {
  const ctx = await payAppContext(db, payAppId);
  if (ctx.payApp.status !== "draft") throw new UserError("This pay application was already sent and is locked.");
  const prevBySov = new Map(ctx.sovLines.map((s) => [s.id, s.previousWork]));
  const u = await db.from("pay_apps").update({ retainage_work_percent: retainagePercent, retainage_stored_percent: retainagePercent }).eq("id", payAppId).eq("status", "draft");
  if (u.error) throw new Error(u.error.message);
  const rows = lines
    .filter((l) => prevBySov.has(l.sovLineId))
    .map((l) => ({ pay_app_id: payAppId, sov_line_id: l.sovLineId, previous_work: prevBySov.get(l.sovLineId) ?? 0, this_period_work: l.thisPeriodWork, stored_now: l.storedNow }));
  if (rows.length) {
    const r = await db.from("pay_app_lines").upsert(rows, { onConflict: "pay_app_id,sov_line_id" });
    if (r.error) throw new Error(r.error.message);
  }
  const fresh = await payAppContext(db, payAppId);
  if (fresh.result.errors.length) throw new UserError(fresh.result.errors.join(" "));
  revalidatePath(`/billing/${payAppId}`);
  return { summary: fresh.result.summary };
});

/**
 * Sends the pay application AND creates its invoice in one database transaction.
 * Everything is recomputed here from saved data; nothing from the browser is trusted.
 * The database refuses a second send, and refuses an invoice whose total differs
 * from G702 line 8, so the same work can never be billed twice.
 */
export const sendPayApp = secureAction({ module: "billing", level: "approve", schema: z.object({ payAppId: z.uuid() }) }, async ({ payAppId }, { db }) => {
  const ctx = await payAppContext(db, payAppId);
  if (ctx.payApp.status !== "draft") throw new UserError("This pay application was already sent.");
  if (ctx.result.errors.length) throw new UserError(ctx.result.errors.join(" "));
  const s = ctx.result.summary;
  if (s.totalCompletedAndStored <= ctx.previous.totalCompletedAndStored && s.currentPaymentDue <= 0) {
    throw new UserError("Nothing to bill this period.");
  }
  const draft = invoiceFromPayApp(
    { id: payAppId, number: ctx.payApp.number, periodTo: ctx.payApp.period_to, summary: s },
    ctx.previous,
    `${ctx.job.job_no} · ${ctx.job.name}`,
  );
  if (draft.warnings.length) throw new UserError(draft.warnings.join(" "));
  const { data: invoiceId, error } = await db.rpc("send_pay_app", {
    p_pay_app_id: payAppId,
    p_summary: s,
    p_invoice_lines: draft.lines.map((l) => ({ description: l.description, quantity_label: l.quantityLabel, rate: l.rate, amount: l.amount, source_type: l.sourceType ?? null, source_id: l.sourceId ?? null })),
    p_invoice_total: draft.total,
    p_gross: draft.gross,
    p_retainage: draft.retainageWithheld,
  });
  if (error) throw new Error(error.message);
  revalidatePath(`/billing/${payAppId}`);
  revalidatePath(`/jobs/${ctx.job.id}`);
  revalidatePath("/invoices");
  return { invoiceId: invoiceId as string };
});

export const voidPayApp = secureAction(
  { module: "billing", level: "approve", schema: z.object({ payAppId: z.uuid() }) },
  async ({ payAppId }, { db }) => {
    const r = await db.from("pay_apps").update({ status: "void" }).eq("id", payAppId).eq("status", "draft").select("job_id").single();
    if (r.error) throw new UserError("Only draft pay applications can be voided here. Void a sent one's invoice first.");
    revalidatePath(`/jobs/${r.data.job_id}`);
    return { ok: true };
  },
);
