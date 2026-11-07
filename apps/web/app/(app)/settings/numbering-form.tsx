"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, inputCls } from "@/components/ui";
import { saveNumbering } from "./actions";

type Digits = 0 | 3 | 4 | 5 | 6;
interface Series { start: string; year: boolean; digits: Digits; next: number }
export interface NumberingValues { estimate: Series; invoice: Series; changeOrder: { middle: string } }

const ALLOWED = /^[A-Za-z0-9\-_/ .]*$/;

/** Exactly what the next document will be called. */
function preview(s: Series, offset = 0): string {
  const n = String(s.next + offset);
  const yy = String(new Date().getFullYear()).slice(-2);
  return `${s.start}${s.year ? `${yy}-` : ""}${s.digits ? n.padStart(s.digits, "0") : n}`;
}

export function NumberingForm({ initial }: { initial: NumberingValues }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const setSeries = (k: "estimate" | "invoice", patch: Partial<Series>) => { setV((x) => ({ ...x, [k]: { ...x[k], ...patch } })); setMsg(null); };

  const row = (k: "estimate" | "invoice", label: string) => {
    const s = v[k];
    return (
      <div className="grid grid-cols-1 gap-3 border-b border-line-2 pb-4 md:grid-cols-[1fr_1fr_auto_1fr] md:items-end">
        <label className="flex flex-col gap-2 text-[12px] font-medium text-ink-2">{label} starts with
          <input value={s.start} maxLength={12} onChange={(e) => ALLOWED.test(e.target.value) && setSeries(k, { start: e.target.value })} className={`${inputCls} font-mono`} placeholder="e.g. YD-" />
        </label>
        <label className="flex flex-col gap-2 text-[12px] font-medium text-ink-2">Next number
          <input type="number" min={1} value={s.next} onChange={(e) => setSeries(k, { next: Math.max(1, Math.floor(Number(e.target.value) || 1)) })} className={`${inputCls} font-mono`} />
        </label>
        <div className="flex flex-col gap-2 text-[12px] font-medium text-ink-2">Options
          <div className="flex min-h-[40px] items-center gap-4">
            <label className="flex items-center gap-2 font-normal"><input type="checkbox" checked={s.year} onChange={(e) => setSeries(k, { year: e.target.checked })} /> Add year</label>
            <label className="flex items-center gap-2 font-normal">Digits
              <select value={s.digits} onChange={(e) => setSeries(k, { digits: Number(e.target.value) as Digits })} className="min-h-[34px] rounded-ui border border-[#c8ced6] bg-white px-2">
                <option value={0}>Any</option><option value={3}>3</option><option value={4}>4</option><option value={5}>5</option><option value={6}>6</option>
              </select>
            </label>
          </div>
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="caps-sm text-muted">Next {label.toLowerCase()}s</span>
          <span className="font-mono text-lg">{preview(s)}</span>
          <span className="font-mono text-xs text-muted">then {preview(s, 1)}, {preview(s, 2)}</span>
        </div>
      </div>
    );
  };

  return (
    <Card title="Document numbers">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">Pick how each document is numbered. The preview shows exactly what the next ones will be. Numbers already used never change, and the next number can only move forward.</p>
        {row("estimate", "Estimate")}
        {row("invoice", "Invoice")}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_1fr_auto_1fr] md:items-end">
          <label className="flex flex-col gap-2 text-[12px] font-medium text-ink-2">Change orders: text between job # and number
            <input value={v.changeOrder.middle} maxLength={12} onChange={(e) => ALLOWED.test(e.target.value) && (setV((x) => ({ ...x, changeOrder: { middle: e.target.value } })), setMsg(null))} className={`${inputCls} font-mono`} placeholder="-CO" />
          </label>
          <p className="text-xs text-muted md:col-span-2">Change orders count 1, 2, 3… on each job.</p>
          <div className="flex flex-col gap-0.5">
            <span className="caps-sm text-muted">For job 2417</span>
            <span className="font-mono text-lg">2417{v.changeOrder.middle}1</span>
            <span className="font-mono text-xs text-muted">then 2417{v.changeOrder.middle}2</span>
          </div>
        </div>
        <div className="flex items-center gap-3 border-t border-line-2 pt-4">
          <Button variant="primary" disabled={pending} onClick={() => start(async () => {
            const r = await saveNumbering(v);
            if (!r.ok) { setMsg({ bad: true, text: r.fieldErrors ? Object.values(r.fieldErrors).flat().join(" ") || r.error : r.error }); return; }
            const raised = r.data.estimateNext !== v.estimate.next || r.data.invoiceNext !== v.invoice.next;
            setV((x) => ({ ...x, estimate: { ...x.estimate, next: r.data.estimateNext }, invoice: { ...x.invoice, next: r.data.invoiceNext } }));
            setMsg({ bad: false, text: raised ? "Saved. A next number was kept higher because lower numbers were already used." : "Saved" });
            router.refresh();
          })}>Save numbering</Button>
          {msg ? <span role="status" className={`text-sm ${msg.bad ? "text-bad" : "text-good"}`}>{msg.text}</span> : null}
        </div>
      </div>
    </Card>
  );
}
