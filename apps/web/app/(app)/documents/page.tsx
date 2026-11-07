import { can } from "@yantra/core";
import { requirePermission } from "@/lib/auth";
import { activeJobs } from "@/lib/jobs-options";
import { one } from "@/lib/rel";
import { supabaseServer } from "@/lib/supabase/server";
import { StatusButton } from "@/components/quick-form";
import { Empty, PageHeader, Status, Td, Th } from "@/components/ui";
import { archiveDocument } from "./actions";
import { OpenButton, UploadForm } from "./document-ui";

export const metadata = { title: "Documents" };

export default async function DocumentsPage() {
  const user = await requirePermission("documents", "view");
  const db = await supabaseServer();
  const [{ data }, jobs] = await Promise.all([
    db.from("documents").select("id, title, version, expires_on, created_at, jobs(job_no)").eq("status", "active").order("created_at", { ascending: false }).limit(300),
    activeJobs(db),
  ]);
  const soon = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <PageHeader eyebrow="Workspace" title="Documents" />
      {can(user.role, "documents", "edit") ? <UploadForm jobs={jobs} /> : null}
      {!data?.length ? <Empty title="No documents yet">Upload drawings, insurance certificates, licenses and contracts. Files are private and open through short-lived links.</Empty> : (
        <div className="overflow-x-auto rounded-ui border border-line bg-white">
          <table className="w-full text-sm">
            <thead><tr><Th>Title</Th><Th>Job</Th><Th right>Version</Th><Th>Expires</Th><Th>Uploaded</Th><Th /></tr></thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.id} className="border-t border-line-2">
                  <Td className="font-medium">{d.title}</Td>
                  <Td mono>{one(d.jobs as unknown as { job_no: string } | null)?.job_no ?? "Company"}</Td>
                  <Td right mono>v{d.version}</Td>
                  <Td>{d.expires_on ? <Status tone={d.expires_on < today ? "bad" : d.expires_on < soon ? "warn" : "muted"}>{d.expires_on}</Status> : ""}</Td>
                  <Td className="text-muted">{new Date(d.created_at).toLocaleDateString("en-US")}</Td>
                  <Td right><span className="flex items-center justify-end gap-3"><OpenButton id={d.id} />{can(user.role, "documents", "edit") ? <StatusButton action={archiveDocument} input={{ id: d.id }} label="Archive" variant="ghost" confirm="Archive this document? It stays in the record." /> : null}</span></Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
