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

/** Starts the schedule of values from the awarded proposal: one line per proposal line, plus management, delivery and tax. */
export const fillSovFromProposal = secureAction({ module: "billing", level: "edit", schema: z.object({ jobId: z.uuid() }) }, async ({ jobId }, { db }) => {
  const { count } = await db.from("sov_lines").select("id", { count: "exact", head: true }).eq("job_id", jobId).eq("status", "active");
  if (count) throw new UserError("This job already has a schedule of values.");
  const { data: job } = await db.from("jobs").select("bid_id, original_contract").eq("id", jobId).single();
  if (!job?.bid_id) throw new UserError("This job didn't come from a bid. Add the lines by hand.");
  const { data: prop } = await db.from("proposals").select("totals").eq("bid_id", job.bid_id).in("status", ["sent", "accepted"]).order("sent_at", { ascending: false }).limit(1).maybeSingle();
  const t = prop?.totals as { lines: { code: string; description: string; amount: number }[]; management: number; delivery: number; tax: number; total: number } | null;
  if (!t?.lines?.length) throw new UserError("No sent proposal found to copy from.");
  const rows: { item_no: string; description: string; scheduled_value: number }[] = t.lines.map((l) => ({ item_no: l.code, description: (l.description.split("\n")[0] ?? "").slice(0, 300) || "Item", scheduled_value: l.amount }));
  if (t.management) rows.push({ item_no: String(rows.length + 1), description: "Project management", scheduled_value: t.management });
  if (t.delivery) rows.push({ item_no: String(rows.length + 1), description: "Delivery", scheduled_value: t.delivery });
  if (t.tax) rows.push({ item_no: String(rows.length + 1), description: "Sales tax", scheduled_value: t.tax });
  const sum = rows.reduce((a, r) => a + r.scheduled_value, 0);
  // Approved change orders already added to the contract go in as their own lines.
  const { data: cos } = await db.from("change_orders").select("id, number, title, amount").eq("job_id", jobId).eq("status", "approved");
  const contract = Number(job.original_contract) + (cos ?? []).reduce((a, c) => a + Number(c.amount), 0);
  const all = [...rows.map((r, i) => ({ ...r, job_id: jobId, position: i + 1 })), ...(cos ?? []).map((c, i) => ({ job_id: jobId, position: rows.length + i + 1, item_no: c.number, description: c.title, scheduled_value: Number(c.amount), change_order_id: c.id }))];
  if (sum + (cos ?? []).reduce((a, c) => a + Number(c.amount), 0) !== contract) throw new UserError("The proposal doesn't add up to the contract (it may have changed after award). Add the lines by hand.");
  const { error } = await db.from("sov_lines").insert(all);
  if (error) throw new Error(error.message);
  revalidatePath(`/jobs/${jobId}`);
  return { ok: true };
});
