"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, inputCls } from "@/components/ui";
import { decideTimeOff, punch, requestTimeOff } from "./actions";

function position(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }), () => resolve(null), { timeout: 8000, maximumAge: 60000 });
  });
}

export function Clock({ state, since, jobs }: { state: "in" | "out" | "break"; since: string | null; jobs: { id: string; label: string }[] }) {
  const router = useRouter();
  const [jobId, setJobId] = useState(jobs[0]?.id ?? "");
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const go = (kind: "in" | "out" | "break_start" | "break_end", breakType?: "paid" | "unpaid") =>
    start(async () => {
      const pos = kind === "in" || kind === "out" ? await position() : null;
      const r = await punch({ kind, breakType, jobId: jobId || undefined, deviceTime: new Date().toISOString(), lat: pos?.lat, lng: pos?.lng, clientId: crypto.randomUUID() });
      if (!r.ok) { setMsg({ bad: true, text: r.error }); return; }
      setMsg({ bad: false, text: r.data.offSite ? "Recorded. You look to be away from the job site, so your manager will see a note." : "Recorded." });
      router.refresh();
    });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <span className="text-[28px] font-light tracking-tight">{state === "in" ? "Clocked in" : state === "break" ? "On break" : "Clocked out"}</span>
        {since ? <span className="text-xs text-muted">since {new Date(since).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</span> : null}
      </div>
      {state === "out" ? (
        <>
          <Field label="Job"><select value={jobId} onChange={(e) => setJobId(e.target.value)} className={inputCls}><option value="">Shop / no job</option>{jobs.map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}</select></Field>
          <Button variant="primary" disabled={pending} onClick={() => go("in")}>Clock in</Button>
        </>
      ) : state === "in" ? (
        <div className="grid grid-cols-2 gap-2">
          <Button disabled={pending} onClick={() => go("break_start", "paid")}>Paid break</Button>
          <Button disabled={pending} onClick={() => go("break_start", "unpaid")}>Lunch (unpaid)</Button>
          <Button variant="primary" className="col-span-2" disabled={pending} onClick={() => go("out")}>Clock out</Button>
        </div>
      ) : (
        <Button variant="primary" disabled={pending} onClick={() => go("break_end")}>End break</Button>
      )}
      <p className="text-xs text-muted">Location is checked only when you clock in or out.</p>
      {msg ? <p role="status" className={`text-sm ${msg.bad ? "text-bad" : "text-good"}`}>{msg.text}</p> : null}
    </div>
  );
}

export function TimeOffForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="grid grid-cols-2 gap-x-5 gap-y-4" action={(fd) => start(async () => {
      const r = await requestTimeOff(Object.fromEntries(fd));
      if (!r.ok) { setError(r.error); return; }
      setError(null); router.refresh();
    })}>
      <Field label="Type"><select name="kind" className={inputCls}><option value="vacation">Vacation</option><option value="sick">Sick</option><option value="personal">Personal</option><option value="family_emergency">Family emergency</option><option value="unpaid">Unpaid</option><option value="other">Other</option></select></Field>
      <Field label="Hours (optional)"><input name="hours" type="number" min={0} step="0.5" className={inputCls} /></Field>
      <Field label="From"><input name="startsOn" type="date" required className={inputCls} /></Field>
      <Field label="To"><input name="endsOn" type="date" required className={inputCls} /></Field>
      <div className="col-span-2"><Field label="Note"><input name="note" className={inputCls} /></Field></div>
      {error ? <p role="alert" className="col-span-2 text-sm text-bad">{error}</p> : null}
      <div className="col-span-2"><Button type="submit" variant="primary" disabled={pending}>Request time off</Button></div>
    </form>
  );
}

export function TimeOffDecision({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const decide = (decision: "approved" | "denied") => start(async () => { await decideTimeOff({ id, decision }); router.refresh(); });
  return (
    <span className="flex gap-2">
      <Button variant="accent" disabled={pending} onClick={() => decide("approved")}>Approve</Button>
      <Button variant="ghost" disabled={pending} onClick={() => decide("denied")}>Deny</Button>
    </span>
  );
}
