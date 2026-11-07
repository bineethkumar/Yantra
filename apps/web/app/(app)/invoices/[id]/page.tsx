import Link from "next/link";
import { notFound } from "next/navigation";
import { can, formatUSD } from "@yantra/core";
import { requirePermission } from "@/lib/auth";
import { companyAddressLines, getCompany } from "@/lib/company";
import { env } from "@/lib/env";
import { one } from "@/lib/rel";
import { supabaseServer } from "@/lib/supabase/server";
import { invoiceKind } from "@/lib/labels";
import { FitPage } from "@/components/fit-page";
import { QbDocument, formatPrintDate } from "@/components/qb-document";
import { Status } from "@/components/ui";
import { InvoiceActions } from "./invoice-actions";
import { ShareToChat } from "@/components/share-to-chat";

export const metadata = { title: "Invoice" };

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requirePermission("invoices", "view");
  const db = await supabaseServer();
  const company = await getCompany();
  const { data: inv } = await db.from("invoices").select("*, jobs(id, job_no, name, site_address), companies_directory(name, address)").eq("id", id).maybeSingle();
  if (!inv) notFound();
  const [{ data: lines }, { data: allocs }] = await Promise.all([
    db.from("invoice_lines").select("*").eq("invoice_id", id).order("position"),
    can(user.role, "payments", "view") ? db.from("payment_allocations").select("amount, payments(received_on, method, reference, status)").eq("invoice_id", id) : Promise.resolve({ data: [] }),
  ]);
  const job = one(inv.jobs as unknown as { id: string; job_no: string; name: string; site_address: string | null } | null);
  const cust = one(inv.companies_directory as unknown as { name: string; address: string | null } | null);
  const open = Number(inv.total) - Number(inv.paid);

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
      <div className="flex justify-center rounded-ui bg-[#D9DDE2] p-6 print:bg-white print:p-0">
        <div className="print-area w-full"><FitPage>
          <QbDocument
            title="Invoice" numberLabel="Invoice #" number={inv.invoice_no} date={formatPrintDate(inv.issue_date)}
            company={{ name: company.name, addressLines: companyAddressLines(company), phone: company.phone, fax: company.fax, email: company.email, website: company.website }}
            nameAddress={[cust?.name, cust?.address].filter(Boolean).join("\n")}
            shipTo={[job?.name, job?.site_address].filter(Boolean).join("\n")}
            infoRow={[{ label: "P.O. No.", value: inv.po_number ?? "" }, { label: "Terms", value: inv.terms }, { label: "Due Date", value: inv.due_date ? formatPrintDate(inv.due_date) : "" }, { label: "Project", value: job?.job_no ?? "" }]}
            rows={(lines ?? []).map((l) => ({ heading: String(l.description).split("\n")[0] ?? "", notes: String(l.description).split("\n").slice(1).join("\n") || undefined, qty: l.quantity_label, rate: l.rate == null ? null : Number(l.rate), amount: Number(l.amount) }))}
            totals={[
              ...(Number(inv.retainage_withheld) ? [{ label: "Gross", value: Number(inv.gross) }] : []),
              { label: "Total", value: Number(inv.total), strong: true },
              ...(Number(inv.paid) ? [{ label: "Payments", value: -Number(inv.paid) }, { label: "Balance Due", value: open }] : []),
            ]}
            footerNote={inv.status === "void" ? `VOID — ${inv.void_reason ?? ""}` : inv.notes ?? undefined}
          />
        </FitPage></div>
      </div>

      <aside className="flex flex-col gap-4 print:hidden">
        <section className="rounded-ui border border-line bg-white p-6">
          <span className="caps-sm text-muted">Invoice {inv.invoice_no}</span>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-[28px] font-light tracking-tight">{formatUSD(open)}</span>
            <Status tone={inv.status === "paid" ? "good" : inv.status === "void" ? "muted" : inv.status === "draft" ? "muted" : "info"}>{String(inv.status).replace("_", " ")}</Status>
          </div>
          <span className="text-xs text-muted">open of {formatUSD(Number(inv.total))}</span>
          {job ? <p className="mt-3 text-sm"><Link href={`/jobs/${job.id}`} className="underline underline-offset-2">Job {job.job_no}</Link> · <span className="text-muted">{invoiceKind(String(inv.kind))}</span></p> : null}
          {inv.pay_app_id ? <p className="mt-1 text-sm"><Link href={`/billing/${inv.pay_app_id}`} className="underline underline-offset-2">From AIA pay application</Link></p> : null}
          {inv.viewed_at ? <p className="mt-1 text-xs text-muted">Viewed by customer {new Date(inv.viewed_at).toLocaleString("en-US")}</p> : null}
          {can(user.role, "chat", "edit") ? <div className="mt-3"><ShareToChat recordType="invoice" recordId={inv.id} /></div> : null}
        </section>

        <InvoiceActions
          invoice={{ id: inv.id, status: inv.status, open, paid: Number(inv.paid) }}
          payLink={inv.status !== "draft" && inv.status !== "void" && inv.pay_token ? `${env.siteUrl()}/pay/${inv.pay_token}` : null}
          canSend={can(user.role, "invoices", "approve")}
          canPay={can(user.role, "payments", "approve")}
        />

        {(allocs ?? []).length ? (
          <section className="rounded-ui border border-line bg-white p-6">
            <h2 className="caps-sm mb-2 text-muted">Payments</h2>
            {(allocs ?? []).map((a, i) => {
              const p = one(a.payments as unknown as { received_on: string; method: string; reference: string | null; status: string } | null);
              return (
                <div key={i} className="flex justify-between border-t border-line-2 py-1.5 text-sm first:border-0">
                  <span>{p?.received_on} · <span className="uppercase">{p?.method}</span> {p?.reference ?? ""}</span>
                  <span className="font-mono">{formatUSD(Number(a.amount))}</span>
                </div>
              );
            })}
          </section>
        ) : null}
      </aside>
    </div>
  );
}
