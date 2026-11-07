import Link from "next/link";
import { can } from "@yantra/core";
import { requirePermission } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { StageSelect } from "./stage-select";

export const metadata = { title: "Production" };

export default async function ProductionPage() {
  const user = await requirePermission("production", "view");
  const db = await supabaseServer();
  const [{ data: stages }, { data: jobs }] = await Promise.all([
    db.from("workflow_stages").select("key, label, color").eq("record_type", "jobs").order("position"),
    db.from("jobs").select("id, job_no, name, stage").eq("status", "active").order("job_no"),
  ]);
  const edit = can(user.role, "production", "edit");
  return (
    <>
      <PageHeader eyebrow="Jobs" title="Production board" />
      <div className="overflow-x-auto pb-2">
        <div className="grid min-w-[1100px] gap-3" style={{ gridTemplateColumns: `repeat(${Math.max((stages ?? []).length, 1)}, minmax(200px, 1fr))` }}>
          {(stages ?? []).map((s) => {
            const list = (jobs ?? []).filter((j) => j.stage === s.key);
            return (
              <section key={s.key} className="flex flex-col gap-2 rounded-ui bg-[#EBEEF2] p-3">
                <h2 className="flex items-center gap-2 px-1 text-sm font-semibold"><span className="diamond" style={{ background: s.color ?? "#8A929E" }} />{s.label}<span className="font-normal text-muted">{list.length}</span></h2>
                {list.map((j) => (
                  <div key={j.id} className="flex flex-col gap-2 rounded-ui border border-line bg-white p-3">
                    <Link href={`/jobs/${j.id}`} className="flex flex-col"><span className="font-mono text-[11px] text-muted">{j.job_no}</span><span className="text-sm font-semibold leading-snug">{j.name}</span></Link>
                    {edit ? <StageSelect jobId={j.id} stage={j.stage} stages={(stages ?? []).map((x) => ({ key: x.key, label: x.label }))} /> : null}
                  </div>
                ))}
              </section>
            );
          })}
        </div>
      </div>
    </>
  );
}
