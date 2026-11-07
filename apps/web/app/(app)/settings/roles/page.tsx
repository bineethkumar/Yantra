import { FLAGS, MODULES } from "@yantra/core";
import { requirePermission } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { SettingsNav } from "../settings-nav";
import { RoleEditor } from "./role-editor";

export const metadata = { title: "Roles" };

export default async function RolesPage() {
  const user = await requirePermission("users", "admin");
  const db = await supabaseServer();
  const { data: roles } = await db.from("roles").select("key, name, levels, flags, require_mfa, is_system").order("created_at");
  return (
    <>
      <PageHeader eyebrow="Settings" title="Roles" />
      <SettingsNav role={user.role} active="roles" />
      <p className="text-sm text-muted">Each role sets what people can do in each module. The database enforces the same rules, so hiding a button is never the only protection.</p>
      <RoleEditor modules={[...MODULES]} flags={[...FLAGS]} roles={(roles ?? []).map((r) => ({ key: r.key, name: r.name, levels: r.levels ?? {}, flags: r.flags ?? {}, requireMfa: r.require_mfa, isSystem: r.is_system }))} />
    </>
  );
}
