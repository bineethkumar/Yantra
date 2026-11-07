import Link from "next/link";
import { notFound } from "next/navigation";
import { can, formatUSD } from "@yantra/core";
import { requirePermission } from "@/lib/auth";
import { jobBillingState } from "@/lib/billing";
import { getCompany } from "@/lib/company";
import { supabaseServer } from "@/lib/supabase/server";
import { invoiceKind } from "@/lib/labels";
import { Card, Kpis, PageHeader, Status, Td, Th, ButtonLink } from "@/components/ui";
import { ApproveCoButton, ChangeOrderForm, NewPayAppForm, SovEditor } from "./job-forms";
import { ShareToChat } from "@/components/share-to-chat";

export const metadata = { title: "Job" };

const CO_TONE = { draft: "muted", proposed: "info", sent: "info", approved: "good", rejected: "bad", void: "muted" } as const;
const MONEY_TONE = { draft: "muted", sent: "info", viewed: "info", certified: "info", partly_paid: "warn", paid: "good", overdue: "bad", void: "muted" } as const;

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requirePermission("jobs", "view");
  const company = await getCompany();
  const db = await supabaseServer();
  const { data: job } = await db.from("jobs").select("*, companies_directory(name)").eq("id", id).maybeSingle();
  if (!job) notFound();

  const seeCo = can(user.role, "change_orders", "view") && company.enabledModules.has("change_orders");
  const seeBilling = can(user.role, "billing", "view") && company.enabledModules.has("billing");
  const seeInvoices = can(user.role, "invoices", "view") && company.enabledModules.has("invoices");
  const [cos, sov, payApps, invoices, room, state] = await Promise.all([
    seeCo ? db.from("change_orders").select("id, number, title, amount, status, gc_reference, created_at").eq("job_id", id).order("created_at") : Promise.resolve({ data: [] }),
    seeBilling ? db.from("sov_lines").select("id, item_no, description, scheduled_value, change_order_id").eq("job_id", id).eq("status", "active").order("position") : Promise.resolve({ data: [] }),
    seeBilling ? db.from("pay_apps").select("id, number, period_to, status, summary").eq("job_id", id).order("number") : Promise.resolve({ data: [] }),
    seeInvoices ? db.from("invoices").select("id, invoice_no, kind, issue_date, due_date, total, paid, status").eq("job_id", id).order("created_at") : Promise.resolve({ data: [] }),
    db.from("conversations").select("id").eq("job_id", id).maybeSingle(),
    seeInvoices || seeBilling ? jobBillingState(db, id) : Promise.resolve(null),
  ]);

  return (
    <>
      <PageHeader
        eyebrow={`Job ${job.job_no} · ${(job.companies_directory as { name?: string } | null)?.name ?? ""}`}
        title={job.name}
        actions={
          <div className="flex gap-2">
            {room.data ? <ButtonLink href={`/chat/${room.data.id}`}>Job chat</ButtonLink> : null}
            {seeInvoices && can(user.role, "invoices", "edit") ? <ButtonLink href={`/invoices/new?job=${job.id}`} variant="primary">New invoice</ButtonLink> : null}
          </div>
        }
      />
      {state ? (
        <Kpis items={[
          { label: "Original contract", value: formatUSD(state.original) },
          { label: "Approved changes", value: formatUSD(state.approvedChanges, { sign: true }) },
          { label: "Contract to date", value: formatUSD(state.contractToDate) },
          { label: "Billed (gross)", value: formatUSD(state.invoicedGross), note: state.contractToDate ? `${((state.invoicedGross / state.contractToDate) * 100).toFixed(1)}%` : undefined },
          { label: "Retainage held", value: formatUSD(state.retainageHeld), tone: state.retainageHeld > 0 ? "warn" : undefined },
        ]} />
      ) : null}

      {seeCo ? (
        <Card title="Change orders" aside={<span className="font-mono text-xs text-muted">{(cos.data ?? []).length}</span>}>
          {(cos.data ?? []).length ? (
            <table className="w-full text-sm">
              <thead><tr><Th>#</Th><Th>Title</Th><Th>GC ref</Th><Th right>Amount</Th><Th>Status</Th><Th /></tr></thead>
              <tbody>
                {(cos.data ?? []).map((c) => (
                  <tr key={c.id} className="border-t border-line-2">
                    <Td mono>{c.number}</Td><Td>{c.title}</Td><Td className="text-muted">{c.gc_reference ?? ""}</Td>
                    <Td right mono>{formatUSD(Number(c.amount), { sign: true })}</Td>
                    <Td><Status tone={CO_TONE[c.status as keyof typeof CO_TONE] ?? "muted"}>{c.status}</Status></Td>
                    <Td right><span className="flex items-center justify-end gap-2">{can(user.role, "chat", "edit") ? <ShareToChat recordType="change_order" recordId={c.id} label="Share" /> : null}{can(user.role, "change_orders", "approve") && ["proposed", "sent"].includes(c.status) ? <ApproveCoButton id={c.id} /> : null}</span></Td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="text-sm text-muted">No change orders yet.</p>}
          {can(user.role, "change_orders", "edit") ? <ChangeOrderForm jobId={job.id} /> : null}
        </Card>
      ) : null}

      {seeBilling ? (
        <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
          <Card title="Schedule of values">
            <SovEditor
              key={(sov.data ?? []).map((s) => `${s.id}:${s.scheduled_value}`).join("|")}
              jobId={job.id}
              contractToDate={state?.contractToDate ?? 0}
              editable={can(user.role, "billing", "edit")}
              lines={(sov.data ?? []).map((s) => ({ id: s.id, itemNo: s.item_no, description: s.description, scheduledValue: Number(s.scheduled_value), fromCo: Boolean(s.change_order_id) }))}
            />
          </Card>
          <Card title="AIA pay applications">
            {(payApps.data ?? []).length ? (
              <table className="w-full text-sm">
                <thead><tr><Th>#</Th><Th>Period to</Th><Th right>Payment due</Th><Th>Status</Th></tr></thead>
                <tbody>
                  {(payApps.data ?? []).map((p) => (
                    <tr key={p.id} className="border-t border-line-2">
                      <Td mono><Link href={`/billing/${p.id}`} className="underline-offset-2 hover:underline">#{p.number}</Link></Td>
                      <Td>{p.period_to}</Td>
                      <Td right mono>{p.summary ? formatUSD(Number((p.summary as { currentPaymentDue: number }).currentPaymentDue)) : "—"}</Td>
                      <Td><Status tone={MONEY_TONE[p.status as keyof typeof MONEY_TONE] ?? "muted"}>{p.status}</Status></Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="text-sm text-muted">No pay applications yet.</p>}
            {can(user.role, "billing", "edit") ? <NewPayAppForm jobId={job.id} /> : null}
          </Card>
        </div>
      ) : null}

      {seeInvoices ? (
        <Card title="Invoices">
          {(invoices.data ?? []).length ? (
            <table className="w-full text-sm">
              <thead><tr><Th>Invoice</Th><Th>Kind</Th><Th>Issued</Th><Th>Due</Th><Th right>Total</Th><Th right>Open</Th><Th>Status</Th></tr></thead>
              <tbody>
                {(invoices.data ?? []).map((i) => (
                  <tr key={i.id} className="border-t border-line-2">
                    <Td mono><Link href={`/invoices/${i.id}`} className="underline-offset-2 hover:underline">{i.invoice_no}</Link></Td>
                    <Td className="text-muted">{invoiceKind(String(i.kind))}</Td>
                    <Td>{i.issue_date}</Td><Td>{i.due_date ?? ""}</Td>
                    <Td right mono>{formatUSD(Number(i.total))}</Td>
                    <Td right mono>{formatUSD(Number(i.total) - Number(i.paid))}</Td>
                    <Td><Status tone={MONEY_TONE[i.status as keyof typeof MONEY_TONE] ?? "muted"}>{String(i.status).replace("_", " ")}</Status></Td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="text-sm text-muted">No invoices yet.</p>}
        </Card>
      ) : null}
    </>
  );
}
