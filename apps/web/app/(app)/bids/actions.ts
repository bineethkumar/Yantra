"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { formatNumber, priceProposal, suggestTaxMethod, toCents } from "@yantra/core";
import { secureAction } from "@/lib/action";
import { getCompany } from "@/lib/company";

const createBidSchema = z.object({
  projectName: z.string().trim().min(2).max(200),
  customerName: z.string().trim().min(2).max(200),
  projectAddress: z.string().trim().max(300).optional().default(""),
  state: z.string().trim().max(2).optional().default(""),
  dueAt: z.string().max(40).optional().default(""),
  bidValue: z.coerce.number().min(0).max(1e9).optional().default(0),
});

export const createBid = secureAction({ module: "bids", level: "edit", schema: createBidSchema }, async (input, { db }) => {
  const company = await getCompany();
  let { data: cust } = await db.from("companies_directory").select("id").ilike("name", input.customerName).maybeSingle();
  if (!cust) {
    const ins = await db.from("companies_directory").insert({ name: input.customerName, kind: "customer" }).select("id").single();
    if (ins.error) throw new Error(ins.error.message);
    cust = ins.data;
  }
  const { data: seq, error: seqErr } = await db.rpc("next_document_number", { kind: "estimate" });
  if (seqErr) throw new Error(seqErr.message);
  const estimateNo = formatNumber(company.numbering.estimate ?? "{prefix}-{seq:00000}", { prefix: company.numbering.prefix ?? "YT", seq: Number(seq) });
  const bid = await db
    .from("bids")
    .insert({
      project_name: input.projectName,
      customer_id: cust.id,
      project_address: input.projectAddress || null,
      project_address_parts: { state: input.state.toUpperCase() },
      due_at: input.dueAt ? new Date(input.dueAt).toISOString() : null,
      bid_value: toCents(input.bidValue),
      estimate_no: estimateNo,
      stage: "bidding",
    })
    .select("id")
    .single();
  if (bid.error) throw new Error(bid.error.message);
  const prop = await db.from("proposals").insert({
    bid_id: bid.data.id,
    stage: "proposal",
    round: 1,
    tax_method: input.state ? suggestTaxMethod(input.state) : company.tax.method,
    tax_rate: company.tax.ratePercent,
    header: { terms: company.defaultTerms, openingLine: `Millwork proposal for ${input.projectName}.` },
  });
  if (prop.error) throw new Error(prop.error.message);
  revalidatePath("/bids");
  return { id: bid.data.id as string };
});

const lineSchema = z.object({
  id: z.uuid().optional(),
  code: z.string().trim().min(1).max(12),
  description: z.string().trim().min(1).max(500),
  quantity: z.coerce.number().min(0).max(1e7),
  unit: z.string().trim().min(1).max(8),
  unitCost: z.coerce.number().int().min(0).max(1e12),
  showQuantity: z.boolean(),
  showUnit: z.boolean(),
  includesInstallation: z.boolean(),
});

const saveSchema = z.object({
  proposalId: z.uuid(),
  markupPercent: z.coerce.number().min(0).max(500),
  management: z.coerce.number().int().min(0).max(1e12),
  delivery: z.coerce.number().int().min(0).max(1e12),
  taxMethod: z.enum(["standard", "virginia", "none"]),
  taxRate: z.coerce.number().min(0).max(20),
  header: z.object({ terms: z.string().max(60).optional(), openingLine: z.string().max(300).optional(), preparedBy: z.string().max(120).optional(), drawingsBy: z.string().max(120).optional(), shipTo: z.string().max(400).optional() }),
  exclusions: z.string().max(5000).optional().default(""),
  lines: z.array(lineSchema).max(400),
  removedIds: z.array(z.uuid()).max(400).default([]),
});

export const saveProposal = secureAction({ module: "estimates", level: "edit", schema: saveSchema }, async (input, { db }) => {
  const up = await db
    .from("proposals")
    .update({ markup_percent: input.markupPercent, management: input.management, delivery: input.delivery, tax_method: input.taxMethod, tax_rate: input.taxRate, header: input.header, exclusions: input.exclusions })
    .eq("id", input.proposalId)
    .eq("status", "draft");
  if (up.error) throw new Error(up.error.message);
  // Lines are never deleted: removed lines are voided (kept for the audit trail).
  if (input.removedIds.length) {
    const v = await db.from("proposal_lines").update({ status: "void" }).in("id", input.removedIds).eq("proposal_id", input.proposalId);
    if (v.error) throw new Error(v.error.message);
  }
  const rows = input.lines.map((l, i) => ({
    ...(l.id ? { id: l.id } : {}),
    proposal_id: input.proposalId,
    position: i + 1,
    code: l.code,
    description: l.description,
    quantity: l.quantity,
    unit: l.unit,
    unit_cost: l.unitCost,
    show_quantity: l.showQuantity,
    show_unit: l.showUnit,
    includes_installation: l.includesInstallation,
    status: "active",
  }));
  if (rows.length) {
    const r = await db.from("proposal_lines").upsert(rows).select("id, position");
    if (r.error) throw new Error(r.error.message);
    return { ids: (r.data ?? []).sort((a, b) => a.position - b.position).map((x) => x.id as string) };
  }
  return { ids: [] as string[] };
});

