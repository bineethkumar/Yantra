import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { can, mfaRequired, type Level, type ModuleKey, type RoleDefinition } from "@yantra/core";
import { supabaseServer } from "@/lib/supabase/server";

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  language: "en" | "es";
  role: RoleDefinition;
  aal: "aal1" | "aal2";
  mfaEnrolled: boolean;
}

/** The signed-in user with their role, or null. Cached per request. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await supabaseServer();
  // getUser() asks the auth server to validate the token (getSession() alone trusts the cookie).
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) return null;

  const [{ data: profile }, { data: aalData }, { data: factors }] = await Promise.all([
    supabase.from("profiles").select("full_name, email, language, active, role_key, roles(key, name, levels, flags, require_mfa)").eq("user_id", user.id).maybeSingle(),
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.auth.mfa.listFactors(),
  ]);
  if (!profile || !profile.active) return null;
  const r = (Array.isArray(profile.roles) ? profile.roles[0] : profile.roles) as
    | { key: string; name: string; levels: RoleDefinition["levels"]; flags: RoleDefinition["flags"]; require_mfa: boolean }
    | null;
  if (!r) return null;
  return {
    id: user.id,
    email: profile.email,
    fullName: profile.full_name,
    language: profile.language === "es" ? "es" : "en",
    role: { key: r.key, name: r.name, levels: r.levels ?? {}, flags: r.flags ?? {}, requireMfa: r.require_mfa },
    aal: aalData?.currentLevel === "aal2" ? "aal2" : "aal1",
    mfaEnrolled: (factors?.totp ?? []).some((f) => f.status === "verified"),
  };
});

/**
 * Use at the top of every protected page and action. Sends people to sign in,
 * to set up two-step sign-in, or to enter their code, as needed.
 */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (mfaRequired(user.role)) {
    if (!user.mfaEnrolled) redirect("/mfa/setup");
    if (user.aal !== "aal2") redirect("/mfa/verify");
  }
  return user;
}

export async function requirePermission(module: ModuleKey, level: Level): Promise<SessionUser> {
  const user = await requireUser();
  if (!can(user.role, module, level)) redirect("/?denied=" + module);
  return user;
}

export async function requestMeta(): Promise<{ ip: string | null; userAgent: string | null }> {
  const h = await headers();
  const fwd = h.get("x-forwarded-for");
  return { ip: fwd ? fwd.split(",")[0]!.trim() : h.get("x-real-ip"), userAgent: h.get("user-agent") };
}
