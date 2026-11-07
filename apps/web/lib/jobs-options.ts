import "server-only";
import type { supabaseServer } from "@/lib/supabase/server";

export async function activeJobs(db: Awaited<ReturnType<typeof supabaseServer>>) {
  const { data } = await db.from("jobs").select("id, job_no, name").eq("status", "active").order("job_no", { ascending: false }).limit(200);
  return (data ?? []).map((j) => ({ id: j.id as string, label: `${j.job_no} · ${j.name}` }));
}
