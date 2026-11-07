"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { secureAction } from "@/lib/action";

const opt = <T extends z.ZodType>(s: T) => z.preprocess((v) => (v === "" ? undefined : v), s.optional());
export const createAssignment = secureAction({
  module: "assignments", level: "edit",
  schema: z.object({ title: z.string().trim().min(2).max(300), jobId: opt(z.uuid()), assigneeId: opt(z.uuid()), dueOn: opt(z.iso.date()), recurring: opt(z.enum(["daily", "weekly", "monthly"])) }),
}, async (a, { db, user }) => {
  const { error } = await db.from("assignments").insert({ title: a.title, job_id: a.jobId ?? null, assignee_id: a.assigneeId ?? user.id, due_on: a.dueOn ?? null, recurring: a.recurring ?? null });
  if (error) throw new Error(error.message);
  revalidatePath("/assignments");
  return { ok: true };
});

export const setAssignmentStatus = secureAction({ module: "assignments", level: "edit", schema: z.object({ id: z.uuid(), status: z.enum(["open", "done", "void"]) }) }, async ({ id, status }, { db }) => {
  const { data: a, error } = await db.from("assignments").update({ status }).eq("id", id).select("title, job_id, assignee_id, due_on, recurring").single();
  if (error) throw new Error(error.message);
  // Recurring tasks create the next one when completed.
  if (status === "done" && a.recurring && a.due_on) {
    const d = new Date(`${a.due_on}T00:00:00Z`);
    if (a.recurring === "daily") d.setUTCDate(d.getUTCDate() + 1); else if (a.recurring === "weekly") d.setUTCDate(d.getUTCDate() + 7); else d.setUTCMonth(d.getUTCMonth() + 1);
    await db.from("assignments").insert({ title: a.title, job_id: a.job_id, assignee_id: a.assignee_id, due_on: d.toISOString().slice(0, 10), recurring: a.recurring });
  }
  revalidatePath("/assignments");
  return { ok: true };
});
