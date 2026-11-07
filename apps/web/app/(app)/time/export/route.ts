import { NextResponse } from "next/server";
import { hasFlag } from "@yantra/core";
import { auditEvent } from "@/lib/action";
import { getSessionUser } from "@/lib/auth";
import { decryptField } from "@/lib/security/encryption";
import { supabaseServer } from "@/lib/supabase/server";
import { buildShifts, hours, weekStart, weekTotals, type Punch } from "@/lib/time";

/**
 * Weekly hours export for payroll: employee, payroll ID, regular, overtime, leave.
 * Hours only — no job cost codes are ever sent to payroll.
 * Needs the run_payroll flag and two-step sign-in. Every export is audited.
 */
export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user || user.aal !== "aal2" || !hasFlag(user.role, "run_payroll") || !hasFlag(user.role, "see_all_time")) {
    return new NextResponse("Not allowed", { status: 403 });
  }
  const url = new URL(req.url);
  const weekParam = url.searchParams.get("week");
  const start = weekParam && /^\d{4}-\d{2}-\d{2}$/.test(weekParam) ? weekStart(new Date(`${weekParam}T12:00:00`)) : weekStart();
  const end = new Date(start); end.setDate(end.getDate() + 7);
  const db = await supabaseServer();
  const [{ data: punches }, { data: people }, { data: leave }] = await Promise.all([
    db.from("time_punches").select("id, user_id, kind, break_type, device_time, corrects_id").gte("device_time", start.toISOString()).lt("device_time", end.toISOString()),
    db.from("profiles").select("user_id, full_name, payroll_id_enc").eq("active", true).order("full_name"),
    db.from("time_off_requests").select("user_id, hours, kind").eq("status", "approved").lte("starts_on", end.toISOString().slice(0, 10)).gte("ends_on", start.toISOString().slice(0, 10)),
  ]);
  const leaveMin = new Map<string, number>();
  for (const l of leave ?? []) if (l.kind !== "unpaid") leaveMin.set(l.user_id, (leaveMin.get(l.user_id) ?? 0) + Math.round(Number(l.hours ?? 0) * 60));
  const totals = weekTotals(buildShifts((punches ?? []) as Punch[], end.toISOString()), leaveMin);
  // CSV injection guard first (cells starting with = + - @ become text), then quoting.
  const esc = (raw: string) => { const v = raw.replace(/^[=+\-@\t\r]/, "'$&"); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  const lines = [["Employee", "Payroll ID", "Week of", "Regular hours", "Overtime hours", "Leave hours"].join(",")];
  for (const p of people ?? []) {
    const t = totals.get(p.user_id);
    if (!t) continue;
    let payrollId = "";
    try { payrollId = decryptField(p.payroll_id_enc, `profile:${p.user_id}:payroll`) ?? ""; } catch { payrollId = "DECRYPT_ERROR"; }
    lines.push([esc(p.full_name), esc(payrollId), start.toISOString().slice(0, 10), hours(t.regularMinutes), hours(t.overtimeMinutes), hours(t.leaveMinutes)].join(","));
  }
  await auditEvent("export", "time_punches", null, { week: start.toISOString().slice(0, 10), rows: lines.length - 1 });
  return new NextResponse(lines.join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="hours-${start.toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" },
  });
}
