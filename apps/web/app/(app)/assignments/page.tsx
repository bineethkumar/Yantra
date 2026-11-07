import { can } from "@yantra/core";
import { requirePermission } from "@/lib/auth";
import { activeJobs } from "@/lib/jobs-options";
import { one } from "@/lib/rel";
import { supabaseServer } from "@/lib/supabase/server";
import { QuickForm, StatusButton } from "@/components/quick-form";
import { Empty, Field, PageHeader, Td, Th, inputCls } from "@/components/ui";
import { createAssignment, setAssignmentStatus } from "./actions";

export const metadata = { title: "Assignments" };

export default async function AssignmentsPage({ searchParams }: { searchParams: Promise<{ mine?: string }> }) {
  const user = await requirePermission("assignments", "view");
  const { mine } = await searchParams;
  const db = await supabaseServer();
  let q = db.from("assignments").select("id, title, due_on, recurring, status, assignee_id, jobs(job_no)").eq("status", "open").order("due_on", { ascending: true, nullsFirst: false }).limit(300);
  if (mine !== "0") q = q.eq("assignee_id", user.id);
  const [{ data }, jobs, { data: people }] = await Promise.all([q, activeJobs(db), db.rpc("chat_directory")]);
  const ppl = (people ?? []) as { user_id: string; full_name: string }[];
  const names = new Map(ppl.map((p) => [p.user_id, p.full_name]));
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <PageHeader eyebrow="Workspace" title="Assignments" actions={<a href={mine === "0" ? "/assignments" : "/assignments?mine=0"} className="text-sm underline underline-offset-2">{mine === "0" ? "Show mine" : "Show everyone's"}</a>} />
      {can(user.role, "assignments", "edit") ? (
        <QuickForm action={createAssignment} label="New assignment" cols={5}>
          <div className="col-span-2"><Field label="Task"><input name="title" required className={inputCls} /></Field></div>
          <Field label="Assign to"><select name="assigneeId" defaultValue={user.id} className={inputCls}>{ppl.map((p) => <option key={p.user_id} value={p.user_id}>{p.full_name}</option>)}</select></Field>
          <Field label="Due"><input name="dueOn" type="date" className={inputCls} /></Field>
          <Field label="Repeats"><select name="recurring" className={inputCls}><option value="">No</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></Field>
          <div className="col-span-2"><Field label="Job"><select name="jobId" className={inputCls}><option value="">None</option>{jobs.map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}</select></Field></div>
        </QuickForm>
      ) : null}
      {!data?.length ? <Empty title="Nothing open" /> : (
        <div className="overflow-x-auto rounded-ui border border-line bg-white">
          <table className="w-full text-sm">
            <thead><tr><Th>Task</Th><Th>Job</Th><Th>Assigned to</Th><Th>Due</Th><Th /></tr></thead>
            <tbody>
              {data.map((a) => (
                <tr key={a.id} className="border-t border-line-2">
                  <Td className="font-medium">{a.title}{a.recurring ? <span className="caps-sm ml-2 text-muted">{a.recurring}</span> : null}</Td>
                  <Td mono>{one(a.jobs as unknown as { job_no: string } | null)?.job_no ?? ""}</Td>
                  <Td>{names.get(a.assignee_id ?? "") ?? ""}</Td>
                  <Td className={a.due_on && a.due_on < today ? "font-medium text-bad" : ""}>{a.due_on ?? ""}</Td>
                  <Td right><StatusButton action={setAssignmentStatus} input={{ id: a.id, status: "done" }} label="Done" variant="accent" /></Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
