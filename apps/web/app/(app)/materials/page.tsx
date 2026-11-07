import { can, formatUSD, hasFlag } from "@yantra/core";
import { requirePermission } from "@/lib/auth";
import { activeJobs } from "@/lib/jobs-options";
import { one } from "@/lib/rel";
import { supabaseServer } from "@/lib/supabase/server";
import { QuickForm, StatusButton } from "@/components/quick-form";
import { Empty, Field, PageHeader, Status, Td, Th, inputCls } from "@/components/ui";
import { createMaterialRequest, setMaterialStatus } from "./actions";

export const metadata = { title: "Materials" };
const TONE = { requested: "info", approved: "good", ordered: "warn", received: "good", rejected: "bad", void: "muted" } as const;

export default async function MaterialsPage() {
  const user = await requirePermission("materials", "view");
  const db = await supabaseServer();
  const [{ data }, jobs, { data: people }] = await Promise.all([
    db.from("material_requests").select("id, material, quantity, unit, needed_by, est_cost, status, created_at, created_by, jobs(job_no)").neq("status", "void").order("created_at", { ascending: false }).limit(300),
    activeJobs(db),
    db.from("profiles").select("user_id, full_name"),
  ]);
  const names = new Map((people ?? []).map((p) => [p.user_id, p.full_name]));
  const approver = can(user.role, "materials", "approve");
  const costs = hasFlag(user.role, "see_costs");
  return (
    <>
      <PageHeader eyebrow="Field" title="Materials" />
      {can(user.role, "materials", "edit") ? (
        <QuickForm action={createMaterialRequest} label="Request material" cols={6}>
          <Field label="Job"><select name="jobId" className={inputCls}><option value="">Shop stock</option>{jobs.map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}</select></Field>
          <div className="col-span-2"><Field label="Material"><input name="material" required className={inputCls} /></Field></div>
          <Field label="Quantity"><input name="quantity" type="number" step="any" min={0} required className={inputCls} /></Field>
          <Field label="Unit"><input name="unit" defaultValue="EA" className={`${inputCls} uppercase`} /></Field>
          <Field label="Needed by"><input name="neededBy" type="date" className={inputCls} /></Field>
          {costs ? <Field label="Est. cost ($)"><input name="estCost" type="number" step="0.01" min={0} className={inputCls} /></Field> : null}
        </QuickForm>
      ) : null}
      {!data?.length ? <Empty title="No material requests" /> : (
        <div className="overflow-x-auto rounded-ui border border-line bg-white">
          <table className="w-full text-sm">
            <thead><tr><Th>Material</Th><Th>Job</Th><Th right>Qty</Th><Th>Needed by</Th>{costs ? <Th right>Est. cost</Th> : null}<Th>Requested by</Th><Th>Status</Th><Th /></tr></thead>
            <tbody>
              {data.map((m) => (
                <tr key={m.id} className="border-t border-line-2">
                  <Td className="font-medium">{m.material}</Td>
                  <Td mono>{one(m.jobs as unknown as { job_no: string } | null)?.job_no ?? "Shop"}</Td>
                  <Td right mono>{Number(m.quantity)} {m.unit}</Td>
                  <Td>{m.needed_by ?? ""}</Td>
                  {costs ? <Td right mono>{m.est_cost != null ? formatUSD(Number(m.est_cost)) : ""}</Td> : null}
                  <Td className="text-muted">{names.get(m.created_by) ?? ""}</Td>
                  <Td><Status tone={TONE[m.status as keyof typeof TONE] ?? "muted"}>{m.status}</Status></Td>
                  <Td right>
                    <span className="flex justify-end gap-1.5">
                      {m.status === "requested" && approver ? <><StatusButton action={setMaterialStatus} input={{ id: m.id, status: "approved" }} label="Approve" variant="accent" /><StatusButton action={setMaterialStatus} input={{ id: m.id, status: "rejected" }} label="Reject" variant="ghost" /></> : null}
                      {m.status === "approved" ? <StatusButton action={setMaterialStatus} input={{ id: m.id, status: "ordered" }} label="Mark ordered" /> : null}
                      {m.status === "ordered" ? <StatusButton action={setMaterialStatus} input={{ id: m.id, status: "received" }} label="Mark received" /> : null}
                    </span>
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
