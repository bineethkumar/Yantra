import { can, hasFlag } from "@yantra/core";
import { requirePermission } from "@/lib/auth";
import { one } from "@/lib/rel";
import { supabaseServer } from "@/lib/supabase/server";
import { buildShifts, hours, weekStart, weekTotals, type Punch } from "@/lib/time";
import { ButtonLink, Card, PageHeader, Status, Td, Th } from "@/components/ui";
import { Clock, TimeOffDecision, TimeOffForm } from "./time-forms";

export const metadata = { title: "Time" };

export default async function TimePage() {
  const user = await requirePermission("time", "view");
  const db = await supabaseServer();
  const start = weekStart();
  const seeAll = hasFlag(user.role, "see_all_time");
  const [{ data: punches }, { data: jobs }, { data: myOff }, pending, people] = await Promise.all([
    db.from("time_punches").select("id, user_id, kind, break_type, device_time, off_site, clock_skew, corrects_id").gte("device_time", start.toISOString()).order("device_time"),
    db.from("jobs").select("id, job_no, name").eq("status", "active").order("job_no", { ascending: false }).limit(100),
    db.from("time_off_requests").select("id, kind, starts_on, ends_on, status").eq("user_id", user.id).order("starts_on", { ascending: false }).limit(10),
    can(user.role, "time_off", "approve") ? db.from("time_off_requests").select("id, kind, starts_on, ends_on, hours, note, profiles!time_off_requests_user_id_fkey(full_name)").eq("status", "pending").order("starts_on") : Promise.resolve({ data: [] }),
    seeAll ? db.from("profiles").select("user_id, full_name").eq("active", true).order("full_name") : Promise.resolve({ data: [] }),
  ]);
  const all = (punches ?? []) as Punch[];
  const mine = all.filter((p) => p.user_id === user.id);
  const lastMine = mine.filter((p) => !mine.some((q) => q.corrects_id === p.id)).at(-1);
  const state = lastMine?.kind === "in" || lastMine?.kind === "break_end" ? "in" : lastMine?.kind === "break_start" ? "break" : "out";
  const myShifts = buildShifts(mine);
  const myWeek = weekTotals(myShifts).get(user.id);
  const team = seeAll ? weekTotals(buildShifts(all)) : null;
  const teamShifts = seeAll ? buildShifts(all) : [];
  const teamFlags = teamShifts.filter((s) => s.flags.length);
  const onClock = new Set(teamShifts.filter((s) => !s.end).map((s) => s.userId));
  // People on the clock right now show up even before their first finished shift.
  if (team) for (const u of onClock) if (!team.has(u)) team.set(u, { regularMinutes: 0, overtimeMinutes: 0, leaveMinutes: 0 });
  const names = new Map(((people.data ?? []) as { user_id: string; full_name: string }[]).map((p) => [p.user_id, p.full_name]));

  return (
    <>
      <PageHeader eyebrow="People" title="Time" actions={hasFlag(user.role, "run_payroll") ? <ButtonLink href="/time/export">Export hours (CSV)</ButtonLink> : null} />
      <div className="grid gap-6 xl:grid-cols-[380px_1fr]">
        <Card title="Clock">
          <Clock state={state} since={lastMine?.device_time ?? null} jobs={(jobs ?? []).map((j) => ({ id: j.id, label: `${j.job_no} · ${j.name}` }))} />
          <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-line-2 pt-3 text-sm">
            <div><dt className="caps-sm text-muted">Regular</dt><dd className="font-mono text-lg">{hours(myWeek?.regularMinutes ?? 0)}</dd></div>
            <div><dt className="caps-sm text-muted">Overtime</dt><dd className="font-mono text-lg">{hours(myWeek?.overtimeMinutes ?? 0)}</dd></div>
            <div><dt className="caps-sm text-muted">Shifts</dt><dd className="font-mono text-lg">{myShifts.length}</dd></div>
          </dl>
        </Card>
        <Card title="My week">
          {myShifts.length ? (
            <table className="w-full text-sm">
              <thead><tr><Th>Day</Th><Th>In</Th><Th>Out</Th><Th right>Breaks</Th><Th right>Paid hours</Th><Th>Notes</Th></tr></thead>
              <tbody>
                {myShifts.map((s) => (
                  <tr key={s.start} className="border-t border-line-2">
                    <Td>{new Date(s.start).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</Td>
                    <Td mono>{new Date(s.start).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</Td>
                    <Td mono>{s.end ? new Date(s.end).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "—"}</Td>
                    <Td right mono>{s.paidBreakMinutes + s.unpaidBreakMinutes}m</Td>
                    <Td right mono>{hours(s.paid)}</Td>
                    <Td className="text-xs text-warn">{s.flags.join(" · ")}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="text-sm text-muted">No punches this week yet.</p>}
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        {can(user.role, "time_off", "view") ? (
          <Card title="Time off">
            <TimeOffForm />
            {(myOff ?? []).length ? (
              <ul className="mt-4 flex flex-col border-t border-line-2 pt-2 text-sm">
                {(myOff ?? []).map((r) => (
                  <li key={r.id} className="flex justify-between py-1.5"><span className="capitalize">{r.kind.replace("_", " ")} · {r.starts_on}{r.ends_on !== r.starts_on ? ` – ${r.ends_on}` : ""}</span><Status tone={r.status === "approved" ? "good" : r.status === "denied" ? "bad" : "muted"}>{r.status}</Status></li>
                ))}
              </ul>
            ) : null}
          </Card>
        ) : null}
        {(pending.data ?? []).length ? (
          <Card title="Waiting for your approval">
            {(pending.data ?? []).map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-3 border-b border-line-2 py-2 text-sm last:border-0">
                <span><strong>{one(r.profiles as unknown as { full_name: string } | null)?.full_name}</strong> · <span className="capitalize">{r.kind.replace("_", " ")}</span> · {r.starts_on}{r.ends_on !== r.starts_on ? ` – ${r.ends_on}` : ""}{r.note ? <span className="block text-xs text-muted">{r.note}</span> : null}</span>
                <TimeOffDecision id={r.id} />
              </div>
            ))}
          </Card>
        ) : null}
      </div>

      {team ? (
        <Card title="Team this week">
          <table className="w-full text-sm">
            <thead><tr><Th>Person</Th><Th right>Regular</Th><Th right>Overtime</Th><Th>Needs a look</Th></tr></thead>
            <tbody>
              {[...team.entries()].map(([uid, t]) => (
                <tr key={uid} className="border-t border-line-2">
                  <Td>{names.get(uid) ?? "—"}</Td>
                  <Td right mono>{hours(t.regularMinutes)}</Td>
                  <Td right mono className={t.overtimeMinutes ? "text-warn" : ""}>{hours(t.overtimeMinutes)}</Td>
                  <Td className="text-xs">{onClock.has(uid) ? <span className="mr-2 font-medium text-good">On the clock</span> : null}<span className="text-warn">{teamFlags.filter((s) => s.userId === uid && s.end).flatMap((s) => s.flags).join(" · ")}</span></Td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : null}
    </>
  );
}
