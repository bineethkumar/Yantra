"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { recordMfaSuccess, signOut } from "../../actions";
import { Button, Field, inputCls } from "@/components/ui";

export function MfaVerify() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tries, setTries] = useState(0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) return setError("Enter the 6-digit code.");
    if (tries >= 5) return setError("Too many tries. Sign out and start again.");
    setBusy(true);
    setError(null);
    const supabase = supabaseBrowser();
    const { data: factors } = await supabase.auth.mfa.listFactors();
    const factor = factors?.totp.find((f) => f.status === "verified");
    if (!factor) { setBusy(false); router.replace("/mfa/setup"); return; }
    const { data: ch } = await supabase.auth.mfa.challenge({ factorId: factor.id });
    const { error: ve } = ch ? await supabase.auth.mfa.verify({ factorId: factor.id, challengeId: ch.id, code }) : { error: new Error("challenge") };
    setBusy(false);
    if (ve) { setTries((t) => t + 1); return setError("That code didn't work. Codes change every 30 seconds."); }
    await recordMfaSuccess();
    router.replace("/");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label="6-digit code">
        <input autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" className={`${inputCls} font-mono text-lg tracking-[0.5em]`} />
      </Field>
      {error ? <p role="alert" className="text-sm text-bad">{error}</p> : null}
      <Button variant="primary" type="submit" disabled={busy} className="justify-center">{busy ? "Checking…" : "Verify"}</Button>
      <button type="button" onClick={() => signOut()} className="text-left text-sm text-muted underline">Use a different account</button>
    </form>
  );
}
