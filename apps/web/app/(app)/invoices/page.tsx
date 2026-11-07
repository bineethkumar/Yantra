import Link from "next/link";
import { can, formatUSD } from "@yantra/core";
import { requirePermission } from "@/lib/auth";
import { one } from "@/lib/rel";
import { supabaseServer } from "@/lib/supabase/server";
import { invoiceKind } from "@/lib/labels";
import { ButtonLink, Empty, Kpis, PageHeader, Status, Td, Th } from "@/components/ui";

export const metadata = { title: "Invoices" };

const TONE = { draft: "muted", sent: "info", viewed: "info", partly_paid: "warn", paid: "good", overdue: "bad", void: "muted" } as const;
const FILTERS = [["open", "Open"], ["draft", "Drafts"], ["overdue", "Overdue"], ["paid", "Paid"], ["all", "All"]] as const;

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const user = await requirePermission("invoices", "view");
  const { f = "open" } = await searchParams;
  const db = await supabaseServer();
  const today = new Date().toISOString().slice(0, 10);
  const { data: all } = await db.from("invoices").select("id, invoice_no, kind, issue_date, due_date, total, paid, status, jobs(job_no, name), companies_directory(name)").order("created_at", { ascending: false }).limit(500);
  const rows = (all ?? []).map((i) => ({ ...i, effective: ["sent", "viewed", "partly_paid"].includes(i.status) && i.due_date && i.due_date < today ? "overdue" : i.status }));
  const open = rows.filter((i) => ["sent", "viewed", "partly_paid", "overdue"].includes(i.effective));
  const list = rows.filter((i) => (f === "all" ? true : f === "open" ? open.includes(i) : i.effective === f));
  const sum = (xs: typeof rows) => xs.reduce((s, i) => s + Number(i.total) - Number(i.paid), 0);

  return (
    <>
      <PageHeader
        eyebrow="Money"
        title="Invoices"
        actions={
          <div className="flex gap-2">
            {can(user.role, "payments", "view") ? <ButtonLink href="/invoices/payments">Payments</ButtonLink> : null}
            {can(user.role, "invoices", "edit") ? <ButtonLink href="/invoices/new" variant="primary">New invoice</ButtonLink> : null}
          </div>
        }
      />
      <Kpis items={[
        { label: "Open receivables", value: formatUSD(sum(open)), note: `${open.length} invoices` },
        { label: "Overdue", value: formatUSD(sum(rows.filter((i) => i.effective === "overdue"))), tone: "bad" },
        { label: "Drafts", value: String(rows.filter((i) => i.status === "draft").length) },
        { label: "Paid (last 500)", value: formatUSD(rows.filter((i) => i.status === "paid").reduce((s, i) => s + Number(i.total), 0)), tone: "good" },
      ]} />
      <nav aria-label="Filter" className="flex gap-1.5">
        {FILTERS.map(([k, l]) => (
          <Link key={k} href={`/invoices?f=${k}`} className={`rounded-ui border px-3 py-1.5 text-sm ${f === k ? "border-ink bg-ink text-white" : "border-line bg-white"}`}>{l}</Link>
        ))}
      </nav>
      {!list.length ? <Empty title="Nothing here">Invoices you create, and invoices from sent AIA pay applications, show up here.</Empty> : (
        <div className="overflow-x-auto rounded-ui border border-line bg-white">
          <table className="w-full text-sm">
            <thead><tr><Th>Invoice</Th><Th>Job</Th><Th>Bill to</Th><Th>Kind</Th><Th>Due</Th><Th right>Total</Th><Th right>Open</Th><Th>Status</Th></tr></thead>
            <tbody>
              {list.map((i) => {
                const j = one(i.jobs as unknown as { job_no: string; name: string } | null);
                return (
                  <tr key={i.id} className="border-t border-line-2 hover:bg-band">
                    <Td mono><Link href={`/invoices/${i.id}`} className="font-medium underline-offset-2 hover:underline">{i.invoice_no}</Link></Td>
                    <Td><span className="font-mono">{j?.job_no}</span> <span className="text-muted">{j?.name}</span></Td>
                    <Td className="text-muted">{one(i.companies_directory as unknown as { name: string } | null)?.name ?? ""}</Td>
                    <Td className="text-muted">{invoiceKind(String(i.kind))}</Td>
                    <Td>{i.due_date ?? ""}</Td>
                    <Td right mono>{formatUSD(Number(i.total))}</Td>
                    <Td right mono>{formatUSD(Number(i.total) - Number(i.paid))}</Td>
                    <Td><Status tone={TONE[i.effective as keyof typeof TONE] ?? "muted"}>{String(i.effective).replace("_", " ")}</Status></Td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
