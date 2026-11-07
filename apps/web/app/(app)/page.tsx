import Link from "next/link";
import { can, formatUSD } from "@yantra/core";
import { requireUser } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { ButtonLink, Card, Empty, Kpis, Status, Td, Th } from "@/components/ui";

export const metadata = { title: "Overview" };

export default async function Overview() {
  const user = await requireUser();
  const db = await supabaseServer();
  const today = new Date().toISOString().slice(0, 10);
  const canMoney = can(user.role, "invoices", "view");

  const [bids, jobs, invoices, cos, timeOff, activity] = await Promise.all([
    can(user.role, "bids", "view")
      ? db.from("bids").select("id, project_name, due_at, bid_value, stage, companies_directory(name)").eq("status", "open").order("due_at", { ascending: true, nullsFirst: false }).limit(6)
      : Promise.resolve({ data: [] as never[] }),
    can(user.role, "jobs", "view") ? db.from("jobs").select("id, job_no, name, stage, original_contract").eq("status", "active").limit(50) : Promise.resolve({ data: [] as never[] }),
    canMoney ? db.from("invoices").select("id, total, paid, due_date, status").neq("status", "void").neq("status", "draft") : Promise.resolve({ data: [] as never[] }),
    can(user.role, "change_orders", "approve") ? db.from("change_orders").select("id, number, title, amount").in("status", ["proposed", "sent"]).limit(5) : Promise.resolve({ data: [] as never[] }),
    can(user.role, "time_off", "approve") ? db.from("time_off_requests").select("id").eq("status", "pending") : Promise.resolve({ data: [] as never[] }),
    can(user.role, "audit", "view") ? db.from("audit_log").select("id, at, table_name, action").order("at", { ascending: false }).limit(6) : Promise.resolve({ data: [] as never[] }),
  ]);

  const openBids = bids.data ?? [];
  const pipeline = openBids.reduce((s, b) => s + Number(b.bid_value ?? 0), 0);
  const backlog = (jobs.data ?? []).reduce((s, j) => s + Number(j.original_contract ?? 0), 0);
  const outstanding = (invoices.data ?? []).reduce((s, i) => s + (Number(i.total) - Number(i.paid)), 0);
  const overdue = (invoices.data ?? []).filter((i) => i.due_date && i.due_date < today && Number(i.paid) < Number(i.total)).reduce((s, i) => s + (Number(i.total) - Number(i.paid)), 0);
  const greeting = new Date().getHours() < 12 ? "Good morning" : new Date().getHours() < 17 ? "Good afternoon" : "Good evening";

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div className="flex flex-col gap-3">
          <span className="caps text-muted">Overview · {new Date().toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })}</span>
          <h1 className="text-[32px] font-normal leading-tight">{greeting}, <span className="font-semibold">{user.fullName.split(" ")[0]}</span></h1>
        </div>
        <div className="flex gap-2">
          <ButtonLink href="/time">Time clock</ButtonLink>
          {can(user.role, "bids", "edit") ? <ButtonLink href="/bids?new=1" variant="primary">New bid</ButtonLink> : null}
        </div>
      </div>

      <Kpis
        items={[
          { label: "Pipeline", value: formatUSD(pipeline).replace(/\.\d+$/, ""), note: `${openBids.length} open bids` },
          { label: "Backlog", value: formatUSD(backlog).replace(/\.\d+$/, ""), note: `${(jobs.data ?? []).length} active jobs` },
          ...(canMoney
            ? [
                { label: "Receivables", value: formatUSD(outstanding).replace(/\.\d+$/, ""), note: "Unpaid invoices" },
                { label: "Overdue", value: formatUSD(overdue).replace(/\.\d+$/, ""), note: overdue > 0 ? "Needs follow-up" : "Nothing overdue", tone: overdue > 0 ? ("bad" as const) : ("good" as const) },
              ]
            : []),
        ]}
      />

      <div className="flex flex-wrap items-start gap-5">
        <Card flush title="Bids due soon" className="min-w-0 flex-[2_1_520px]" aside={<Link href="/bids" className="caps-sm text-accent">All bids</Link>}>
          {openBids.length === 0 ? (
            <Empty title="No open bids yet">Create your first bid to start the pipeline.</Empty>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-[#FAFBFC]"><tr><Th>Project</Th><Th>Contractor</Th><Th>Due</Th><Th right>Value</Th></tr></thead>
              <tbody>
                {openBids.map((b) => (
                  <tr key={b.id} className="border-t border-line-2">
                    <Td><Link href={`/bids/${b.id}`} className="font-medium">{b.project_name}</Link></Td>
                    <Td className="text-muted">{(b.companies_directory as { name?: string } | null)?.name ?? "—"}</Td>
                    <Td>{b.due_at ? new Date(b.due_at).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "—"}</Td>
                    <Td right mono>{formatUSD(Number(b.bid_value ?? 0))}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card flush title="Waiting on you" className="min-w-0 flex-[1_1_300px]">
          <ul>
            {(cos.data ?? []).map((c) => (
              <li key={c.id} className="flex items-center justify-between border-b border-line-2 px-5 py-3 text-sm">
                <span className="flex flex-col"><span className="font-medium">Change order {c.number}</span><span className="text-xs text-muted">{c.title} · {formatUSD(Number(c.amount), { sign: true })}</span></span>
                <Status tone="warn">Approve</Status>
              </li>
            ))}
            {(timeOff.data ?? []).length ? (
              <li className="flex items-center justify-between border-b border-line-2 px-5 py-3 text-sm">
                <Link href="/time" className="font-medium">Time off requests</Link>
                <span className="font-mono text-xs">{(timeOff.data ?? []).length}</span>
              </li>
            ) : null}
            {!(cos.data ?? []).length && !(timeOff.data ?? []).length ? <li><Empty title="All caught up" /></li> : null}
          </ul>
        </Card>
      </div>

      {(activity.data ?? []).length ? (
        <Card flush title="Recent activity" aside={<Link href="/audit" className="caps-sm text-accent">Audit log</Link>}>
          <ul>
            {(activity.data ?? []).map((a) => (
              <li key={a.id} className="flex items-center justify-between border-b border-line-2 px-5 py-3 text-sm">
                <span><span className="font-medium capitalize">{a.action}</span> · {String(a.table_name).replace(/_/g, " ")}</span>
                <span className="font-mono text-xs text-muted">{new Date(a.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </>
  );
}
