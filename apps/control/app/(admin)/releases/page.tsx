import { requireAdmin } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { PageHeader, Td, Th } from "@/components/ui";
import { ReleaseForm } from "./release-form";

export const metadata = { title: "Releases" };

export default async function ReleasesPage() {
  await requireAdmin();
  const db = await supabaseServer();
  const { data } = await db.from("releases").select("version, schema_version, notes, created_at").order("created_at", { ascending: false });
  return (
    <>
      <PageHeader eyebrow="Yantra control" title="Releases" />
      <p className="max-w-2xl text-sm text-muted">A release is rolled out in waves with <code className="font-mono">npm run tenants:migrate -- --wave 0</code>, then 1, 2, 3. A failure stops the wave so no other company gets a broken update.</p>
      <ReleaseForm />
      <div className="overflow-x-auto rounded-ui border border-line bg-white">
        <table className="w-full text-sm">
          <thead><tr><Th>Version</Th><Th>Schema</Th><Th>Notes</Th><Th>Created</Th></tr></thead>
          <tbody>{(data ?? []).map((r) => <tr key={r.version} className="border-t border-line-2"><Td mono>{r.version}</Td><Td mono>{r.schema_version}</Td><Td className="whitespace-pre-line">{r.notes ?? ""}</Td><Td>{new Date(r.created_at).toLocaleDateString("en-US")}</Td></tr>)}</tbody>
        </table>
      </div>
    </>
  );
}
