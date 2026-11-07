import Link from "next/link";
import { can, formatUSD } from "@yantra/core";
import { requirePermission } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { NewBidForm } from "./new-bid-form";

export const metadata = { title: "Bids" };

export default async function BidsPage({ searchParams }: { searchParams: Promise<{ new?: string; q?: string }> }) {
  const user = await requirePermission("bids", "view");
  const { new: showNew, q } = await searchParams;
  const db = await supabaseServer();
  const [{ data: stages }, bidsRes] = await Promise.all([
    db.from("workflow_stages").select("key, label, color, position").eq("record_type", "bids").order("position"),
    (() => {
      let query = db.from("bids").select("id, project_name, due_at, bid_value, stage, status, estimate_no, companies_directory(name)").neq("status", "void").order("due_at", { ascending: true, nullsFirst: false }).limit(300);
      if (q) query = query.ilike("project_name", `%${q.replace(/[%_]/g, "")}%`);
      return query;
    })(),
  ]);
  const bids = bidsRes.data ?? [];
  const cols = (stages ?? []).filter((s) => s.key !== "invited");
  const total = bids.filter((b) => b.status === "open").reduce((s, b) => s + Number(b.bid_value), 0);

  return (
    <>
      <PageHeader
        eyebrow="Sales · Bids"
        title={<>Bids <span className="text-base text-muted">{formatUSD(total).replace(/\.\d+$/, "")} in play</span></>}
        actions={
          <form className="flex gap-2" action="/bids">
            <input name="q" defaultValue={q ?? ""} placeholder="Search projects" aria-label="Search projects" className="min-h-[42px] w-60 rounded-ui border border-line bg-white px-3 text-sm" />
          </form>
        }
      />
      {can(user.role, "bids", "edit") ? <NewBidForm open={showNew === "1"} /> : null}
      <div className="overflow-x-auto pb-2">
        <div className="grid min-w-[1060px] gap-4" style={{ gridTemplateColumns: `repeat(${Math.max(cols.length, 1)}, minmax(240px, 1fr))` }}>
          {cols.map((c) => {
            const list = bids.filter((b) => b.stage === c.key);
            return (
              <section key={c.key} aria-label={c.label} className="flex flex-col gap-3 rounded-ui bg-[#EBEEF2] p-3">
                <h2 className="flex items-center justify-between px-1 text-sm font-semibold">
                  <span className="flex items-center gap-2"><span className="diamond" style={{ background: c.color ?? "#8A929E" }} />{c.label} <span className="font-normal text-muted">{list.length}</span></span>
                  <span className="font-mono text-xs font-normal text-muted">{formatUSD(list.reduce((s, b) => s + Number(b.bid_value), 0)).replace(/\.\d+$/, "")}</span>
                </h2>
                {list.map((b) => (
                  <Link key={b.id} href={`/bids/${b.id}`} className="flex flex-col gap-2 rounded-ui border border-line bg-white p-3.5 hover:border-ink">
                    <span className="font-mono text-[11px] text-muted">{b.estimate_no}</span>
                    <span className="text-sm font-semibold leading-snug">{b.project_name}</span>
                    <span className="text-xs text-muted">{(b.companies_directory as { name?: string } | null)?.name ?? ""}</span>
                    <span className="flex items-center justify-between border-t border-line-2 pt-2 text-xs">
                      <span className={b.due_at && new Date(b.due_at) < new Date(Date.now() + 5 * 864e5) ? "font-medium text-bad" : "text-muted"}>
                        {b.due_at ? `Due ${new Date(b.due_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : "No due date"}
                      </span>
                      <span className="font-mono">{formatUSD(Number(b.bid_value))}</span>
                    </span>
                  </Link>
                ))}
              </section>
            );
          })}
        </div>
      </div>
    </>
  );
}
