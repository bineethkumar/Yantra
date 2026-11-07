"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { secureAction } from "@/lib/action";

export const reportIncident = secureAction({
  module: "incidents", level: "edit",
  schema: z.object({ jobId: z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional()), occurredAt: z.string().min(10).max(40), severity: z.enum(["near_miss", "minor", "recordable", "serious"]), description: z.string().trim().min(5).max(5000) }),
}, async (i, { db }) => {
  const when = new Date(i.occurredAt);
  if (Number.isNaN(when.getTime()) || when.getTime() > Date.now() + 3600_000) throw new Error("Invalid time");
  const { error } = await db.from("incidents").insert({ job_id: i.jobId ?? null, occurred_at: when.toISOString(), severity: i.severity, description: i.description });
  if (error) throw new Error(error.message);
  revalidatePath("/incidents");
  return { ok: true };
});

export const closeIncident = secureAction({ module: "incidents", level: "approve", schema: z.object({ id: z.uuid(), correctiveAction: z.string().trim().min(5).max(5000) }) }, async ({ id, correctiveAction }, { db }) => {
  const { error } = await db.from("incidents").update({ status: "closed", corrective_action: correctiveAction }).eq("id", id).eq("status", "open");
  if (error) throw new Error(error.message);
  revalidatePath("/incidents");
  return { ok: true };
});
