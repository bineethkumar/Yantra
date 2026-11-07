import { notFound } from "next/navigation";
import { can, hasFlag, roundLabel } from "@yantra/core";
import { requirePermission } from "@/lib/auth";
import { companyAddressLines, getCompany } from "@/lib/company";
import { supabaseServer } from "@/lib/supabase/server";
import { ProposalEditor, type EditorLine } from "./proposal-editor";

export const metadata = { title: "Proposal" };

export default async function BidPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requirePermission("estimates", "view");
  const db = await supabaseServer();
  const company = await getCompany();
  const { data: bid } = await db.from("bids").select("*, companies_directory(name, address)").eq("id", id).maybeSingle();
  if (!bid) notFound();
  const { data: proposals } = await db.from("proposals").select("*").eq("bid_id", id).order("created_at", { ascending: true });
  const current = (proposals ?? []).at(-1);
  if (!current) notFound();
  const seesCosts = hasFlag(user.role, "see_costs");
  const { data: lines } = seesCosts
    ? await db.from("proposal_lines").select("*").eq("proposal_id", current.id).eq("status", "active").order("position")
    : { data: [] };

  const editorLines: EditorLine[] = (lines ?? []).map((l) => ({
    id: l.id, code: l.code, description: l.description, quantity: Number(l.quantity), unit: l.unit, unitCost: Number(l.unit_cost),
    showQuantity: l.show_quantity, showUnit: l.show_unit, includesInstallation: l.includes_installation,
  }));
  const customer = bid.companies_directory as { name?: string; address?: string } | null;

  return (
    <ProposalEditor
      key={`${current.id}:${current.status}`}
      bid={{ id: bid.id, projectName: bid.project_name, projectAddress: bid.project_address ?? "", estimateNo: bid.estimate_no ?? "", status: bid.status, customerName: customer?.name ?? "", customerAddress: customer?.address ?? "" }}
      proposal={{
        id: current.id, label: roundLabel(current.stage, current.round), status: current.status,
        markupPercent: Number(current.markup_percent), management: Number(current.management), delivery: Number(current.delivery),
        taxMethod: current.tax_method, taxRate: Number(current.tax_rate), header: current.header ?? {}, exclusions: current.exclusions ?? "",
      }}
      rounds={(proposals ?? []).map((p) => ({ id: p.id, label: roundLabel(p.stage, p.round), status: p.status, total: Number((p.totals as { total?: number } | null)?.total ?? 0) }))}
      lines={editorLines}
      company={{ name: company.name, addressLines: companyAddressLines(company), phone: company.phone, fax: company.fax, email: company.email, website: company.website }}
      canEdit={can(user.role, "estimates", "edit") && seesCosts}
      canAward={can(user.role, "bids", "approve")}
      preparedBy={user.fullName}
    />
  );
}
