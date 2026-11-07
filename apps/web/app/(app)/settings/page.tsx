import { hasFlag } from "@yantra/core";
import { requirePermission } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { SettingsNav } from "./settings-nav";
import { CompanyForm } from "./company-form";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requirePermission("settings", "admin");
  const db = await supabaseServer();
  const { data: s } = await db.from("company_settings").select("*").single();
  const a = (s?.address_parts ?? {}) as Record<string, string>;
  const n = (s?.numbering ?? {}) as Record<string, string>;
  const t = (s?.tax ?? {}) as { method?: string; ratePercent?: number };
  let logoUrl: string | null = null;
  if (s?.logo_path) logoUrl = (await db.storage.from("company-files").createSignedUrl(s.logo_path, 300)).data?.signedUrl ?? null;
  return (
    <>
      <PageHeader eyebrow="Settings" title="Company & documents" />
      <SettingsNav role={user.role} active="company" />
      <CompanyForm
        canBrand={hasFlag(user.role, "manage_branding")}
        logoUrl={logoUrl}
        initial={{
          name: s?.name ?? "", legalName: s?.legal_name ?? "", accentColor: s?.accent_color ?? "#1E5B4A",
          line1: a.line1 ?? "", line2: a.line2 ?? "", city: a.city ?? "", state: a.state ?? "", zip: a.zip ?? "",
          phone: s?.phone ?? "", fax: s?.fax ?? "", email: s?.email ?? "", website: s?.website ?? "",
          defaultTerms: s?.default_terms ?? "Net 30", retainagePercent: Number(s?.retainage_percent ?? 10),
          taxMethod: (t.method as "standard") ?? "standard", taxRate: Number(t.ratePercent ?? 6),
          prefix: n.prefix ?? "YT", estimatePattern: n.estimate ?? "{prefix}-{seq:00000}", invoicePattern: n.invoice ?? "INV-{seq:0000}", changeOrderPattern: n.change_order ?? "{job}-CO{n}",
        }}
      />
    </>
  );
}
