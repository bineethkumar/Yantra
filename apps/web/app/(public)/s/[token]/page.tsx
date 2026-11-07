import { supabaseServer } from "@/lib/supabase/server";
import { checkPublicToken } from "../../token";
import { DecisionForm } from "./decision-form";

export const metadata = { title: "Submittal", robots: { index: false, follow: false } };

export default async function SubmittalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const check = await checkPublicToken(token);
  if (check !== "ok") return <p className="rounded-ui border border-line bg-white p-8 text-center">{check === "limited" ? "Too many requests. Try again in a minute." : "This link is not valid."}</p>;
  const db = await supabaseServer();
  const { data } = await db.rpc("submittal_by_token", { tok: token });
  const s = (data as { code: string; description: string; status: string; job_name: string; company_name: string }[] | null)?.[0];
  if (!s) return <p className="rounded-ui border border-line bg-white p-8 text-center">This submittal link has expired or is no longer valid.</p>;
  return (
    <article className="flex flex-col gap-5 rounded-ui border border-line bg-white p-8">
      <header className="flex flex-col gap-1">
        <span className="caps-sm text-muted">{s.company_name} · Submittal</span>
        <h1 className="text-2xl font-semibold">{s.code}</h1>
        <span className="text-sm">{s.job_name}</span>
      </header>
      <p className="whitespace-pre-line text-sm">{s.description}</p>
      {s.status === "pending" ? <DecisionForm token={token} /> : <p className="text-sm">This submittal was already decided: <strong>{s.status.replace(/_/g, " ")}</strong>.</p>}
    </article>
  );
}
