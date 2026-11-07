"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { formatNumber } from "@yantra/core";
import { secureAction, UserError } from "@/lib/action";
import { getCompany } from "@/lib/company";

const coSchema = z.object({
  jobId: z.uuid(),
  title: z.string().trim().min(2).max(200),
  reason: z.string().trim().max(2000).optional().default(""),
  gcReference: z.string().trim().max(60).optional().default(""),
  amount: z.coerce.number().int().min(-1e12).max(1e12), // cents, negative = credit
});

export const createChangeOrder = secureAction({ module: "change_orders", level: "edit", schema: coSchema }, async (input, { db }) => {
  const company = await getCompany();
  const { data: job } = await db.from("jobs").select("job_no").eq("id", input.jobId).single();
  if (!job) throw new UserError("Job not found");
  const { count } = await db.from("change_orders").select("id", { count: "exact", head: true }).eq("job_id", input.jobId);
  const number = formatNumber(company.numbering.change_order ?? "{job}-CO{n}", { job: job.job_no, n: (count ?? 0) + 1, prefix: company.numbering.prefix ?? "", seq: 0 });
  const r = await db
    .from("change_orders")
    .insert({ job_id: input.jobId, number, title: input.title, reason: input.reason || null, gc_reference: input.gcReference || null, amount: input.amount, status: "proposed" })
    .select("id")
    .single();
  if (r.error) throw new Error(r.error.message);
  revalidatePath(`/jobs/${input.jobId}`);
  return { id: r.data.id as string, number };
});

/** Approves (needs approve + two-step sign-in in the database too) and adds it to the schedule of values. */
export const approveChangeOrder = secureAction({ module: "change_orders", level: "approve", schema: z.object({ id: z.uuid() }) }, async ({ id }, { db }) => {
  const { data: co } = await db.from("change_orders").select("id, job_id, number, title, amount, status").eq("id", id).single();
  if (!co) throw new UserError("Change order not found");
  if (co.status === "approved") throw new UserError("Already approved");
  const { error } = await db.rpc("approve_change_order", { co_id: id });
  if (error) throw new Error(error.message);
  const { data: sov } = await db.from("sov_lines").select("position").eq("job_id", co.job_id).order("position", { ascending: false }).limit(1);
  if (sov?.length) {
    await db.from("sov_lines").insert({ job_id: co.job_id, position: (sov[0]?.position ?? 0) + 1, item_no: co.number, description: co.title, scheduled_value: co.amount, change_order_id: co.id });
  }
  revalidatePath(`/jobs/${co.job_id}`);
  return { ok: true };
});

export const voidChangeOrder = secureAction(
  { module: "change_orders", level: "approve", schema: z.object({ id: z.uuid(), reason: z.string().trim().min(3).max(500) }) },
  async ({ id, reason }, { db }) => {
    const r = await db.from("change_orders").update({ status: "void", void_reason: reason }).eq("id", id).neq("status", "approved").select("job_id").single();
    if (r.error) throw new UserError("Approved change orders can't be voided. Issue a credit change order instead.");
    revalidatePath(`/jobs/${r.data.job_id}`);
    return { ok: true };
  },
);

const sovSchema = z.object({
  jobId: z.uuid(),
  lines: z.array(z.object({ id: z.uuid().optional(), itemNo: z.string().trim().min(1).max(20), description: z.string().trim().min(1).max(300), scheduledValue: z.coerce.number().int().min(0).max(1e12) })).min(1).max(300),
});

/** Saves the schedule of values. Its total must equal the contract to date. */
export const saveSov = secureAction({ module: "billing", level: "edit", schema: sovSchema }, async ({ jobId, lines }, { db }) => {
  const { count } = await db.from("pay_apps").select("id", { count: "exact", head: true }).eq("job_id", jobId).neq("status", "draft").neq("status", "void");
  const [{ data: job }, { data: cos }] = await Promise.all([
    db.from("jobs").select("original_contract").eq("id", jobId).single(),
    db.from("change_orders").select("amount").eq("job_id", jobId).eq("status", "approved"),
  ]);
  const contract = Number(job?.original_contract ?? 0) + (cos ?? []).reduce((s, c) => s + Number(c.amount), 0);
  const total = lines.reduce((s, l) => s + l.scheduledValue, 0);
  if (total !== contract) throw new UserError(`Schedule of values must add up to the contract to date (${(contract / 100).toFixed(2)}). It adds up to ${(total / 100).toFixed(2)}.`);
  if ((count ?? 0) > 0 && lines.some((l) => !l.id)) {
    // After billing starts, only change orders add lines, so earlier pay apps stay consistent.
    throw new UserError("Billing has started on this job. New lines come from approved change orders.");
  }
  const rows = lines.map((l, i) => ({ ...(l.id ? { id: l.id } : {}), job_id: jobId, position: i + 1, item_no: l.itemNo, description: l.description, scheduled_value: l.scheduledValue }));
  const r = await db.from("sov_lines").upsert(rows);
  if (r.error) throw new Error(r.error.message);
  revalidatePath(`/jobs/${jobId}`);
  return { ok: true };
});

export const createPayApp = secureAction(
  { module: "billing", level: "edit", schema: z.object({ jobId: z.uuid(), periodTo: z.iso.date() }) },
  async ({ jobId, periodTo }, { db }) => {
    const company = await getCompany();
    const [{ data: open }, { data: last }, { count: sovCount }, { data: job }] = await Promise.all([
      db.from("pay_apps").select("id").eq("job_id", jobId).eq("status", "draft").maybeSingle(),
      db.from("pay_apps").select("number").eq("job_id", jobId).order("number", { ascending: false }).limit(1).maybeSingle(),
      db.from("sov_lines").select("id", { count: "exact", head: true }).eq("job_id", jobId).eq("status", "active"),
      db.from("jobs").select("retainage_percent").eq("id", jobId).single(),
    ]);
    if (open) throw new UserError("Finish or void the draft pay application first.");
    if (!sovCount) throw new UserError("Set up the schedule of values first.");
    const ret = Number(job?.retainage_percent ?? company.retainagePercent);
    const r = await db
      .from("pay_apps")
      .insert({ job_id: jobId, number: (last?.number ?? 0) + 1, period_to: periodTo, retainage_work_percent: ret, retainage_stored_percent: ret })
      .select("id")
      .single();
    if (r.error) throw new Error(r.error.message);
    revalidatePath(`/jobs/${jobId}`);
    return { id: r.data.id as string };
  },
);
