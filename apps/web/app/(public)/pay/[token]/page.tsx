import { formatUSD } from "@yantra/core";
import { supabaseServer } from "@/lib/supabase/server";
import { formatPrintDate } from "@/components/qb-document";
import { checkPublicToken } from "../../token";

export const metadata = { title: "Invoice", robots: { index: false, follow: false } };

interface PublicInvoice {
  invoice_no: string; issue_date: string; due_date: string | null; terms: string; total: number; paid: number; balance: number;
  company: { name: string; accent: string | null };
  lines: { description: string; quantity: string; rate: number | null; amount: number }[];
}

export default async function PayPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const check = await checkPublicToken(token);
  if (check !== "ok") return <Notice text={check === "limited" ? "Too many requests. Please try again in a minute." : "This link is not valid."} />;
  const db = await supabaseServer();
  const { data } = await db.rpc("invoice_by_token", { tok: token });
  const inv = data as PublicInvoice | null;
  if (!inv) return <Notice text="This invoice link is no longer valid. Please contact the sender." />;
  const accent = /^#[0-9A-Fa-f]{6}$/.test(inv.company.accent ?? "") ? inv.company.accent! : "#1E5B4A";
  return (
    <article className="flex flex-col gap-6 rounded-ui border border-line bg-white p-8" style={{ borderTop: `3px solid ${accent}` }}>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <span className="caps-sm text-muted">{inv.company.name}</span>
          <h1 className="text-2xl font-semibold">Invoice {inv.invoice_no}</h1>
          <span className="text-sm text-muted">Issued {formatPrintDate(inv.issue_date)} · {inv.terms}{inv.due_date ? ` · Due ${formatPrintDate(inv.due_date)}` : ""}</span>
        </div>
        <div className="flex flex-col items-end">
          <span className="caps-sm text-muted">Balance due</span>
          <span className="text-[34px] font-light tracking-tight">{formatUSD(inv.balance)}</span>
        </div>
      </header>
      <table className="w-full text-sm">
        <thead><tr className="border-b border-line"><th className="caps-sm py-2 text-left text-muted">Description</th><th className="caps-sm py-2 text-right text-muted">Qty</th><th className="caps-sm py-2 text-right text-muted">Amount</th></tr></thead>
        <tbody>
          {inv.lines.map((l, i) => (
            <tr key={i} className="border-b border-line-2 align-top">
              <td className="whitespace-pre-line py-2">{l.description}</td>
              <td className="py-2 text-right">{l.quantity}</td>
              <td className="py-2 text-right font-mono">{formatUSD(l.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr><td colSpan={2} className="pt-3 text-right font-semibold">Total</td><td className="pt-3 text-right font-mono font-semibold">{formatUSD(inv.total)}</td></tr>
          {inv.paid ? <tr><td colSpan={2} className="text-right text-muted">Paid</td><td className="text-right font-mono text-muted">{formatUSD(-inv.paid)}</td></tr> : null}
        </tfoot>
      </table>
      {inv.balance > 0 ? (
        <p className="rounded-ui bg-band px-4 py-3 text-sm">
          To pay by check or ACH, reference invoice {inv.invoice_no}. Online card and bank payment appears here when your vendor turns it on.
        </p>
      ) : <p className="text-sm font-medium text-good">Paid in full. Thank you.</p>}
      <p className="text-xs text-muted">Card and bank details are never entered on or stored by this page.</p>
    </article>
  );
}

function Notice({ text }: { text: string }) {
  return <p className="rounded-ui border border-line bg-white p-8 text-center">{text}</p>;
}
