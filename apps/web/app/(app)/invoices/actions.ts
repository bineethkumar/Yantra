"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { addDays, buildInvoice, formatNumber, retainageReleaseInvoice, termsToDays, type DraftInvoice } from "@yantra/core";
import { secureAction, UserError } from "@/lib/action";
import { jobBillingState } from "@/lib/billing";
import { getCompany } from "@/lib/company";
import { invoiceSovBillables } from "@/lib/invoices";

const splitSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("progress_percent"), percent: z.coerce.number().gt(0).max(100), description: z.string().max(200).optional() }),
  z.object({ kind: z.literal("fixed"), amount: z.coerce.number().int().gt(0).max(1e12), description: z.string().max(200).optional() }),
  z.object({ kind: z.literal("sov_lines"), lines: z.array(z.object({ id: z.uuid(), percent: z.coerce.number().gt(0).max(100) })).min(1).max(300) }),
  z.object({ kind: z.literal("remaining") }),
  z.object({ kind: z.literal("retainage_release"), amount: z.coerce.number().int().gt(0).max(1e12) }),
]);

const createSchema = z.object({
  jobId: z.uuid(),
  split: splitSchema,
  retainagePercent: z.coerce.number().min(0).max(50),
  poNumber: z.string().trim().max(60).optional().default(""),
  terms: z.string().trim().max(40).optional().default(""),
  notes: z.string().trim().max(2000).optional().default(""),
});

/** Builds the invoice on the server from the job's real numbers (the browser preview is only a preview). */
export const createInvoice = secureAction({ module: "invoices", level: "edit", schema: createSchema }, async (input, { db }) => {
  const company = await getCompany();
  const { data: job } = await db.from("jobs").select("id, job_no, name, customer_id").eq("id", input.jobId).single();
  if (!job) throw new UserError("Job not found");
  const state = await jobBillingState(db, job.id);
  const label = `${job.job_no} · ${job.name}`;
  let draft: DraftInvoice;
  if (input.split.kind === "retainage_release") {
    if (input.split.amount > state.retainageHeld) throw new UserError("That is more than the retainage held on this job.");
    draft = retainageReleaseInvoice(input.split.amount, label);
  } else {
    const sov = input.split.kind === "sov_lines" ? await invoiceSovBillables(db, job.id) : undefined;
    draft = buildInvoice(state, input.split, { retainagePercent: input.retainagePercent, projectLabel: label, sov });
  }
  const blocking = draft.warnings.filter((w) => /more than|at least|above zero/i.test(w));
  if (blocking.length) throw new UserError(blocking.join(" "));

  const { data: seq, error: se } = await db.rpc("next_document_number", { kind: "invoice" });
  if (se) throw new Error(se.message);
  const invoiceNo = formatNumber(company.numbering.invoice ?? "INV-{seq:0000}", { prefix: company.numbering.prefix ?? "", seq: Number(seq), job: job.job_no });
  const terms = input.terms || company.defaultTerms;
  const ins = await db
    .from("invoices")
    .insert({
      invoice_no: invoiceNo, job_id: job.id, customer_id: job.customer_id, kind: draft.kind, terms, po_number: input.poNumber || null,
      gross: draft.gross, retainage_withheld: draft.retainageWithheld, total: draft.total, notes: input.notes || null, status: "draft",
    })
    .select("id")
    .single();
  if (ins.error) throw new Error(ins.error.message);
  const lines = draft.lines.map((l, i) => ({ invoice_id: ins.data.id, position: i + 1, description: l.description, quantity_label: l.quantityLabel, rate: l.rate, amount: l.amount, source_type: l.sourceType ?? null, source_id: l.sourceId ?? null }));
  const li = await db.from("invoice_lines").insert(lines);
  if (li.error) throw new Error(li.error.message);
  revalidatePath("/invoices");
  revalidatePath(`/jobs/${job.id}`);
  return { id: ins.data.id as string };
});

export const sendInvoice = secureAction({ module: "invoices", level: "approve", schema: z.object({ id: z.uuid() }) }, async ({ id }, { db }) => {
  const { data: inv } = await db.from("invoices").select("id, status, terms, total").eq("id", id).single();
  if (!inv) throw new UserError("Invoice not found");
  if (inv.status !== "draft") throw new UserError("This invoice was already sent.");
  if (Number(inv.total) === 0) throw new UserError("This invoice is for $0.00.");
  const today = new Date().toISOString().slice(0, 10);
  const u = await db.from("invoices").update({ status: "sent", sent_at: new Date().toISOString(), issue_date: today, due_date: addDays(today, termsToDays(inv.terms)) }).eq("id", id).eq("status", "draft");
  if (u.error) throw new Error(u.error.message);
  revalidatePath(`/invoices/${id}`);
  return { ok: true };
});

/** No deletes: an invoice with no payments can be voided with a reason (kept for the audit trail). */
export const voidInvoice = secureAction(
  { module: "invoices", level: "approve", schema: z.object({ id: z.uuid(), reason: z.string().trim().min(3).max(500) }) },
  async ({ id, reason }, { db }) => {
    const { data: inv } = await db.from("invoices").select("paid, pay_app_id, status").eq("id", id).single();
    if (!inv) throw new UserError("Invoice not found");
    if (inv.status === "void") throw new UserError("Already voided.");
    if (Number(inv.paid) > 0) throw new UserError("This invoice has payments. Issue a credit instead.");
    const u = await db.from("invoices").update({ status: "void", void_reason: reason }).eq("id", id);
    if (u.error) throw new Error(u.error.message);
    // Its pay app is voided too, so the next application rolls forward from the last valid one.
    if (inv.pay_app_id) await db.from("pay_apps").update({ status: "void", void_reason: `Invoice voided: ${reason}` }).eq("id", inv.pay_app_id);
    revalidatePath(`/invoices/${id}`);
    return { ok: true };
  },
);

const paymentSchema = z.object({
  receivedOn: z.iso.date(),
  method: z.enum(["check", "ach", "card", "wire", "other"]),
  reference: z.string().trim().max(80).optional().default(""),
  amount: z.coerce.number().int().gt(0).max(1e12),
  allocations: z.array(z.object({ invoiceId: z.uuid(), amount: z.coerce.number().int().gt(0).max(1e12) })).min(1).max(100),
});

/** Records a check/ACH/wire and applies it to one or more invoices in one transaction. */
export const recordPayment = secureAction({ module: "payments", level: "approve", schema: paymentSchema }, async (p, { db }) => {
  const allocated = p.allocations.reduce((s, a) => s + a.amount, 0);
  if (allocated > p.amount) throw new UserError("Allocations are more than the payment amount.");
  const { data: invs } = await db.from("invoices").select("id, total, paid, status").in("id", p.allocations.map((a) => a.invoiceId));
  for (const a of p.allocations) {
    const inv = (invs ?? []).find((i) => i.id === a.invoiceId);
    if (!inv || ["draft", "void"].includes(inv.status)) throw new UserError("Payments can only be applied to sent invoices.");
    if (a.amount > Number(inv.total) - Number(inv.paid)) throw new UserError("A payment is more than the invoice's open balance.");
  }
  const { data, error } = await db.rpc("record_payment", {
    p_payment: { received_on: p.receivedOn, method: p.method, reference: p.reference || null, amount: p.amount },
    p_allocations: p.allocations.map((a) => ({ invoice_id: a.invoiceId, amount: a.amount })),
  });
  if (error) throw new Error(error.message);
  for (const a of p.allocations) revalidatePath(`/invoices/${a.invoiceId}`);
  revalidatePath("/invoices");
  return { paymentId: data as string };
});
