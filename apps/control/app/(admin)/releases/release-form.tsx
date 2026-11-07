"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, inputCls } from "@/components/ui";
import { createRelease } from "../actions";

export function ReleaseForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="grid max-w-3xl grid-cols-[140px_120px_1fr_auto] items-end gap-3 rounded-ui border border-line bg-white p-4" action={(fd) => start(async () => { const r = await createRelease(Object.fromEntries(fd)); if (!r.ok) setError(r.error); else { setError(null); router.refresh(); } })}>
      <Field label="Version"><input name="version" placeholder="0.2.0" required className={`${inputCls} font-mono`} /></Field>
      <Field label="Schema"><input name="schemaVersion" placeholder="0008" required className={`${inputCls} font-mono`} /></Field>
      <Field label="Notes"><input name="notes" className={inputCls} /></Field>
      <Button type="submit" variant="primary" disabled={pending}>Add release</Button>
      {error ? <p role="alert" className="col-span-4 text-sm text-bad">{error}</p> : null}
    </form>
  );
}
