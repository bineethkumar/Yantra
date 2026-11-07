"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { secureAction, UserError } from "@/lib/action";

export const moveJobStage = secureAction({ module: "production", level: "edit", schema: z.object({ jobId: z.uuid(), stage: z.string().regex(/^[a-z_]{2,40}$/) }) }, async ({ jobId, stage }, { db }) => {
  const { data: s } = await db.from("workflow_stages").select("key").eq("record_type", "jobs").eq("key", stage).maybeSingle();
  if (!s) throw new UserError("Unknown stage");
  const { error } = await db.from("jobs").update({ stage }).eq("id", jobId);
  if (error) throw new Error(error.message);
  revalidatePath("/production");
  return { ok: true };
});
