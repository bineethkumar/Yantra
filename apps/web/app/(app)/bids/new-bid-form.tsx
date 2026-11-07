"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createBid } from "./actions";
import { Button, Field, inputCls } from "@/components/ui";

export function NewBidForm({ open: initial }: { open: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(initial);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  if (!open) return <div><Button variant="primary" onClick={() => setOpen(true)}>New bid</Button></div>;

  return (
    <form
      className="grid grid-cols-1 gap-4 rounded-ui border border-line bg-white p-5 md:grid-cols-3"
      action={(fd) =>
        start(async () => {
          const res = await createBid(Object.fromEntries(fd));
          if (!res.ok) { setError(res.error); setFieldErrors(res.fieldErrors ?? {}); return; }
          router.push(`/bids/${res.data.id}`);
        })
      }
    >
      <Field label="Project name" error={fieldErrors.projectName}><input name="projectName" required className={inputCls} /></Field>
      <Field label="Contractor" error={fieldErrors.customerName}><input name="customerName" required className={inputCls} /></Field>
      <Field label="Due date and time"><input name="dueAt" type="datetime-local" className={inputCls} /></Field>
      <Field label="Project address"><input name="projectAddress" className={inputCls} /></Field>
      <Field label="State (VA uses the Virginia tax formula)"><input name="state" maxLength={2} className={`${inputCls} uppercase`} /></Field>
      <Field label="Estimated value ($)"><input name="bidValue" type="number" min={0} step="0.01" className={inputCls} /></Field>
      {error ? <p role="alert" className="text-sm text-bad md:col-span-3">{error}</p> : null}
      <div className="flex gap-2 md:col-span-3">
        <Button variant="primary" type="submit" disabled={pending}>{pending ? "Creating…" : "Create bid"}</Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}
