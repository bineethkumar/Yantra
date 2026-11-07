import { notFound } from "next/navigation";
import { can } from "@yantra/core";
import { requirePermission } from "@/lib/auth";
import { payAppContext } from "@/lib/billing";
import { supabaseServer } from "@/lib/supabase/server";
import { PayAppEditor } from "./pay-app-editor";

export const metadata = { title: "Pay application" };

export default async function PayAppPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requirePermission("billing", "view");
  const db = await supabaseServer();
  let ctx;
  try { ctx = await payAppContext(db, id); } catch { notFound(); }
  const { data: invoice } = await db.from("invoices").select("id, invoice_no").eq("pay_app_id", id).maybeSingle();
  return (
    <PayAppEditor
      key={ctx.payApp.status}
      payApp={{ id, number: ctx.payApp.number, periodTo: ctx.payApp.period_to, status: ctx.payApp.status, retainagePercent: Number(ctx.payApp.retainage_work_percent) }}
      job={{ id: ctx.job.id, jobNo: ctx.job.job_no, name: ctx.job.name, originalContract: Number(ctx.job.original_contract) }}
      netChangeOrders={ctx.netChangeOrders}
      previousCertificates={ctx.previousCertificates}
      previous={ctx.previous}
      lines={ctx.sovLines}
      period={ctx.period}
      frozen={ctx.payApp.status !== "draft" ? ctx.payApp.summary : null}
      invoice={invoice ? { id: invoice.id, number: invoice.invoice_no } : null}
      canEdit={can(user.role, "billing", "edit")}
      canSend={can(user.role, "billing", "approve")}
    />
  );
}
