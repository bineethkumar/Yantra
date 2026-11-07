import { can } from "@yantra/core";
import { requirePermission } from "@/lib/auth";
import { mask, decryptField } from "@/lib/security/encryption";
import { supabaseServer } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { SettingsNav } from "../settings-nav";
import { PeopleTable } from "./people-table";

export const metadata = { title: "People" };

export default async function PeoplePage() {
  const user = await requirePermission("users", "view");
  const db = await supabaseServer();
  const [{ data: people }, { data: roles }] = await Promise.all([
    db.from("profiles").select("user_id, full_name, email, role_key, active, language, payroll_id_enc, last_seen_at").order("full_name"),
    db.from("roles").select("key, name").order("created_at"),
  ]);
  return (
    <>
      <PageHeader eyebrow="Settings" title="People" />
      <SettingsNav role={user.role} active="people" />
      <PeopleTable
        me={user.id}
        canAdmin={can(user.role, "users", "admin")}
        roles={(roles ?? []).map((r) => ({ key: r.key, name: r.name }))}
        people={(people ?? []).map((p) => {
          let payroll = "";
          // Only a masked value is sent to the browser.
          try { payroll = mask(decryptField(p.payroll_id_enc, `profile:${p.user_id}:payroll`)); } catch { payroll = "••••"; }
          return { id: p.user_id, name: p.full_name, email: p.email, roleKey: p.role_key, active: p.active, payrollMasked: payroll, lastSeen: p.last_seen_at };
        })}
      />
    </>
  );
}
