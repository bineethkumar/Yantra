"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { clockSkewFlag, isOffSite } from "@yantra/core";
import { secureAction, UserError } from "@/lib/action";

const punchSchema = z.object({
  kind: z.enum(["in", "out", "break_start", "break_end"]),
  breakType: z.enum(["paid", "unpaid"]).optional(),
  jobId: z.uuid().optional(),
  deviceTime: z.iso.datetime({ offset: true }),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  clientId: z.string().min(8).max(64),
});

/** Web clock. Location is flagged against the job geofence, never blocked; the server time is recorded too. */
export const punch = secureAction({ module: "time", level: "view", schema: punchSchema }, async (p, { db, user }) => {
  const { data: last } = await db.from("time_punches").select("kind").eq("user_id", user.id).order("device_time", { ascending: false }).limit(1).maybeSingle();
  const state = last?.kind ?? "out";
  const allowed: Record<string, string[]> = { in: ["out"], out: ["in", "break_end"], break_start: ["in", "break_end"], break_end: ["break_start"] };
  if (!allowed[p.kind]?.includes(state)) throw new UserError(state === "in" || state === "break_end" ? "You are already clocked in." : state === "break_start" ? "End your break first." : "Clock in first.");
  let offSite = false;
  if (p.jobId && p.lat != null && p.lng != null) {
    const { data: job } = await db.from("jobs").select("site_lat, site_lng, geofence_feet").eq("id", p.jobId).maybeSingle();
    if (job?.site_lat != null && job.site_lng != null) offSite = isOffSite({ lat: p.lat, lng: p.lng }, { lat: job.site_lat, lng: job.site_lng }, job.geofence_feet ?? 1000);
  }
  const { error } = await db.from("time_punches").insert({
    user_id: user.id, kind: p.kind, break_type: p.kind === "break_start" ? (p.breakType ?? "unpaid") : null, job_id: p.jobId ?? null,
    device_time: p.deviceTime, lat: p.lat ?? null, lng: p.lng ?? null, off_site: offSite,
    clock_skew: clockSkewFlag(p.deviceTime, new Date().toISOString()), source: "web", client_id: p.clientId,
  });
  if (error && !/duplicate key/i.test(error.message)) throw new Error(error.message);
  revalidatePath("/time");
  return { offSite };
});

const timeOffSchema = z.object({
  kind: z.enum(["vacation", "sick", "personal", "family_emergency", "unpaid", "other"]),
  startsOn: z.iso.date(), endsOn: z.iso.date(),
  hours: z.coerce.number().min(0).max(400).optional(),
  note: z.string().trim().max(1000).optional().default(""),
});

export const requestTimeOff = secureAction({ module: "time_off", level: "view", schema: timeOffSchema }, async (t, { db, user }) => {
  if (t.endsOn < t.startsOn) throw new UserError("The end date is before the start date.");
  const { error } = await db.from("time_off_requests").insert({ user_id: user.id, kind: t.kind, starts_on: t.startsOn, ends_on: t.endsOn, hours: t.hours ?? null, note: t.note || null });
  if (error) throw new Error(error.message);
  revalidatePath("/time");
  return { ok: true };
});

export const decideTimeOff = secureAction(
  { module: "time_off", level: "approve", schema: z.object({ id: z.uuid(), decision: z.enum(["approved", "denied"]) }) },
  async ({ id, decision }, { db, user }) => {
    const { error } = await db.from("time_off_requests").update({ status: decision, decided_by: user.id }).eq("id", id).eq("status", "pending");
    if (error) throw new Error(error.message);
    revalidatePath("/time");
    return { ok: true };
  },
);

const correctionSchema = z.object({
  userId: z.uuid(),
  kind: z.enum(["in", "out", "break_start", "break_end"]),
  deviceTime: z.iso.datetime({ offset: true }),
  correctsId: z.uuid().optional(),
  reason: z.string().trim().min(5).max(500),
});

/** Managers fix punches by adding a correction with a reason; the original stays in the record. */
export const addCorrection = secureAction({ module: "time", level: "approve", schema: correctionSchema }, async (c, { db }) => {
  const { error } = await db.from("time_punches").insert({ user_id: c.userId, kind: c.kind, device_time: c.deviceTime, source: "manager", corrects_id: c.correctsId ?? null, correction_reason: c.reason, client_id: crypto.randomUUID() });
  if (error) throw new Error(error.message);
  revalidatePath("/time");
  return { ok: true };
});