/** Marks the round as sent: totals are computed on the server from saved lines and frozen. */
export const sendProposal = secureAction({ module: "estimates", level: "edit", schema: z.object({ proposalId: z.uuid() }) }, async ({ proposalId }, { db }) => {
  const [{ data: p, error: pe }, { data: lines, error: le }] = await Promise.all([
    db.from("proposals").select("*").eq("id", proposalId).single(),
    db.from("proposal_lines").select("*").eq("proposal_id", proposalId).eq("status", "active").order("position"),
  ]);
  if (pe || !p) throw new Error("Proposal not found");
  if (le) throw new Error(le.message);
  if (p.status !== "draft") throw new Error("This round was already sent");
  const totals = priceProposal({
    markupPercent: Number(p.markup_percent),
    management: Number(p.management),
    delivery: Number(p.delivery),
    tax: { method: p.tax_method, ratePercent: Number(p.tax_rate) },
    lines: (lines ?? []).map((l) => ({ id: l.id, code: l.code, description: l.description, quantity: Number(l.quantity), unit: l.unit, unitCost: Number(l.unit_cost), showQuantity: l.show_quantity, showUnit: l.show_unit, includesInstallation: l.includes_installation })),
  });
  const u = await db.from("proposals").update({ status: "sent", totals, sent_at: new Date().toISOString() }).eq("id", proposalId).eq("status", "draft");
  if (u.error) throw new Error(u.error.message);
  await db.from("bids").update({ bid_value: totals.total, stage: "submitted" }).eq("id", p.bid_id);
  revalidatePath(`/bids/${p.bid_id}`);
  return { total: totals.total };
});

/** Starts the next round (Proposal 2, 3… or Revision 1, 2… after award), copying the last one. */
export const newRound = secureAction({ module: "estimates", level: "edit", schema: z.object({ bidId: z.uuid() }) }, async ({ bidId }, { db }) => {
  const { data: last } = await db.from("proposals").select("*").eq("bid_id", bidId).order("created_at", { ascending: false }).limit(1).single();
  if (!last) throw new Error("Proposal not found");
  const { data: bid } = await db.from("bids").select("status").eq("id", bidId).single();
  const stage = bid?.status === "awarded" ? "revision" : "proposal";
  const round = stage === last.stage ? last.round + 1 : 1;
  const ins = await db
    .from("proposals")
    .insert({ bid_id: bidId, stage, round, markup_percent: last.markup_percent, management: last.management, delivery: last.delivery, tax_method: last.tax_method, tax_rate: last.tax_rate, header: last.header, exclusions: last.exclusions, terms_conditions: last.terms_conditions })
    .select("id")
    .single();
  if (ins.error) throw new Error(ins.error.message);
  const { data: lines } = await db.from("proposal_lines").select("*").eq("proposal_id", last.id).eq("status", "active");
  if (lines?.length) {
    const copy = lines.map(({ id: _id, proposal_id: _p, updated_at: _u, ...rest }) => ({ ...rest, proposal_id: ins.data.id }));
    const c = await db.from("proposal_lines").insert(copy);
    if (c.error) throw new Error(c.error.message);
  }
  revalidatePath(`/bids/${bidId}`);
  return { id: ins.data.id as string };
});

export const awardBid = secureAction(
  { module: "bids", level: "approve", schema: z.object({ bidId: z.uuid(), jobNo: z.string().trim().min(1).max(30) }) },
  async ({ bidId, jobNo }, { db }) => {
    const { data: sent } = await db.from("proposals").select("totals").eq("bid_id", bidId).eq("status", "sent").order("sent_at", { ascending: false }).limit(1).maybeSingle();
    const contract = Number((sent?.totals as { total?: number } | null)?.total ?? 0);
    const { data, error } = await db.rpc("award_bid", { p_bid_id: bidId, p_job_no: jobNo, p_contract: contract });
    if (error) throw new Error(error.message);
    revalidatePath("/bids");
    revalidatePath("/jobs");
    return { jobId: data as string };
  },
);
