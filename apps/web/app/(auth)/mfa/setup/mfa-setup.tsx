"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { recordMfaSuccess } from "../../actions";
import { Button, Field, inputCls } from "@/components/ui";

/** TOTP enrollment (RFC 6238) using Supabase Auth MFA. The secret never touches our servers. */
export function MfaSetup() {
  const router = useRouter();
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const supabase = supabaseBrowser();
    (async () => {
      // Remove half-finished enrollments from earlier attempts first.
      const { data: list } = await supabase.auth.mfa.listFactors();
      for (const f of list?.all ?? []) if (f.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: f.id });
      const { data, error: e } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `Yantra ${new Date().toISOString().slice(0, 16).replace("T", " ")}` });
      if (e || !data) return setError("Could not start setup. Refresh and try again.");
      setFactorId(data.id);
      setQr(data.totp.qr_code);
      setSecret(data.totp.secret);
    })();
  }, []);

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!factorId || !/^\d{6}$/.test(code)) return setError("Enter the 6-digit code from your app.");
    setBusy(true);
    setError(null);
    const supabase = supabaseBrowser();
    const { data: ch, error: ce } = await supabase.auth.mfa.challenge({ factorId });
    if (ce || !ch) { setBusy(false); return setError("Could not verify. Try again."); }
    const { error: ve } = await supabase.auth.mfa.verify({ factorId, challengeId: ch.id, code });
    setBusy(false);
    if (ve) return setError("That code didn't work. Codes change every 30 seconds.");
    await recordMfaSuccess();
    router.replace("/");
    router.refresh();
  }

  return (
    <form onSubmit={verify} className="flex flex-col gap-5">
      <ol className="flex flex-col gap-4 text-sm">
        <li className="flex flex-col gap-3">
          <span><span className="font-mono text-muted">01</span> Scan this code with your authenticator app.</span>
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt="QR code for your authenticator app" width={180} height={180} className="rounded-ui border border-line" />
          ) : (
            <span className="h-[180px] w-[180px] animate-pulse rounded-ui bg-paper" />
          )}
          {secret ? <span className="text-xs text-muted">Can't scan? Enter this key: <code className="font-mono text-ink">{secret}</code></span> : null}
        </li>
        <li className="flex flex-col gap-2">
          <span><span className="font-mono text-muted">02</span> Enter the 6-digit code it shows.</span>
          <Field label="Code">
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" className={`${inputCls} font-mono tracking-[0.4em]`} />
          </Field>
        </li>
      </ol>
      {error ? <p role="alert" className="text-sm text-bad">{error}</p> : null}
      <Button variant="primary" type="submit" disabled={busy || !factorId} className="justify-center">{busy ? "Checking…" : "Turn on two-step sign-in"}</Button>
    </form>
  );
}
