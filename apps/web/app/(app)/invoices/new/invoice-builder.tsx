"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addDays, buildInvoice, formatUSD, fromCents, retainageReleaseInvoice, termsToDays, toCents, type JobBillingState, type SovBillable } from "@yantra/core";
import { FitPage } from "@/components/fit-page";
import { QbDocument, formatPrintDate } from "@/components/qb-document";
import { Button, Field, inputCls } from "@/components/ui";
import { createInvoice } from "../actions";

type Kind = "progress_percent" | "fixed" | "sov_lines" | "remaining" | "retainage_release";
const KINDS: { key: Kind; label: string; hint: string }[] = [
  { key: "progress_percent", label: "% of contract", hint: "Bill a percent of the contract to date" },
  { key: "fixed", label: "Fixed amount", hint: "Deposit or agreed progress payment" },
  { key: "sov_lines", label: "By SOV line", hint: "Pick lines and percent complete" },
  { key: "remaining", label: "Remaining balance", hint: "Everything left on the contract" },
  { key: "retainage_release", label: "Retainage release", hint: "Release retainage held" },
];

interface Props {
  jobs: { id: string; label: string }[];
  ctx: { job: { id: string; jobNo: string; name: string; siteAddress: string; customer: string }; state: JobBillingState; sov: SovBillable[]; usesPayApps: boolean; retainagePercent: number } | null;
  defaultTerms: string;
  company: { name: string; addressLines: string[]; phone: string | null; fax: string | null; email: string | null; website: string | null };
}

