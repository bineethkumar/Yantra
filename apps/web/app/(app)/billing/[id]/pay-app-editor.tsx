"use client";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { computePayApp, formatUSD, fromCents, invoiceFromPayApp, toCents, type G702Summary, type SovLine, type SovLinePeriod } from "@yantra/core";
import { Button, Status, inputCls } from "@/components/ui";
import { savePayApp, sendPayApp } from "../actions";

interface Props {
  payApp: { id: string; number: number; periodTo: string; status: string; retainagePercent: number };
  job: { id: string; jobNo: string; name: string; originalContract: number };
  netChangeOrders: number;
  previousCertificates: number;
  previous: { totalCompletedAndStored: number; totalRetainage: number };
  lines: SovLine[];
  period: SovLinePeriod[];
  frozen: G702Summary | null;
  invoice: { id: string; number: string } | null;
  canEdit: boolean;
  canSend: boolean;
}

export function PayAppEditor(p: Props) {
  const router = useRouter();
  const locked = p.payApp.status !== "draft" || !p.canEdit;
  const [period, setPeriod] = useState(p.period);
  const [ret, setRet] = useState(p.payApp.retainagePercent);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const result = useMemo(
    () => computePayApp({ originalContractSum: p.job.originalContract, netChangeOrders: p.netChangeOrders, lines: p.lines, period, retainage: { workPercent: ret, storedPercent: ret }, previousCertificates: p.previousCertificates }),
    [p.job.originalContract, p.netChangeOrders, p.lines, period, ret, p.previousCertificates],
  );
  const s = p.frozen ?? result.summary;
  const inv = invoiceFromPayApp({ id: p.payApp.id, number: p.payApp.number, periodTo: p.payApp.periodTo, summary: s }, p.previous, `${p.job.jobNo} · ${p.job.name}`);

  const set = (lineId: string, patch: Partial<SovLinePeriod>) => { setPeriod((ps) => ps.map((x) => (x.lineId === lineId ? { ...x, ...patch } : x))); setDirty(true); setMsg(null); };
  const setPct = (line: SovLine, pct: number) => {
    // Enter a percent complete to date; E = target − D − F, never negative.
    const f = period.find((x) => x.lineId === line.id)?.storedNow ?? 0;
    const target = Math.round((line.scheduledValue * Math.min(Math.max(pct, 0), 100)) / 100);
    set(line.id, { thisPeriodWork: Math.max(0, target - line.previousWork - f) });
  };

  const save = () =>
    new Promise<boolean>((resolve) =>
      start(async () => {
        const r = await savePayApp({ payAppId: p.payApp.id, retainagePercent: ret, lines: period.map((x) => ({ sovLineId: x.lineId, thisPeriodWork: x.thisPeriodWork, storedNow: x.storedNow })) });
        if (!r.ok) { setMsg({ bad: true, text: r.error }); resolve(false); return; }
        setDirty(false); setMsg({ bad: false, text: "Saved" }); resolve(true);
      }),
    );
  const send = async () => {
    if (!window.confirm(`Send pay application #${p.payApp.number} and create invoice for ${formatUSD(s.currentPaymentDue)}? Both are locked once sent.`)) return;
    if (dirty && !(await save())) return;
    start(async () => {
      const r = await sendPayApp({ payAppId: p.payApp.id });
      if (!r.ok) { setMsg({ bad: true, text: r.error }); return; }
      router.push(`/invoices/${r.data.invoiceId}`);
    });
  };

  const rows = p.frozen ? null : result.rows;
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
        <div className="flex flex-col gap-1">
          <span className="caps-sm text-muted"><Link href={`/jobs/${p.job.id}`} className="hover:underline">Job {p.job.jobNo}</Link> · AIA G702 / G703</span>
          <h1 className="text-[28px] font-light tracking-tight">Application #{p.payApp.number} <span className="text-muted">· period to {p.payApp.periodTo}</span></h1>
          <span className="text-sm">{p.job.name}</span>
        </div>
        <div className="flex items-center gap-3">
          <Status tone={p.payApp.status === "draft" ? "muted" : "info"}>{p.payApp.status}</Status>
          {p.invoice ? <Link href={`/invoices/${p.invoice.id}`} className="text-sm font-medium underline underline-offset-2">Invoice {p.invoice.number}</Link> : null}
        </div>
      </header>

      <div className="grid gap-6 2xl:grid-cols-[1fr_380px]">
        <div className="overflow-x-auto rounded-ui border border-line bg-white">
          <table className="w-full min-w-[980px] text-[13px]">
            <thead className="bg-band">
              <tr className="text-left">
                {["A Item", "B Description", "C Scheduled", "D Previous", "E This period", "F Stored now", "G Completed & stored", "% ", "H Balance", "I Retainage"].map((h, i) => (
                  <th key={h} className={`caps-sm px-2.5 py-2 font-medium text-muted ${i > 1 ? "text-right" : ""}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(rows ?? result.rows).map((r) => {
                const line = p.lines.find((l) => l.id === r.lineId)!;
                const per = period.find((x) => x.lineId === r.lineId);
                return (
                  <tr key={r.lineId} className="border-t border-line-2">
                    <td className="px-2.5 py-1.5 font-mono">{r.itemNo}</td>
                    <td className="px-2.5 py-1.5">{r.description}</td>
                    <td className="px-2.5 py-1.5 text-right font-mono">{formatUSD(r.c_scheduledValue)}</td>
                    <td className="px-2.5 py-1.5 text-right font-mono text-muted">{formatUSD(r.d_previous)}</td>
                    <td className="px-1.5 py-1 text-right">
                      {locked ? <span className="font-mono">{formatUSD(r.e_thisPeriod)}</span> : (
                        <input aria-label={`This period, item ${r.itemNo}`} type="number" min={0} step="0.01" value={fromCents(per?.thisPeriodWork ?? 0)} onChange={(e) => set(r.lineId, { thisPeriodWork: toCents(e.target.value) })} className={`${inputCls} w-32 text-right font-mono`} />
                      )}
                    </td>
                    <td className="px-1.5 py-1 text-right">
                      {locked ? <span className="font-mono">{formatUSD(r.f_storedNow)}</span> : (
                        <input aria-label={`Stored now, item ${r.itemNo}`} type="number" min={0} step="0.01" value={fromCents(per?.storedNow ?? 0)} onChange={(e) => set(r.lineId, { storedNow: toCents(e.target.value) })} className={`${inputCls} w-28 text-right font-mono`} />
                      )}
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono">{formatUSD(r.g_completedAndStored)}</td>
                    <td className="px-1.5 py-1 text-right">
                      {locked ? <span className="font-mono">{r.percentComplete.toFixed(1)}%</span> : (
                        <input aria-label={`Percent complete, item ${r.itemNo}`} type="number" min={0} max={100} step="0.1" value={Number(r.percentComplete.toFixed(1))} onChange={(e) => setPct(line, Number(e.target.value))} className={`${inputCls} w-20 text-right font-mono`} />
                      )}
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono text-muted">{formatUSD(r.h_balanceToFinish)}</td>
                    <td className="px-2.5 py-1.5 text-right font-mono">{formatUSD(r.i_retainage)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {result.errors.length && !p.frozen ? <p role="alert" className="border-t border-line px-3 py-2 text-sm text-bad">{result.errors.join(" ")}</p> : null}
        </div>

        <aside className="flex flex-col gap-4">
          <section className="rounded-ui border border-line bg-white p-4">
            <h2 className="caps-sm mb-3 text-muted">G702 summary</h2>
            <dl className="flex flex-col text-sm">
              {([
                ["1 Original contract sum", s.originalContractSum],
                ["2 Net change by change orders", s.netChangeOrders],
                ["3 Contract sum to date", s.contractSumToDate],
                ["4 Total completed & stored", s.totalCompletedAndStored],
                ["5 Retainage", s.totalRetainage],
                ["6 Total earned less retainage", s.totalEarnedLessRetainage],
                ["7 Less previous certificates", s.lessPreviousCertificates],
              ] as const).map(([l, v]) => (
                <div key={l} className="flex justify-between border-b border-line-2 py-1.5"><dt className="text-muted">{l}</dt><dd className="font-mono">{formatUSD(v)}</dd></div>
              ))}
              <div className="mt-2 flex items-baseline justify-between"><dt className="font-semibold">8 Current payment due</dt><dd className="font-mono text-xl font-semibold">{formatUSD(s.currentPaymentDue)}</dd></div>
              <div className="flex justify-between py-1 text-xs text-muted"><dt>9 Balance to finish incl. retainage</dt><dd className="font-mono">{formatUSD(s.balanceToFinishIncludingRetainage)}</dd></div>
            </dl>
            {!locked ? (
              <label className="mt-3 flex items-center justify-between gap-2 border-t border-line-2 pt-3 text-sm">Retainage %
                <input type="number" min={0} max={50} step="0.5" value={ret} onChange={(e) => { setRet(Number(e.target.value)); setDirty(true); }} className={`${inputCls} w-24 text-right font-mono`} />
              </label>
            ) : null}
          </section>

          <section className="relative rounded-ui border border-line bg-white p-4">
            <span className="absolute -left-px -top-px h-3 w-3 border-l-2 border-t-2 border-accent" />
            <h2 className="caps-sm mb-2 text-muted">Invoice this creates</h2>
            {inv.lines.map((l, i) => (
              <div key={i} className="flex justify-between gap-3 py-1 text-sm"><span className="whitespace-pre-line text-muted">{l.description.split("\n").at(-1)}</span><span className="font-mono">{formatUSD(l.amount)}</span></div>
            ))}
            <div className="mt-2 flex justify-between border-t border-line pt-2 text-sm font-semibold"><span>Invoice total</span><span className="font-mono">{formatUSD(inv.total)}</span></div>
            {inv.total === s.currentPaymentDue ? <p className="mt-2 text-xs text-good">Matches G702 line 8.</p> : <p className="mt-2 text-xs text-bad">{inv.warnings.join(" ")}</p>}
          </section>

          {!locked || p.canSend ? (
            <div className="flex flex-wrap items-center gap-2">
              {!locked ? <Button onClick={() => void save()} disabled={pending || !dirty}>{dirty ? "Save" : "Saved"}</Button> : null}
              {p.payApp.status === "draft" && p.canSend ? <Button variant="primary" onClick={() => void send()} disabled={pending || result.errors.length > 0}>Send and create invoice</Button> : null}
              <Button variant="ghost" onClick={() => window.print()}>Print</Button>
            </div>
          ) : null}
          {msg ? <p role="status" className={`text-sm ${msg.bad ? "text-bad" : "text-good"}`}>{msg.text}</p> : null}
        </aside>
      </div>
    </div>
  );
}
