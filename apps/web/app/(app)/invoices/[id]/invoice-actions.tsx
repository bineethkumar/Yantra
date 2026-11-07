"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatUSD, fromCents, toCents } from "@yantra/core";
import { Button, Field, inputCls } from "@/components/ui";
import { recordPayment, sendInvoice, voidInvoice } from "../actions";

export function InvoiceActions({ invoice, payLink, canSend, canPay }: { invoice: { id: string; status: string; open: number; paid: number }; payLink: string | null; canSend: boolean; canPay: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);
  const [paying, setPaying] = useState(false);
  const [amount, setAmount] = useState(invoice.open);
  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, ok: string) =>
    start(async () => { const r = await fn(); if (!r.ok) setMsg({ bad: true, text: r.error }); else { setMsg({ bad: false, text: ok }); setPaying(false); router.refresh(); } });

  const live = !["draft", "void", "paid"].includes(invoice.status);
  return (
    <section className="flex flex-col gap-3 rounded-ui border border-line bg-white p-4">
      <div className="flex flex-wrap gap-2">
        {invoice.status === "draft" && canSend ? <Button variant="primary" disabled={pending} onClick={() => run(async () => { const r = await sendInvoice({ id: invoice.id }); return r.ok ? { ok: true } : r; }, "Sent. The invoice is now locked.")}>Send invoice</Button> : null}
        {live && canPay ? <Button variant="accent" onClick={() => setPaying((v) => !v)}>Record payment</Button> : null}
        <Button variant="ghost" onClick={() => window.print()}>Print / PDF</Button>
        {payLink ? <Button variant="ghost" onClick={() => { void navigator.clipboard.writeText(payLink); setMsg({ bad: false, text: "Customer link copied" }); }}>Copy customer link</Button> : null}
      </div>

      {paying ? (
        <form className="grid grid-cols-2 gap-3 border-t border-line-2 pt-3" action={(fd) => run(async () => {
          const r = await recordPayment({ receivedOn: fd.get("receivedOn"), method: fd.get("method"), reference: fd.get("reference"), amount, allocations: [{ invoiceId: invoice.id, amount }] });
          return r.ok ? { ok: true } : r;
        }, "Payment recorded")}>
          <Field label="Amount ($)"><input type="number" min={0} step="0.01" max={fromCents(invoice.open)} value={fromCents(amount)} onChange={(e) => setAmount(toCents(e.target.value))} className={`${inputCls} font-mono`} /></Field>
          <Field label="Received"><input name="receivedOn" type="date" defaultValue={new Date().toISOString().slice(0, 10)} className={inputCls} /></Field>
          <Field label="Method"><select name="method" className={inputCls}><option value="check">Check</option><option value="ach">ACH</option><option value="wire">Wire</option><option value="card">Card</option><option value="other">Other</option></select></Field>
          <Field label="Check # / reference"><input name="reference" className={inputCls} /></Field>
          <div className="col-span-2"><Button type="submit" variant="primary" disabled={pending || amount <= 0}>Apply {formatUSD(amount)}</Button></div>
        </form>
      ) : null}

      {canSend && invoice.paid === 0 && invoice.status !== "void" ? (
        <button type="button" className="self-start text-xs text-muted underline-offset-2 hover:text-bad hover:underline" disabled={pending}
          onClick={() => { const reason = window.prompt("Reason for voiding this invoice:"); if (reason) run(async () => { const r = await voidInvoice({ id: invoice.id, reason }); return r.ok ? { ok: true } : r; }, "Invoice voided"); }}>
          Void invoice
        </button>
      ) : null}
      {msg ? <p role="status" className={`text-sm ${msg.bad ? "text-bad" : "text-good"}`}>{msg.text}</p> : null}
    </section>
  );
}
