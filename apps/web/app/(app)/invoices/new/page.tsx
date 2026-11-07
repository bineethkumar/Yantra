import { requirePermission } from "@/lib/auth";
import { jobBillingState } from "@/lib/billing";
import { companyAddressLines, getCompany } from "@/lib/company";
import { invoiceSovBillables } from "@/lib/invoices";
import { one } from "@/lib/rel";
import { supabaseServer } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { InvoiceBuilder } from "./invoice-builder";

export const metadata = { title: "New invoice" };

export default async function NewInvoicePage({ searchParams }: { searchParams: Promise<{ job?: string }> }) {
  await requirePermission("invoices", "edit");
  const { job: jobId } = await searchParams;
  const db = await supabaseServer();
  const company = await getCompany();
  const { data: jobs } = await db.from("jobs").select("id, job_no, name").eq("status", "active").order("job_no", { ascending: false }).limit(300);
  const selected = jobId && /^[0-9a-f-]{36}$/i.test(jobId) ? jobId : null;
  let ctx = null;
  if (selected) {
    const { data: job } = await db.from("jobs").select("id, job_no, name, site_address, retainage_percent, companies_directory(name, address)").eq("id", selected).maybeSingle();
    if (job) {
      const [state, sov, { count: payApps }] = await Promise.all([jobBillingState(db, job.id), invoiceSovBillables(db, job.id), db.from("pay_apps").select("id", { count: "exact", head: true }).eq("job_id", job.id).neq("status", "void")]);
      const cust = one(job.companies_directory as unknown as { name: string; address: string | null } | null);
      ctx = {
        job: { id: job.id, jobNo: job.job_no, name: job.name, siteAddress: job.site_address ?? "", customer: [cust?.name, cust?.address].filter(Boolean).join("\n") },
        state, sov, usesPayApps: (payApps ?? 0) > 0, retainagePercent: Number(job.retainage_percent ?? company.retainagePercent),
      };
    }
  }
  return (
    <>
      <PageHeader eyebrow="Money · Invoices" title="New invoice" />
      <InvoiceBuilder
        jobs={(jobs ?? []).map((j) => ({ id: j.id, label: `${j.job_no} · ${j.name}` }))}
        ctx={ctx}
        defaultTerms={company.defaultTerms}
        company={{ name: company.name, addressLines: companyAddressLines(company), phone: company.phone, fax: company.fax, email: company.email, website: company.website }}
      />
    </>
  );
}