export function InvoiceBuilder({ jobs, ctx, defaultTerms, company }: Props) {
  const router = useRouter();
  const [kind, setKind] = useState<Kind>("progress_percent");
  const [percent, setPercent] = useState(10);
  const [amount, setAmount] = useState(0);
  const [description, setDescription] = useState("");
  const [sovPicks, setSovPicks] = useState<Record<string, number>>({});
  const [retainage, setRetainage] = useState(ctx?.retainagePercent ?? 10);
  const [terms, setTerms] = useState(defaultTerms);
  const [po, setPo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const split = useMemo(() => {
    switch (kind) {
      case "progress_percent": return { kind, percent, description: description || undefined } as const;
      case "fixed": return { kind, amount, description: description || undefined } as const;
      case "sov_lines": return { kind, lines: Object.entries(sovPicks).filter(([, p]) => p > 0).map(([id, p]) => ({ id, percent: p })) } as const;
      case "remaining": return { kind } as const;
      case "retainage_release": return { kind, amount } as const;
    }
  }, [kind, percent, amount, description, sovPicks]);

  const draft = useMemo(() => {
    if (!ctx) return null;
    if (split.kind === "retainage_release") return retainageReleaseInvoice(split.amount, `${ctx.job.jobNo} · ${ctx.job.name}`);
    return buildInvoice(ctx.state, split, { retainagePercent: retainage, projectLabel: `${ctx.job.jobNo} · ${ctx.job.name}`, sov: ctx.sov });
  }, [ctx, split, retainage]);

  if (!ctx) {
    return (
      <form action="/invoices/new" className="flex max-w-xl items-end gap-2 rounded-ui border border-line bg-white p-6">
        <Field label="Job"><select name="job" required className={`${inputCls} w-96`}>{jobs.map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}</select></Field>
        <Button type="submit" variant="primary">Continue</Button>
      </form>
    );
  }
  const today = new Date().toISOString().slice(0, 10);
  const remaining = ctx.state.contractToDate - ctx.state.invoicedGross;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(460px,1fr)_minmax(560px,1fr)]">
      <div className="flex flex-col gap-5">
        {ctx.usesPayApps ? (
          <p className="rounded-ui border border-warn/40 bg-[#FFF7EA] px-4 py-3 text-sm">
            This job is billed with <strong>AIA pay applications</strong>. Progress billed here won&apos;t show on the G703, so the next pay app could bill the same work again. Use a pay application for progress; use this only for retainage release or separate charges.
          </p>
        ) : null}
        <section className="grid grid-cols-3 gap-3 rounded-ui border border-line bg-white p-4 text-sm">
          <div className="flex flex-col"><span className="caps-sm text-muted">Contract to date</span><span className="font-mono text-base">{formatUSD(ctx.state.contractToDate)}</span></div>
          <div className="flex flex-col"><span className="caps-sm text-muted">Billed</span><span className="font-mono text-base">{formatUSD(ctx.state.invoicedGross)}</span></div>
          <div className="flex flex-col"><span className="caps-sm text-muted">Left to bill</span><span className="font-mono text-base">{formatUSD(remaining)}</span></div>
        </section>

        <fieldset className="flex flex-col gap-2">
          <legend className="caps-sm mb-2 text-muted">How to split</legend>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
            {KINDS.map((k) => (
              <button key={k.key} type="button" onClick={() => setKind(k.key)} aria-pressed={kind === k.key}
                className={`flex flex-col items-start gap-1 rounded-ui border p-3 text-left ${kind === k.key ? "border-ink bg-white shadow-[inset_3px_0_0_var(--accent)]" : "border-line bg-white/60 hover:border-ink"}`}>
                <span className="text-sm font-semibold">{k.label}</span><span className="text-xs text-muted">{k.hint}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <section className="flex flex-col gap-3 rounded-ui border border-line bg-white p-6">
          {kind === "progress_percent" ? (
            <div className="grid grid-cols-2 gap-x-5 gap-y-4">
              <Field label="Percent of contract"><input type="number" min={0} max={100} step="0.1" value={percent} onChange={(e) => setPercent(Number(e.target.value))} className={`${inputCls} font-mono`} /></Field>
              <Field label="Description (optional)"><input value={description} onChange={(e) => setDescription(e.target.value)} className={inputCls} /></Field>
            </div>
          ) : null}
          {kind === "fixed" || kind === "retainage_release" ? (
            <div className="grid grid-cols-2 gap-x-5 gap-y-4">
              <Field label={kind === "fixed" ? "Amount ($)" : `Amount ($) · ${formatUSD(ctx.state.retainageHeld)} held`}><input type="number" min={0} step="0.01" value={fromCents(amount)} onChange={(e) => setAmount(toCents(e.target.value))} className={`${inputCls} font-mono`} /></Field>
              {kind === "fixed" ? <Field label="Description (optional)"><input value={description} onChange={(e) => setDescription(e.target.value)} className={inputCls} /></Field> : (
                <div className="flex items-end"><Button type="button" onClick={() => setAmount(ctx.state.retainageHeld)}>Release all</Button></div>
              )}
            </div>
          ) : null}
          {kind === "sov_lines" ? (
            ctx.sov.length ? (
              <table className="w-full text-sm">
                <thead><tr><th className="caps-sm py-1.5 text-left text-muted">Line</th><th className="caps-sm py-1.5 text-right text-muted">Scheduled</th><th className="caps-sm py-1.5 text-right text-muted">Billed</th><th className="caps-sm w-28 py-1.5 text-right text-muted">% this invoice</th></tr></thead>
                <tbody>
                  {ctx.sov.map((s) => (
                    <tr key={s.id} className="border-t border-line-2">
                      <td className="py-1.5">{s.label}</td>
                      <td className="py-1.5 text-right font-mono">{formatUSD(s.scheduledValue)}</td>
                      <td className="py-1.5 text-right font-mono text-muted">{formatUSD(s.billedToDate)}</td>
                      <td className="py-1"><input aria-label={`Percent for ${s.label}`} type="number" min={0} max={100} step="1" value={sovPicks[s.id] ?? 0} onChange={(e) => setSovPicks((p) => ({ ...p, [s.id]: Number(e.target.value) }))} className={`${inputCls} w-24 text-right font-mono`} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="text-sm text-muted">This job has no schedule of values yet.</p>
          ) : null}
          {kind === "remaining" ? <p className="text-sm">Bills the remaining {formatUSD(remaining)}.</p> : null}

          <div className="grid grid-cols-3 gap-3 border-t border-line-2 pt-3">
            {kind !== "retainage_release" ? <Field label="Retainage %"><input type="number" min={0} max={50} step="0.5" value={retainage} onChange={(e) => setRetainage(Number(e.target.value))} className={`${inputCls} font-mono`} /></Field> : <span />}
            <Field label="Terms"><input value={terms} onChange={(e) => setTerms(e.target.value)} className={inputCls} /></Field>
            <Field label="P.O. No."><input value={po} onChange={(e) => setPo(e.target.value)} className={inputCls} /></Field>
          </div>
        </section>

        {draft?.warnings.length ? <ul className="text-sm text-warn">{draft.warnings.map((w) => <li key={w}>{w}</li>)}</ul> : null}
        {error ? <p role="alert" className="text-sm text-bad">{error}</p> : null}
        <div className="flex items-center gap-3">
          <Button variant="primary" disabled={pending || !draft || draft.total === 0} onClick={() => start(async () => {
            setError(null);
            const r = await createInvoice({ jobId: ctx.job.id, split, retainagePercent: kind === "retainage_release" ? 0 : retainage, poNumber: po, terms });
            if (!r.ok) { setError(r.error); return; }
            router.push(`/invoices/${r.data.id}`);
          })}>Create draft invoice</Button>
          {draft ? <span className="text-sm text-muted">Left to bill after this: <span className="font-mono text-ink">{formatUSD(draft.remainingAfter)}</span></span> : null}
        </div>
      </div>

      <div className="flex justify-center rounded-ui bg-[#D9DDE2] p-6">
        <FitPage>
          <QbDocument
            title="Invoice" numberLabel="Invoice #" number="Draft" date={formatPrintDate(today)} company={company}
            nameAddress={ctx.job.customer} shipTo={[ctx.job.name, ctx.job.siteAddress].filter(Boolean).join("\n")}
            infoRow={[{ label: "P.O. No.", value: po }, { label: "Terms", value: terms }, { label: "Due Date", value: formatPrintDate(addDays(today, termsToDays(terms))) }, { label: "Project", value: ctx.job.jobNo }]}
            rows={(draft?.lines ?? []).map((l) => ({ heading: l.description.split("\n")[0] ?? "", notes: l.description.split("\n").slice(1).join("\n") || undefined, qty: l.quantityLabel, rate: l.rate, amount: l.amount }))}
            totals={[...(draft?.retainageWithheld ? [{ label: "Gross", value: draft.gross }] : []), { label: "Total", value: draft?.total ?? 0, strong: true }]}
          />
        </FitPage>
      </div>
    </div>
  );
}
