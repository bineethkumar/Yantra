import { requireAdmin } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { NewTenantForm } from "./new-tenant-form";

export const metadata = { title: "New company" };

export default async function NewTenantPage() {
  await requireAdmin();
  return (
    <>
      <PageHeader eyebrow="Companies" title="New company" />
      <p className="max-w-2xl text-sm text-muted">This registers the company and queues its setup. An operator then runs the provisioning script, which creates the company&apos;s own Supabase project and web deployment, runs every migration, turns on two-step sign-in, and invites the owner.</p>
      <NewTenantForm />
    </>
  );
}
