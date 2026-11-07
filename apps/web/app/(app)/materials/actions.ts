"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { toCents } from "@yantra/core";
import { secureAction, UserError } from "@/lib/action";

const opt = z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional());
export const createMaterialRequest = secureAction({
  module: "materials", level: "edit",
  schema: z.object({ jobId: opt, material: z.string().trim().min(2).max(300), quantity: z.coerce.number().gt(0).max(1e7), unit: z.string().trim().min(1).max(8).default("EA"), neededBy: z.preprocess((v) => (v === "" ? undefined : v), z.iso.date().optional()), estCost: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().min(0).max(1e9).optional()) }),
}, async (m, { db }) => {
  const { error } = await db.from("material_requests").insert({ job_id: m.jobId ?? null, material: m.material, quantity: m.quantity, unit: m.unit.toUpperCase(), needed_by: m.neededBy ?? null, est_cost: m.estCost != null ? toCents(m.estCost) : null });
  if (error) throw new Error(error.message);
  revalidatePath("/materials");
  return { ok: true };
});

const NEXT: Record<string, { from: string[]; level: "edit" | "approve" }> = {
  approved: { from: ["requested"], level: "approve" }, rejected: { from: ["requested"], level: "approve" },
  ordered: { from: ["approved"], level: "edit" }, received: { from: ["ordered"], level: "edit" }, void: { from: ["requested", "approved"], level: "approve" },
};

export const setMaterialStatus = secureAction({ module: "materials", level: "edit", schema: z.object({ id: z.uuid(), status: z.enum(["approved", "rejected", "ordered", "received", "void"]) }) }, async ({ id, status }, { db, user }) => {
  const rule = NEXT[status]!;
  if (rule.level === "approve" && !(user.role.levels.materials === "approve" || user.role.levels.materials === "admin")) throw new UserError("Approving needs the approve permission.");
  const update: Record<string, unknown> = { status };
  if (status === "approved") update.approved_by = user.id;
  const r = await db.from("material_requests").update(update).eq("id", id).in("status", rule.from).select("id");
  if (r.error) throw new Error(r.error.message);
  if (!r.data?.length) throw new UserError("This request changed. Refresh and try again.");
  revalidatePath("/materials");
  return { ok: true };
});
