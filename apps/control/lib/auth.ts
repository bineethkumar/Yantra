import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * Control center users are Yantra staff listed in platform_admins.
 * Two-step sign-in is mandatory for everyone here, always.
 */
export interface SessionUser { id: string; email: string; name: string; aal: "aal1" | "aal2"; mfaEnrolled: boolean; isAdmin: boolean }

export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const db = await supabaseServer();
  const { data } = await db.auth.getUser();
  if (!data.user) return null;
  const [{ data: aal }, { data: factors }] = await Promise.all([db.auth.mfa.getAuthenticatorAssuranceLevel(), db.auth.mfa.listFactors()]);
  const level = aal?.currentLevel === "aal2" ? "aal2" : "aal1";
  // platform_admins is only readable at aal2 (is_platform_admin checks the claim), so this is null before 2FA.
  const { data: admin } = level === "aal2" ? await db.from("platform_admins").select("name").eq("user_id", data.user.id).maybeSingle() : { data: null };
  return { id: data.user.id, email: data.user.email ?? "", name: admin?.name ?? data.user.email ?? "", aal: level, mfaEnrolled: (factors?.totp ?? []).some((f) => f.status === "verified"), isAdmin: Boolean(admin) };
});

export async function requireAdmin(): Promise<SessionUser> {
  const u = await getSessionUser();
  if (!u) redirect("/login");
  if (!u.mfaEnrolled) redirect("/mfa/setup");
  if (u.aal !== "aal2") redirect("/mfa/verify");
  if (!u.isAdmin) redirect("/login?error=not_admin");
  return u;
}

export async function requestMeta(): Promise<{ ip: string | null; userAgent: string | null }> {
  const h = await headers();
  const fwd = h.get("x-forwarded-for");
  return { ip: fwd ? fwd.split(",")[0]!.trim() : h.get("x-real-ip"), userAgent: h.get("user-agent") };
}
