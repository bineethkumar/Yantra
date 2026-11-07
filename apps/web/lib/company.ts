import "server-only";
import { cache } from "react";
import { supabaseServer } from "@/lib/supabase/server";

export interface CompanySettings {
  name: string;
  accentColor: string;
  logoPath: string | null;
  addressParts: { line1?: string; line2?: string; city?: string; state?: string; zip?: string };
  phone: string | null;
  fax: string | null;
  email: string | null;
  website: string | null;
  defaultTerms: string;
  retainagePercent: number;
  tax: { method: "standard" | "virginia" | "none"; ratePercent: number };
  numbering: Record<string, string>;
  enabledModules: Set<string>;
}

const HEX = /^#[0-9A-Fa-f]{6}$/;

export const getCompany = cache(async (): Promise<CompanySettings> => {
  const db = await supabaseServer();
  const [{ data: s }, { data: mods }] = await Promise.all([
    db.from("company_settings").select("*").maybeSingle(),
    db.from("enabled_modules").select("key, enabled"),
  ]);
  return {
    name: s?.name ?? "Your company",
    accentColor: HEX.test(s?.accent_color ?? "") ? s!.accent_color : "#1E5B4A",
    logoPath: s?.logo_path ?? null,
    addressParts: s?.address_parts ?? {},
    phone: s?.phone ?? null,
    fax: s?.fax ?? null,
    email: s?.email ?? null,
    website: s?.website ?? null,
    defaultTerms: s?.default_terms ?? "Net 30",
    retainagePercent: Number(s?.retainage_percent ?? 10),
    tax: s?.tax ?? { method: "standard", ratePercent: 6 },
    numbering: s?.numbering ?? {},
    enabledModules: new Set((mods ?? []).filter((m) => m.enabled).map((m) => m.key as string)),
  };
});

export function companyAddressLines(c: CompanySettings): string[] {
  const a = c.addressParts;
  return [a.line1, a.line2, [a.city, a.state].filter(Boolean).join(", ") + (a.zip ? ` ${a.zip}` : "")].filter((x): x is string => Boolean(x && x.trim()));
}
