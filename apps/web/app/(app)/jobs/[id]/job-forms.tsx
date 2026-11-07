"use client";
import { useAsk } from "@/components/ask";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatUSD, toCents } from "@yantra/core";
import { Button, Field, inputCls } from "@/components/ui";
import { NumberInput } from "@/components/number-input";
import { approveChangeOrder, createChangeOrder, createPayApp, fillSovFromProposal, saveSov } from "../actions";

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<{ ok: boolean; error?: string; data?: unknown }>, after?: (data: unknown) => void) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) { setError(r.error ?? "Something went wrong."); return; }
      after ? after(r.data) : router.refresh();
    });
  return { pending, error, run, router };
}

export function ChangeOrderForm({ jobId }: { jobId: string }) {
  const [open, setOpen] = useState(false);
  const a = useAction();
  if (!open) return <div className="mt-4"><Button onClick={() => setOpen(true)}>New change order</Button></div>;
  return (
    <form
      className="mt-4 grid gap-3 border-t border-line-2 pt-4 md:grid-cols-4"
      action={(fd) => a.run(() => createChangeOrder({ jobId, title: fd.get("title"), reason: fd.get("reason"), gcReference: fd.get("gc"), amount: toCents(String(fd.get("amount") ?? "0")) }), () => { setOpen(false); a.router.refresh(); })}
    >
      <Field label="Title"><input name="title" required className={inputCls} /></Field>
      <Field label="GC reference"><input name="gc" className={inputCls} /></Field>
      <Field label="Amount ($, negative for a credit)"><input name="amount" type="number" step="0.01" required className={`${inputCls} font-mono`} /></Field>
      <Field label="Reason"><input name="reason" className={inputCls} /></Field>
      {a.error ? <p role="alert" className="text-sm text-bad md:col-span-4">{a.error}</p> : null}
      <div className="flex gap-2 md:col-span-4">
        <Button type="submit" variant="primary" disabled={a.pending}>Create change order</Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}

export function ApproveCoButton({ id }: { id: string }) {
  const a = useAction();
  const [dialog, ask] = useAsk();
  return (
    <span className="flex items-center justify-end gap-2">
      {dialog}
      {a.error ? <span className="text-xs text-bad">{a.error}</span> : null}
      <Button variant="accent" disabled={a.pending} onClick={async () => { if (await ask({ title: "Approve change order?", message: "It is added to the contract and to the schedule of values. This can't be undone; a later credit would be a new change order.", confirmLabel: "Approve" })) a.run(() => approveChangeOrder({ id })); }}>Approve</Button>
    </span>
  );
}

interface SovRow { id?: string; key: string; itemNo: string; description: string; scheduledValue: number; fromCo?: boolean }

export function SovEditor({ jobId, contractToDate, editable, lines }: { jobId: string; contractToDate: number; editable: boolean; lines: Omit<SovRow, "key">[] }) {
  const [rows, setRows] = useState<SovRow[]>(() => lines.map((l, i) => ({ ...l, key: l.id ?? `k${i}` })));
  const [dirty, setDirty] = useState(false);
  const a = useAction();
  const total = rows.reduce((s, r) => s + r.scheduledValue, 0);
  const diff = contractToDate - total;
  const set = (key: string, patch: Partial<SovRow>) => { setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r))); setDirty(true); };
  return (
    <div className="flex flex-col gap-3">
      <table className="w-full text-sm">
        <thead><tr><th className="caps-sm w-20 py-2 text-left text-muted">Item</th><th className="caps-sm py-2 text-left text-muted">Description</th><th className="caps-sm w-40 py-2 text-right text-muted">Scheduled value</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-line-2">
              <td className="py-1.5 pr-2">{editable && !r.fromCo ? <input aria-label="Item number" value={r.itemNo} onChange={(e) => set(r.key, { itemNo: e.target.value })} className={`${inputCls} w-full font-mono`} /> : <span className="font-mono">{r.itemNo}</span>}</td>
              <td className="py-1.5 pr-2">{editable && !r.fromCo ? <input aria-label="Description" value={r.description} onChange={(e) => set(r.key, { description: e.target.value })} className={`${inputCls} w-full`} /> : r.description}</td>
              <td className="py-1.5 text-right">{editable && !r.fromCo ? <NumberInput aria-label="Scheduled value" money value={r.scheduledValue} onChange={(v) => set(r.key, { scheduledValue: v })} className="w-full" /> : <span className="font-mono">{formatUSD(r.scheduledValue)}</span>}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-ink">
            <td colSpan={2} className="py-2 text-sm font-semibold">Total {diff !== 0 ? <span className="ml-2 font-normal text-bad">{formatUSD(diff, { sign: true })} to match the contract</span> : <span className="ml-2 font-normal text-good">matches the contract</span>}</td>
            <td className="py-2 text-right font-mono font-semibold">{formatUSD(total)}</td>
          </tr>
        </tfoot>
      </table>
      {editable && rows.length === 0 ? (
        <div className="flex flex-wrap items-center gap-3 rounded-ui bg-band px-3 py-2.5 text-sm">
          <span>Start from the awarded proposal?</span>
          <Button variant="primary" disabled={a.pending} onClick={() => a.run(() => fillSovFromProposal({ jobId }))}>Fill from proposal</Button>
        </div>
      ) : null}
      {editable ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => { setRows((rs) => [...rs, { key: `n${Date.now()}`, itemNo: String(rs.length + 1), description: "", scheduledValue: 0 }]); setDirty(true); }}>Add line</Button>
          <Button variant="primary" disabled={!dirty || a.pending} onClick={() => a.run(() => saveSov({ jobId, lines: rows.map(({ id, itemNo, description, scheduledValue }) => ({ id, itemNo, description, scheduledValue })) }), () => { setDirty(false); a.router.refresh(); })}>Save schedule</Button>
          {a.error ? <span role="alert" className="text-sm text-bad">{a.error}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

export function NewPayAppForm({ jobId }: { jobId: string }) {
  const a = useAction();
  const lastOfMonth = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).toISOString().slice(0, 10);
  return (
    <form className="mt-4 flex flex-wrap items-end gap-2 border-t border-line-2 pt-4" action={(fd) => a.run(() => createPayApp({ jobId, periodTo: fd.get("periodTo") }), (d) => a.router.push(`/billing/${(d as { id: string }).id}`))}>
      <Field label="Period to"><input name="periodTo" type="date" defaultValue={lastOfMonth} required className={inputCls} /></Field>
      <Button type="submit" variant="primary" disabled={a.pending}>New pay application</Button>
      {a.error ? <p role="alert" className="w-full text-sm text-bad">{a.error}</p> : null}
    </form>
  );
}
