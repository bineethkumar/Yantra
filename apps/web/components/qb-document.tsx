import { formatAmount, formatUSD, type Cents } from "@yantra/core";

/**
 * The printed document customers already know: the QuickBooks-style estimate,
 * invoice and change order layout (letterhead, boxed title with Date and #,
 * Name/Address and Ship To, column table with rules, Total, contact bar).
 * Used both for the live preview and for printing / PDF.
 */
export interface QbRow {
  heading: string;
  notes?: string;
  installation?: boolean;
  qty?: string;
  rate?: Cents | null;
  amount: Cents | null;
  highlight?: boolean;
}

export interface QbDocumentProps {
  title: "Estimate" | "Invoice" | "Change Order";
  numberLabel: string;
  number: string;
  date: string;
  company: { name: string; addressLines: string[]; phone?: string | null; fax?: string | null; email?: string | null; website?: string | null; logoUrl?: string | null };
  nameAddress: string;
  shipTo: string;
  /** Estimate: Terms + Project. Invoice: P.O. No. + Terms + Due Date + Project. */
  infoRow: { label: string; value: string }[];
  preamble?: string[];
  rows: QbRow[];
  totals: { label: string; value: Cents; strong?: boolean }[];
  footerNote?: string;
}

const serif = { fontFamily: '"Times New Roman", Times, serif' };
const sans = { fontFamily: "Arial, Helvetica, sans-serif" };
const COLS = "47% 18% 17.5% 17.5%";

