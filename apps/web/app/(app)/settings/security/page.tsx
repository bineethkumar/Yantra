import { requireUser } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { SettingsNav } from "../settings-nav";
import { SecurityPanel } from "./security-panel";

export const metadata = { title: "My security" };

export default async function SecurityPage() {
  const user = await requireUser();
  const db = await supabaseServer();
  const { data: factors } = await db.auth.mfa.listFactors();
  const { data: logins } = await db.from("audit_log").select("at, ip, user_agent, changes").eq("actor", user.id).eq("action", "login").order("at", { ascending: false }).limit(8);
  return (
    <>
      <PageHeader eyebrow="Settings" title="My security" />
      <SettingsNav role={user.role} active="security" />
      <SecurityPanel
        email={user.email}
        mfaRequired={user.role.requireMfa}
        factors={(factors?.totp ?? []).map((f) => ({ id: f.id, name: f.friendly_name ?? "Authenticator app", status: f.status, created: f.created_at }))}
        logins={(logins ?? []).map((l) => ({ at: l.at, ip: l.ip ? String(l.ip) : null, agent: l.user_agent }))}
      />
    </>
  );
}
