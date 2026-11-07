"use client";
import { useAsk } from "@/components/ask";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Button, Card, Status } from "@/components/ui";
import { setNewPassword } from "@/app/(auth)/actions";

interface Factor { id: string; name: string; status: string; created: string }

export function SecurityPanel({ email, mfaRequired, factors, logins }: { email: string; mfaRequired: boolean; factors: Factor[]; logins: { at: string; ip: string | null; agent: string | null }[] }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [dialog, ask] = useAsk();
  const verified = factors.filter((f) => f.status === "verified");

  const removeFactor = async (f: Factor) => {
    if (mfaRequired && verified.length <= 1) { setMsg({ bad: true, text: "Your role requires two-step sign-in. Add another authenticator before removing this one." }); return; }
    if (!(await ask({ title: `Remove "${f.name}"?`, message: "You won't be able to use it to sign in.", confirmLabel: "Remove", danger: true }))) return;
    start(async () => {
      const { error } = await supabaseBrowser().auth.mfa.unenroll({ factorId: f.id });
      setMsg(error ? { bad: true, text: "Could not remove it. Sign in again with your code and retry." } : { bad: false, text: "Removed" });
      router.refresh();
    });
  };

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      {dialog}
      <Card title="Two-step sign-in">
        <p className="mb-3 text-sm text-muted">A 6-digit code from an authenticator app (Google Authenticator, 1Password, Authy, Microsoft Authenticator) is needed after your password{mfaRequired ? ". Your role requires it." : "."}</p>
        <ul className="flex flex-col">
          {factors.map((f) => (
            <li key={f.id} className="flex items-center justify-between border-t border-line-2 py-2 text-sm">
              <span>{f.name} <span className="text-xs text-muted">· added {new Date(f.created).toLocaleDateString("en-US")}</span></span>
              <span className="flex items-center gap-3"><Status tone={f.status === "verified" ? "good" : "muted"}>{f.status}</Status><button type="button" className="text-xs text-muted hover:text-bad" onClick={() => void removeFactor(f)} disabled={pending}>Remove</button></span>
            </li>
          ))}
        </ul>
        <div className="mt-3"><Button onClick={() => router.push("/mfa/setup?add=1")}>Add an authenticator</Button></div>
      </Card>

      <Card title="Password">
        <form className="flex flex-col gap-3" action={(fd) => start(async () => {
          const r = await setNewPassword(undefined, fd);
          setMsg(r?.error ? { bad: true, text: r.error } : { bad: false, text: "Password changed" });
        })}>
          <input type="email" autoComplete="username" value={email} readOnly hidden />
          <label className="flex flex-col gap-2 text-[12px] font-medium text-ink-2">New password<input name="password" type="password" autoComplete="new-password" minLength={12} required className="min-h-[40px] rounded-ui border border-[#c8ced6] px-3 font-normal" /></label>
          <label className="flex flex-col gap-2 text-[12px] font-medium text-ink-2">Repeat new password<input name="confirm" type="password" autoComplete="new-password" minLength={12} required className="min-h-[40px] rounded-ui border border-[#c8ced6] px-3 font-normal" /></label>
          <p className="text-xs text-muted">At least 12 characters with upper and lower case letters and a number.</p>
          <div><Button type="submit" variant="primary" disabled={pending}>Change password</Button></div>
        </form>
      </Card>

      <Card title="Sessions">
        <p className="mb-3 text-sm text-muted">Lost a phone or used a shared computer? Sign out everywhere, including this browser.</p>
        <Button onClick={() => start(async () => { await supabaseBrowser().auth.signOut({ scope: "global" }); router.push("/login"); })} disabled={pending}>Sign out of all devices</Button>
      </Card>

      <Card title="Recent sign-ins">
        {logins.length ? logins.map((l, i) => (
          <div key={i} className="flex justify-between gap-3 border-t border-line-2 py-1.5 text-xs first:border-0">
            <span>{new Date(l.at).toLocaleString("en-US")}</span><span className="font-mono text-muted">{l.ip ?? ""}</span><span className="truncate text-muted">{(l.agent ?? "").slice(0, 60)}</span>
          </div>
        )) : <p className="text-sm text-muted">No sign-ins recorded yet.</p>}
      </Card>
      {msg ? <p role="status" className={`text-sm xl:col-span-2 ${msg.bad ? "text-bad" : "text-good"}`}>{msg.text}</p> : null}
    </div>
  );
}
