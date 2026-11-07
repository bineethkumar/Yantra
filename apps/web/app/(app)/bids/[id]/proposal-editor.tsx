"use client";
import { useAsk } from "@/components/ask";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatUSD, priceProposal, type TaxMethod } from "@yantra/core";
import { FitPage } from "@/components/fit-page";
import { QbDocument, formatPrintDate, type QbRow } from "@/components/qb-document";
import { Button, Status, inputCls } from "@/components/ui";
import { NumberInput } from "@/components/number-input";
import { awardBid, newRound, saveProposal, sendProposal } from "../actions";

export interface EditorLine {
  id?: string;
  key?: string;
  code: string;
  description: string;
  quantity: number;
  unit: string;
  /** cents */
  unitCost: number;
  showQuantity: boolean;
  showUnit: boolean;
  includesInstallation: boolean;
}

interface Props {
  bid: { id: string; projectName: string; projectAddress: string; estimateNo: string; status: string; customerName: string; customerAddress: string };
  proposal: {
    id: string; label: string; status: string; markupPercent: number; management: number; delivery: number;
    taxMethod: TaxMethod; taxRate: number; header: { terms?: string; openingLine?: string; preparedBy?: string; drawingsBy?: string; shipTo?: string }; exclusions: string;
  };
  rounds: { id: string; label: string; status: string; total: number }[];
  lines: EditorLine[];
  company: { name: string; addressLines: string[]; phone: string | null; fax: string | null; email: string | null; website: string | null };
  canEdit: boolean;
  canAward: boolean;
  preparedBy: string;
}

let seq = 0;
const newKey = () => `n${++seq}`;
const nextCode = (lines: EditorLine[]) => String(lines.length + 1);

