"use client";
import { useAsk } from "@/components/ask";
import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";

type Result = { ok: true; data: unknown } | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

/** A small create form that calls a secure server action and refreshes the page. */
export function QuickForm({ action, label, children, cols = 4 }: { action: (input: Record<string, unknown>) => Promise<Result>; label: string; children: ReactNode; cols?: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <div><Button variant="primary" onClick={() => setOpen(true)}>{label}</Button></div>;
  return (
    <form
      className="grid gap-3 rounded-ui border border-line bg-white p-4"
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
      action={(fd) => start(async () => {
        const r = await action(Object.fromEntries(fd));
        if (!r.ok) { setError(r.fieldErrors ? `${r.error} ${Object.entries(r.fieldErrors).map(([k, v]) => `${k}: ${v.join(", ")}`).join("; ")}` : r.error); return; }
        setError(null); setOpen(false); router.refresh();
      })}
    >
      {children}
      {error ? <p role="alert" className="text-sm text-bad" style={{ gridColumn: `span ${cols}` }}>{error}</p> : null}
      <div className="flex gap-2" style={{ gridColumn: `span ${cols}` }}>
        <Button type="submit" variant="primary" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}

/** A one-click status change with optional confirmation. */
export function StatusButton({ action, input, label, confirm, variant = "secondary" }: { action: (input: Record<string, unknown>) => Promise<Result>; input: Record<string, unknown>; label: string; confirm?: string; variant?: "primary" | "secondary" | "accent" | "ghost" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [dialog, ask] = useAsk();
  return (
    <span className="inline-flex items-center gap-2">
      {dialog}
      {error ? <span className="text-xs text-bad">{error}</span> : null}
      <Button variant={variant} disabled={pending} onClick={async () => { if (confirm && !(await ask({ title: label, message: confirm, confirmLabel: label }))) return; start(async () => { const r = await action(input); if (!r.ok) setError(r.error); else router.refresh(); }); }}>{label}</Button>
    </span>
  );
}