export function QbDocument(p: QbDocumentProps) {
  return (
    <div className="flex min-h-[1000px] w-full max-w-[816px] flex-col bg-white px-7 pb-4 pt-9 text-[12px] leading-[1.25] text-black" style={serif}>
      <div className="flex h-[96px] items-start justify-between">
        <div className="flex items-start gap-3">
          {p.company.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.company.logoUrl} alt="" className="h-[72px] w-auto object-contain" />
          ) : null}
          <div className="flex flex-col text-[13px] leading-[1.2]">
            <span className="text-[16px]">{p.company.name}</span>
            {p.company.addressLines.map((l) => <span key={l}>{l}</span>)}
            {p.company.phone ? <span>{p.company.phone}</span> : null}
            {p.company.fax ? <span>Fax {p.company.fax}</span> : null}
          </div>
        </div>
        <div className="w-[196px] border-2 border-black" style={sans}>
          <div className={`border-b border-black py-1.5 text-center font-bold leading-none ${p.title.length > 9 ? "text-[21px]" : "text-[25px]"}`}>{p.title}</div>
          <div className="grid grid-cols-2 text-[10.5px]">
            <span className="border-b border-r border-black py-1 text-center">Date</span>
            <span className="border-b border-black py-1 text-center">{p.numberLabel}</span>
            <span className="border-r border-black py-1.5 text-center text-[12.5px]" style={serif}>{p.date}</span>
            <span className="py-1.5 text-center text-[12.5px]" style={serif}>{p.number}</span>
          </div>
        </div>
      </div>

      <div className="mx-7 mt-7 grid grid-cols-2 border border-black">
        <div className="flex min-h-[90px] flex-col border-r border-black">
          <span className="border-b border-black bg-band px-1.5 py-0.5 text-[10.5px]" style={sans}>{p.title === "Invoice" ? "Bill To" : "Name / Address"}</span>
          <span className="whitespace-pre-line px-1.5 py-1">{p.nameAddress}</span>
        </div>
        <div className="flex min-h-[90px] flex-col">
          <span className="border-b border-black bg-band px-1.5 py-0.5 text-[10.5px]" style={sans}>Ship To</span>
          <span className="whitespace-pre-line px-1.5 py-1">{p.shipTo}</span>
        </div>
      </div>

      <div className="mt-4 grid border border-black" style={{ gridTemplateColumns: `repeat(${p.infoRow.length}, minmax(0, 1fr))` }}>
        {p.infoRow.map((c, i) => (
          <div key={c.label} className={`flex flex-col text-center ${i < p.infoRow.length - 1 ? "border-r border-black" : ""}`}>
            <span className="border-b border-black bg-band py-0.5 text-[10.5px]" style={sans}>{c.label}</span>
            <span className="py-1">{c.value}</span>
          </div>
        ))}
      </div>

      <div className="mt-5 grid h-[26px] border border-black bg-band text-[10.5px]" style={{ ...sans, gridTemplateColumns: COLS }}>
        {["Description", "Qty", "Rate", p.title === "Invoice" ? "Amount" : "Total"].map((h, i) => (
          <span key={h} className={`flex items-center justify-center ${i < 3 ? "border-r border-black" : ""}`}>{h}</span>
        ))}
      </div>
      <div className="flex flex-1 flex-col border-x border-black">
        {p.preamble?.length ? (
          <div className="grid" style={{ gridTemplateColumns: COLS }}>
            <div className="flex flex-col gap-2 border-r border-black px-1.5 pb-3 pt-2">
              {p.preamble.map((l) => <span key={l}>{l}</span>)}
            </div>
            <span className="border-r border-black" /><span className="border-r border-black" /><span />
          </div>
        ) : null}
        {p.rows.map((r, i) => (
          <div key={i} className="grid" style={{ gridTemplateColumns: COLS, background: i % 2 ? "#E6E6E6" : "#fff", outline: r.highlight ? "2px solid var(--color-accent)" : undefined, outlineOffset: -2 }}>
            <div className="flex flex-col gap-1 border-r border-black px-1.5 pb-3 pt-2">
              <span>{r.heading}</span>
              {r.notes ? <span className="whitespace-pre-line">{r.notes}</span> : null}
              {r.installation ? <span className="mt-1.5">(1) Installation</span> : null}
            </div>
            <span className="border-r border-black px-1.5 pt-2 text-right">{r.qty ?? ""}</span>
            <span className="border-r border-black px-1.5 pt-2 text-right">{r.rate != null ? formatAmount(r.rate) : ""}</span>
            <span className="px-1.5 pt-2 text-right tabular-nums">{r.amount != null ? formatAmount(r.amount) : ""}</span>
          </div>
        ))}
        <div className="grid flex-1" style={{ gridTemplateColumns: COLS }}>
          <span className="border-r border-black" /><span className="border-r border-black" /><span className="border-r border-black" /><span />
        </div>
      </div>
      <div className="grid border border-black" style={{ gridTemplateColumns: "56% 26.5% 17.5%" }}>
        <span className="border-r border-black px-2 py-1.5 text-[11px]" style={{ gridRow: `span ${p.totals.length}` }}>{p.footerNote ?? ""}</span>
        {p.totals.map((t, i) => (
          <div key={t.label} className="contents">
            <span className={`flex items-center justify-center border-r border-black ${i < p.totals.length - 1 ? "border-b" : ""} ${t.strong ? "bg-band text-[20px] font-bold" : "text-[12px]"} py-1.5`} style={sans}>{t.label}</span>
            <span className={`flex items-center justify-end px-1.5 ${i < p.totals.length - 1 ? "border-b border-black" : ""} ${t.strong ? "text-[13px] font-semibold" : ""}`}>{formatUSD(t.value)}</span>
          </div>
        ))}
      </div>
      <div className="mt-1.5 grid border border-black text-center text-[10.5px]" style={{ gridTemplateColumns: "17.5% 16% 29% 37.5%" }}>
        {[["Phone #", p.company.phone], ["Fax #", p.company.fax], ["E-mail", p.company.email], ["Web Site", p.company.website]].map(([l, v], i) => (
          <div key={l} className={i < 3 ? "border-r border-black" : ""}>
            <span className="block border-b border-black py-0.5" style={sans}>{l}</span>
            <span className="block py-0.5">{v ?? ""}</span>
          </div>
        ))}
      </div>
      <span className="mt-1 text-center text-[11px]" style={sans}>Page 1</span>
    </div>
  );
}

export function formatPrintDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return y && m && d ? `${m}/${d}/${y}` : iso;
}