export function ProposalEditor(props: Props) {
  const router = useRouter();
  const locked = props.proposal.status !== "draft" || !props.canEdit;
  const [lines, setLines] = useState<EditorLine[]>(() => props.lines.map((l) => ({ ...l, key: l.id ?? newKey() })));
  const [removed, setRemoved] = useState<string[]>([]);
  const [markup, setMarkup] = useState(props.proposal.markupPercent);
  const [management, setManagement] = useState(props.proposal.management);
  const [delivery, setDelivery] = useState(props.proposal.delivery);
  const [taxMethod, setTaxMethod] = useState<TaxMethod>(props.proposal.taxMethod);
  const [taxRate, setTaxRate] = useState(props.proposal.taxRate);
  const [header, setHeader] = useState({ preparedBy: props.preparedBy, ...props.proposal.header });
  const [exclusions, setExclusions] = useState(props.proposal.exclusions);
  const [focused, setFocused] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [dialog, ask] = useAsk();

  const priced = useMemo(
    () =>
      priceProposal({
        markupPercent: markup, management, delivery, tax: { method: taxMethod, ratePercent: taxRate },
        lines: lines.map((l) => ({ ...l, id: l.key ?? "" })),
      }),
    [lines, markup, management, delivery, taxMethod, taxRate],
  );

  const touch = () => { setDirty(true); setMsg(null); };
  const update = (key: string, patch: Partial<EditorLine>) => { setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l))); touch(); };
  const add = () => { const key = newKey(); setLines((ls) => [...ls, { key, code: nextCode(ls), description: "", quantity: 1, unit: "", unitCost: 0, showQuantity: false, showUnit: false, includesInstallation: true }]); setFocused(key); touch(); };
  const remove = (l: EditorLine) => { if (l.id) setRemoved((r) => [...r, l.id!]); setLines((ls) => ls.filter((x) => x.key !== l.key)); touch(); };

  const save = () =>
    new Promise<boolean>((resolve) =>
      start(async () => {
        const res = await saveProposal({
          proposalId: props.proposal.id, markupPercent: markup, management, delivery, taxMethod, taxRate, header, exclusions, removedIds: removed,
          lines: lines.map(({ key: _k, ...l }) => ({ ...l, unit: l.unit.trim() || "EA", code: l.code.trim() || "1", description: l.description.trim() || "Item" })),
        });
        if (!res.ok) { setMsg({ tone: "bad", text: res.error }); resolve(false); return; }
        setLines((ls) => ls.map((l, i) => ({ ...l, id: res.data.ids[i] ?? l.id })));
        setRemoved([]); setDirty(false); setMsg({ tone: "good", text: "Saved" });
        resolve(true);
      }),
    );

  const send = async () => {
    if (lines.length === 0) { setMsg({ tone: "bad", text: "Add at least one line before sending." }); return; }
    if (dirty && !(await save())) return;
    start(async () => {
      const res = await sendProposal({ proposalId: props.proposal.id });
      if (!res.ok) { setMsg({ tone: "bad", text: res.error }); return; }
      setMsg({ tone: "good", text: `${props.proposal.label} sent · ${formatUSD(res.data.total)}` });
      router.refresh();
    });
  };

  const round = () => start(async () => { const res = await newRound({ bidId: props.bid.id }); if (!res.ok) setMsg({ tone: "bad", text: res.error }); else router.refresh(); });
  const award = async () => {
    const jobNo = await ask({ title: "Mark awarded", message: "This creates the job and its chat room. Use the job number your office assigns.", input: { label: "Job number", placeholder: "2417" }, confirmLabel: "Create job" });
    if (typeof jobNo !== "string") return;
    start(async () => { const res = await awardBid({ bidId: props.bid.id, jobNo }); if (!res.ok) setMsg({ tone: "bad", text: res.error }); else router.push(`/jobs/${res.data.jobId}`); });
  };

  const rows: QbRow[] = priced.lines.map((l) => ({
    heading: `${l.code}) ${l.description.split("\n")[0] ?? ""}`,
    notes: l.description.split("\n").slice(1).join("\n") || undefined,
    installation: l.includesInstallation,
    qty: l.showQuantity ? `${l.quantity}${l.showUnit ? ` ${l.unit}` : ""}` : "",
    rate: l.showQuantity ? l.unitPrice : null,
    amount: l.amount,
    highlight: l.id === focused,
  }));
  const totals = [
    ...(priced.management ? [{ label: "Project Management", value: priced.management }] : []),
    ...(priced.delivery ? [{ label: "Delivery", value: priced.delivery }] : []),
    ...(priced.tax ? [{ label: taxMethod === "virginia" ? "Sales Tax (VA)" : "Sales Tax", value: priced.tax }] : []),
    { label: "Total", value: priced.total, strong: true },
  ];

  return (
    <div className="full-bleed grid min-h-screen grid-cols-1 xl:grid-cols-[minmax(560px,820px)_minmax(560px,1fr)]">
      <section className="flex flex-col gap-5 overflow-y-auto border-r border-line bg-paper px-8 py-7">
        {dialog}
        <header className="flex flex-col gap-2">
          <span className="caps-sm text-muted">{props.bid.estimateNo} · {props.bid.customerName}</span>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">{props.bid.projectName}</h1>
            <div className="flex items-center gap-2">
              <Status tone={props.proposal.status === "sent" ? "info" : props.proposal.status === "accepted" ? "good" : "muted"}>{props.proposal.label} · {props.proposal.status}</Status>
            </div>
          </div>
          <nav aria-label="Rounds" className="flex flex-wrap gap-1.5">
            {props.rounds.map((r) => (
              <span key={r.id} className={`rounded-ui border px-2 py-1 text-xs ${r.id === props.proposal.id ? "border-ink bg-ink text-white" : "border-line text-muted"}`}>
                {r.label} {r.total ? `· ${formatUSD(r.total)}` : ""}
              </span>
            ))}
          </nav>
        </header>

        {locked && props.proposal.status !== "draft" ? (
          <p className="rounded-ui border border-line bg-white px-4 py-3 text-sm">
            This round was sent and is locked so the customer copy never changes. Start a new round to make changes.
          </p>
        ) : null}

        <fieldset disabled={locked} className="flex flex-col gap-3">
          <legend className="caps-sm mb-2 text-muted">Lines</legend>
          {lines.map((l) => (
            <div key={l.key} onFocus={() => setFocused(l.key ?? null)} className={`flex flex-col gap-2.5 rounded-ui border bg-white p-3 ${focused === l.key ? "border-accent" : "border-line"}`}>
              <div className="grid grid-cols-[56px_1fr] gap-3">
                <label className="flex flex-col gap-1 text-[11px] font-medium text-muted">Item
                  <input aria-label="Item number" value={l.code} onChange={(e) => update(l.key!, { code: e.target.value })} className={`${inputCls} text-center font-mono`} />
                </label>
                <label className="flex flex-col gap-1 text-[11px] font-medium text-muted">Description <span className="font-normal">(first line is the heading, details below)</span>
                  <textarea rows={2} value={l.description} onChange={(e) => update(l.key!, { description: e.target.value })} className={`${inputCls} py-2 text-sm`} placeholder="Reception desk&#10;Plastic laminate, solid surface top" />
                </label>
              </div>
              <div className="grid grid-cols-[96px_84px_minmax(120px,1fr)_auto] items-end gap-3">
                <label className="flex flex-col gap-1 text-[11px] font-medium text-muted">Qty
                  <NumberInput aria-label="Quantity" value={l.quantity} decimals={3} onChange={(v) => update(l.key!, { quantity: v })} />
                </label>
                <label className="flex flex-col gap-1 text-[11px] font-medium text-muted">Unit
                  <input aria-label="Unit" list="units" value={l.unit} onFocus={(e) => e.currentTarget.select()} maxLength={8} placeholder="EA" onChange={(e) => update(l.key!, { unit: e.target.value.toUpperCase() })} className={`${inputCls} uppercase`} />
                </label>
                <label className="flex flex-col gap-1 text-[11px] font-medium text-muted">Unit cost ($)
                  <NumberInput aria-label="Unit cost in dollars" money value={l.unitCost} onChange={(v) => update(l.key!, { unitCost: v })} />
                </label>
                <span className="flex flex-col items-end gap-1"><span className="text-[11px] font-medium text-muted">Price (with markup)</span><span className="min-h-[40px] content-center font-mono text-sm">{formatUSD(priced.lines.find((p) => p.id === l.key)?.amount ?? 0)}</span></span>
              </div>
                <div className="flex flex-wrap items-center gap-4 text-xs text-muted">
                  <Toggle label="Show qty" on={l.showQuantity} set={(v) => update(l.key!, { showQuantity: v })} />
                  <Toggle label="Show unit" on={l.showUnit} set={(v) => update(l.key!, { showUnit: v })} />
                  <Toggle label="(1) Installation" on={l.includesInstallation} set={(v) => update(l.key!, { includesInstallation: v })} />
                  <button type="button" onClick={() => remove(l)} className="ml-auto text-xs text-muted underline-offset-2 hover:text-bad hover:underline">Remove line</button>
                </div>
            </div>
          ))}
          <datalist id="units">{["EA", "LS", "LF", "SF", "SET", "HR"].map((u) => <option key={u} value={u} />)}</datalist>
          <div><Button type="button" onClick={add}>Add line</Button></div>
        </fieldset>

        <fieldset disabled={locked} className="grid grid-cols-2 gap-x-5 gap-y-4 rounded-ui border border-line bg-white p-6">
          <legend className="caps-sm px-1 text-muted">Pricing</legend>
          <label className="flex flex-col gap-2 text-[12px] font-medium text-ink-2">Markup %<NumberInput value={markup} decimals={2} onChange={(v) => { setMarkup(v); touch(); }} /></label>
          <label className="flex flex-col gap-2 text-[12px] font-medium text-ink-2">Project management ($)<NumberInput money value={management} onChange={(v) => { setManagement(v); touch(); }} /></label>
          <label className="flex flex-col gap-2 text-[12px] font-medium text-ink-2">Delivery ($)<NumberInput money value={delivery} onChange={(v) => { setDelivery(v); touch(); }} /></label>
          <label className="flex flex-col gap-2 text-[12px] font-medium text-ink-2">Tax
            <div className="flex gap-2">
              <select value={taxMethod} onChange={(e) => { setTaxMethod(e.target.value as TaxMethod); touch(); }} className={`${inputCls} flex-1`}>
                <option value="standard">Standard</option>
                <option value="virginia">Virginia (subtotal ÷ 3)</option>
                <option value="none">No tax</option>
              </select>
              <input aria-label="Tax rate %" type="number" min={0} max={20} step="0.001" value={taxRate} onChange={(e) => { setTaxRate(Number(e.target.value)); touch(); }} className={`${inputCls} w-20 font-mono`} />
            </div>
          </label>
          <div className="col-span-2 grid grid-cols-4 gap-2 border-t border-line-2 pt-3 text-xs">
            <Stat label="Cost" value={formatUSD(priced.cost)} />
            <Stat label="Markup" value={formatUSD(priced.markup)} />
            <Stat label="Margin" value={priced.subtotal ? `${((priced.markup / priced.subtotal) * 100).toFixed(1)}%` : "—"} />
            <Stat label="Total" value={formatUSD(priced.total)} strong />
          </div>
        </fieldset>

        <fieldset disabled={locked} className="grid grid-cols-2 gap-x-5 gap-y-4 rounded-ui border border-line bg-white p-6">
          <legend className="caps-sm px-1 text-muted">Document</legend>
          <Text label="Terms" value={header.terms ?? ""} set={(v) => { setHeader((h) => ({ ...h, terms: v })); touch(); }} />
          <Text label="Prepared by" value={header.preparedBy ?? ""} set={(v) => { setHeader((h) => ({ ...h, preparedBy: v })); touch(); }} />
          <Text label="Opening line" value={header.openingLine ?? ""} set={(v) => { setHeader((h) => ({ ...h, openingLine: v })); touch(); }} wide />
          <Text label="Based on drawings by" value={header.drawingsBy ?? ""} set={(v) => { setHeader((h) => ({ ...h, drawingsBy: v })); touch(); }} wide />
          <label className="col-span-2 flex flex-col gap-2 text-[12px] font-medium text-ink-2">Exclusions
            <textarea rows={3} value={exclusions} onChange={(e) => { setExclusions(e.target.value); touch(); }} className={`${inputCls} py-2`} />
          </label>
        </fieldset>

        <div className="sticky bottom-0 -mx-8 flex flex-wrap items-center gap-2 border-t border-line bg-paper/95 px-8 py-3 backdrop-blur">
          {!locked ? <Button onClick={() => void save()} disabled={pending || !dirty}>{pending ? "Working…" : dirty ? "Save draft" : "Saved"}</Button> : null}
          {!locked ? <Button variant="primary" onClick={() => void send()} disabled={pending}>Send {props.proposal.label}</Button> : null}
          {props.canEdit && props.proposal.status !== "draft" ? <Button onClick={round} disabled={pending}>{props.bid.status === "awarded" ? "Start revision" : "Start next proposal"}</Button> : null}
          {props.canAward && props.bid.status === "open" && props.rounds.some((r) => r.status === "sent") ? <Button variant="accent" onClick={() => void award()} disabled={pending}>Mark awarded</Button> : null}
          <Button variant="ghost" onClick={() => window.print()}>Print / PDF</Button>
          {msg ? <span role="status" className={`text-sm ${msg.tone === "bad" ? "text-bad" : "text-good"}`}>{msg.text}</span> : null}
        </div>
      </section>

      <section aria-label="Estimate preview" className="print-area flex justify-center overflow-y-auto bg-[#D9DDE2] px-6 py-8 xl:sticky xl:top-0 xl:h-screen">
        <FitPage maxScale={1.35}>
          <QbDocument
            title="Estimate"
            numberLabel="Estimate #"
            number={props.bid.estimateNo}
            date={formatPrintDate(new Date().toISOString())}
            company={props.company}
            nameAddress={[props.bid.customerName, props.bid.customerAddress].filter(Boolean).join("\n")}
            shipTo={header.shipTo || [props.bid.projectName, props.bid.projectAddress].filter(Boolean).join("\n")}
            infoRow={[{ label: "Terms", value: header.terms ?? "" }, { label: "Project", value: props.bid.projectName }]}
            preamble={[header.openingLine, header.drawingsBy ? `Based on drawings by ${header.drawingsBy}.` : undefined].filter((x): x is string => Boolean(x))}
            rows={rows}
            totals={totals}
            footerNote={exclusions ? `Exclusions: ${exclusions}` : header.preparedBy ? `Prepared by ${header.preparedBy}` : undefined}
          />
        </FitPage>
      </section>
    </div>
  );
}

function Toggle({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="accent-[var(--accent)]" />
      {label}
    </label>
  );
}
function Text({ label, value, set, wide }: { label: string; value: string; set: (v: string) => void; wide?: boolean }) {
  return (
    <label className={`flex flex-col gap-2 text-[12px] font-medium text-ink-2 ${wide ? "col-span-2" : ""}`}>{label}
      <input value={value} onChange={(e) => set(e.target.value)} className={inputCls} />
    </label>
  );
}
function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="caps-sm text-muted">{label}</span>
      <span className={`font-mono ${strong ? "text-base font-semibold" : "text-sm"}`}>{value}</span>
    </div>
  );
}
