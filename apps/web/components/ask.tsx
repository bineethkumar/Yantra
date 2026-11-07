"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

interface AskOptions {
  title: string;
  message?: ReactNode;
  /** When set, asks for text (a reason, a job number…). */
  input?: { label: string; placeholder?: string; defaultValue?: string; minLength?: number; multiline?: boolean };
  confirmLabel?: string;
  danger?: boolean;
}

/**
 * In-app replacement for window.confirm / window.prompt: styled, keyboard friendly,
 * and it doesn't freeze the page.
 *   const [dialog, ask] = useAsk();  …  const v = await ask({...});  …  return <>{dialog}</>
 * Resolves to the text (input dialogs), true (confirm dialogs) or null (cancelled).
 */
export function useAsk(): [ReactNode, (o: AskOptions) => Promise<string | true | null>] {
  const [state, setState] = useState<{ o: AskOptions; resolve: (v: string | true | null) => void } | null>(null);
  const ask = useCallback((o: AskOptions) => new Promise<string | true | null>((resolve) => setState({ o, resolve })), []);
  const close = (v: string | true | null) => { state?.resolve(v); setState(null); };
  return [state ? <AskDialog key={state.o.title} o={state.o} onClose={close} /> : null, ask];
}

function AskDialog({ o, onClose }: { o: AskOptions; onClose: (v: string | true | null) => void }) {
  const [value, setValue] = useState(o.input?.defaultValue ?? "");
  const first = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    (o.input ? first.current : ok.current)?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(null); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [o.input, onClose]);
  const tooShort = o.input ? value.trim().length < (o.input.minLength ?? 1) : false;
  const submit = () => { if (!tooShort) onClose(o.input ? value.trim() : true); };
  const field = "w-full rounded-ui border border-[#c8ced6] bg-white px-3 py-2 text-sm";
  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center bg-[#111418]/45 p-6 pt-[18vh]" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(null); }}>
      <form role="dialog" aria-modal="true" aria-label={o.title} onSubmit={(e) => { e.preventDefault(); submit(); }} className="relative flex w-full max-w-md flex-col gap-4 rounded-ui border border-line bg-white p-6 text-left font-normal normal-case tracking-normal text-ink shadow-[0_20px_60px_rgba(17,20,24,.25)]">
        <span className="absolute -left-px -top-px h-3 w-3 border-l-2 border-t-2 border-accent" />
        <h2 className="text-lg font-semibold">{o.title}</h2>
        {o.message ? <div className="text-sm text-muted">{o.message}</div> : null}
        {o.input ? (
          <label className="flex flex-col gap-1.5 text-xs font-medium">{o.input.label}
            {o.input.multiline
              ? <textarea ref={first} rows={3} value={value} placeholder={o.input.placeholder} onChange={(e) => setValue(e.target.value)} className={field} />
              : <input ref={first} value={value} placeholder={o.input.placeholder} onChange={(e) => setValue(e.target.value)} className={field} />}
            {o.input.minLength && o.input.minLength > 1 ? <span className="font-normal text-muted">At least {o.input.minLength} characters.</span> : null}
          </label>
        ) : null}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => onClose(null)} className="min-h-[40px] rounded-ui px-4 text-sm font-medium hover:bg-band">Cancel</button>
          <button ref={ok} type="submit" disabled={tooShort} className={`min-h-[40px] rounded-ui px-5 text-sm font-semibold text-white disabled:opacity-50 ${o.danger ? "bg-bad" : "bg-ink"}`}>{o.confirmLabel ?? "OK"}</button>
        </div>
      </form>
    </div>
  );
}
