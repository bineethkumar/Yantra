import { paidMinutes, splitWeek } from "@yantra/core";

export interface Punch { user_id: string; kind: "in" | "out" | "break_start" | "break_end"; break_type: "paid" | "unpaid" | null; device_time: string; off_site?: boolean; clock_skew?: boolean; id?: string; corrects_id?: string | null }

export interface Shift { userId: string; start: string; end: string | null; grossMinutes: number; paidBreakMinutes: number; unpaidBreakMinutes: number; paid: number; flags: string[] }

const mins = (a: string, b: string) => Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000));

/**
 * Turns raw punches into shifts. Punches are append-only; a manager correction
 * is a new punch that replaces the one it corrects.
 */
export function buildShifts(raw: Punch[], now = new Date().toISOString()): Shift[] {
  const corrected = new Set(raw.filter((p) => p.corrects_id).map((p) => p.corrects_id));
  const punches = raw.filter((p) => !p.id || !corrected.has(p.id)).sort((a, b) => a.device_time.localeCompare(b.device_time));
  const byUser = new Map<string, Punch[]>();
  for (const p of punches) byUser.set(p.user_id, [...(byUser.get(p.user_id) ?? []), p]);
  const shifts: Shift[] = [];
  for (const [userId, list] of byUser) {
    let cur: Shift | null = null;
    let breakStart: Punch | null = null;
    for (const p of list) {
      if (p.kind === "in") {
        if (cur) { cur.flags.push("Missing clock-out"); shifts.push(cur); }
        cur = { userId, start: p.device_time, end: null, grossMinutes: 0, paidBreakMinutes: 0, unpaidBreakMinutes: 0, paid: 0, flags: [] };
        if (p.off_site) cur.flags.push("Clocked in off site");
        if (p.clock_skew) cur.flags.push("Device clock differs");
      } else if (!cur) {
        continue;
      } else if (p.kind === "break_start") {
        breakStart = p;
      } else if (p.kind === "break_end" && breakStart) {
        const m = mins(breakStart.device_time, p.device_time);
        if ((breakStart.break_type ?? "unpaid") === "paid") cur.paidBreakMinutes += m; else cur.unpaidBreakMinutes += m;
        breakStart = null;
      } else if (p.kind === "out") {
        cur.end = p.device_time;
        shifts.push(cur);
        cur = null;
      }
    }
    if (cur) shifts.push(cur);
  }
  for (const s of shifts) {
    s.grossMinutes = mins(s.start, s.end ?? now);
    s.paid = paidMinutes(s);
  }
  return shifts;
}

export function weekTotals(shifts: Shift[], leaveMinutes: Map<string, number> = new Map()) {
  const byUser = new Map<string, number>();
  for (const s of shifts) if (s.end) byUser.set(s.userId, (byUser.get(s.userId) ?? 0) + s.paid);
  const users = new Set([...byUser.keys(), ...leaveMinutes.keys()]);
  return new Map([...users].map((u) => [u, splitWeek(byUser.get(u) ?? 0, leaveMinutes.get(u) ?? 0)]));
}

/** Monday 00:00 (local server time) of the week containing `d`. */
export function weekStart(d = new Date()): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

export const hours = (m: number) => (m / 60).toFixed(2);
