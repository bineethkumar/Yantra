import Link from "next/link";
import { formatUSD } from "@yantra/core";
import { requirePermission } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { Empty, PageHeader, Status, Td, Th } from "@/components/ui";

export const metadata = { title: "Jobs" };

const TONE = { active: "good", on_hold: "warn", closed: "muted", void: "muted" } as const;

export default async function JobsPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  await requirePermission("jobs", "view");
  const { status = "active", q } = await searchParams;
  const db = await supabaseServer();
  let query = db.from("jobs").select("id, job_no, name, stage, status, original_contract, companies_directory(name), change_orders(amount, status)").order("job_no", { ascending: false }).limit(300);
  if (status !== "all") query = query.eq("status", status);
  if (q) query = query.or(`name.ilike.%${q.replace(/[%_,()]/g, "")}%,job_no.ilike.%${q.replace(/[%_,()]/g, "")}%`);
  const { data: jobs } = await query;

  return (
    <>
      <PageHeader
        eyebrow="Jobs"
        title="Jobs"
        actions={
          <form className="flex gap-2" action="/jobs">
            <select name="status" defaultValue={status} aria-label="Status" className="min-h-[42px] rounded-ui border border-line bg-white px-3 text-sm">
              <option value="active">Active</option><option value="on_hold">On hold</option><option value="closed">Closed</option><option value="all">All</option>
            </select>
            <input name="q" defaultValue={q ?? ""} placeholder="Job # or name" aria-label="Search jobs" className="min-h-[42px] w-56 rounded-ui border border-line bg-white px-3 text-sm" />
          </form>
        }
      />
      {!jobs?.length ? (
        <Empty title="No jobs here yet">Jobs are created when a bid is marked awarded.</Empty>
      ) : (
        <div className="overflow-x-auto rounded-ui border border-line bg-white">
          <table className="w-full text-sm">
            <thead><tr><Th>Job</Th><Th>Name</Th><Th>Contractor</Th><Th>Stage</Th><Th right>Contract to date</Th><Th>Status</Th></tr></thead>
            <tbody>
              {jobs.map((j) => {
                const cos = ((j.change_orders ?? []) as { amount: number; status: string }[]).filter((c) => c.status === "approved").reduce((s, c) => s + Number(c.amount), 0);
                return (
                  <tr key={j.id} className="border-t border-line-2 hover:bg-band">
                    <Td mono><Link href={`/jobs/${j.id}`} className="font-medium underline-offset-2 hover:underline">{j.job_no}</Link></Td>
                    <Td><Link href={`/jobs/${j.id}`}>{j.name}</Link></Td>
                    <Td className="text-muted">{(j.companies_directory as { name?: string } | null)?.name ?? ""}</Td>
                    <Td className="capitalize text-muted">{String(j.stage).replace(/_/g, " ")}</Td>
                    <Td right mono>{formatUSD(Number(j.original_contract) + cos)}</Td>
                    <Td><Status tone={TONE[j.status as keyof typeof TONE] ?? "muted"}>{String(j.status).replace("_", " ")}</Status></Td>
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
