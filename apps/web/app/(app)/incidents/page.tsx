import { can } from "@yantra/core";
import { requirePermission } from "@/lib/auth";
import { activeJobs } from "@/lib/jobs-options";
import { one } from "@/lib/rel";
import { supabaseServer } from "@/lib/supabase/server";
import { QuickForm } from "@/components/quick-form";
import { Empty, Field, PageHeader, Status, Td, Th, inputCls } from "@/components/ui";
import { reportIncident } from "./actions";
import { CloseIncident } from "./close-incident";

export const metadata = { title: "Incidents" };
const TONE = { near_miss: "info", minor: "warn", recordable: "bad", serious: "bad" } as const;

export default async function IncidentsPage() {
  const user = await requirePermission("incidents", "view");
  const db = await supabaseServer();
  const [{ data }, jobs] = await Promise.all([
    db.from("incidents").select("id, occurred_at, severity, description, corrective_action, status, jobs(job_no)").neq("status", "void").order("occurred_at", { ascending: false }).limit(200),
    activeJobs(db),
  ]);
  return (
    <>
      <PageHeader eyebrow="Field" title="Incident reports" />
      {can(user.role, "incidents", "edit") ? (
        <QuickForm action={reportIncident} label="Report an incident" cols={3}>
          <Field label="When"><input name="occurredAt" type="datetime-local" required className={inputCls} /></Field>
          <Field label="Job"><select name="jobId" className={inputCls}><option value="">Shop</option>{jobs.map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}</select></Field>
          <Field label="Severity"><select name="severity" className={inputCls}><option value="near_miss">Near miss</option><option value="minor">Minor (first aid)</option><option value="recordable">Recordable</option><option value="serious">Serious</option></select></Field>
          <div className="col-span-3"><Field label="What happened"><textarea name="description" rows={3} required className={`${inputCls} py-2`} /></Field></div>
        </QuickForm>
      ) : null}
      {!data?.length ? <Empty title="No incidents reported" /> : (
        <div className="overflow-x-auto rounded-ui border border-line bg-white">
          <table className="w-full text-sm">
            <thead><tr><Th>When</Th><Th>Job</Th><Th>Severity</Th><Th>What happened</Th><Th>Corrective action</Th><Th /></tr></thead>
            <tbody>
              {data.map((i) => (
                <tr key={i.id} className="border-t border-line-2 align-top">
                  <Td className="whitespace-nowrap">{new Date(i.occurred_at).toLocaleString("en-US")}</Td>
                  <Td mono>{one(i.jobs as unknown as { job_no: string } | null)?.job_no ?? "Shop"}</Td>
                  <Td><Status tone={TONE[i.severity as keyof typeof TONE] ?? "muted"}>{i.severity.replace("_", " ")}</Status></Td>
                  <Td className="max-w-[360px] whitespace-pre-line">{i.description}</Td>
                  <Td className="max-w-[300px] whitespace-pre-line text-muted">{i.corrective_action ?? ""}</Td>
                  <Td right>{i.status === "open" && can(user.role, "incidents", "approve") ? <CloseIncident id={i.id} /> : <Status tone={i.status === "closed" ? "good" : "warn"}>{i.status}</Status>}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
