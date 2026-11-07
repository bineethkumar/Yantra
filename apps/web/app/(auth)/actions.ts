"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { supabaseServer } from "@/lib/supabase/server";
import { LIMITS, rateLimit } from "@/lib/security/rate-limit";
import { requestMeta } from "@/lib/auth";
import { auditEvent } from "@/lib/action";
import { env } from "@/lib/env";

const signInSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(200),
  next: z.string().max(300).optional(),
});

/** Only same-site relative paths may be used after sign-in (no open redirects). */
function safeNext(next: string | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/";
  return next;
}

export async function signIn(_prev: { error?: string } | undefined, form: FormData) {
  const parsed = signInSchema.safeParse({ email: form.get("email"), password: form.get("password"), next: form.get("next") ?? undefined });
  if (!parsed.success) return { error: "Enter your email and password." };
  const { ip } = await requestMeta();
  const limited = rateLimit(`signin:${ip}:${parsed.data.email.toLowerCase()}`, LIMITS.signIn);
  if (!limited.ok) return { error: `Too many attempts. Try again in ${Math.ceil(limited.retryAfterSec / 60)} minutes.` };

  const supabase = await supabaseServer();
  const { error } = await supabase.auth.signInWithPassword({ email: parsed.data.email, password: parsed.data.password });
  // Same message for unknown email and wrong password, so accounts can't be discovered.
  if (error) return { error: "That email and password don't match." };
  await auditEvent("login", "auth", null, { step: "password" });
  redirect(safeNext(parsed.data.next));
}

export async function signOut() {
  const supabase = await supabaseServer();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}

const resetSchema = z.object({ email: z.email().max(254) });
export async function requestPasswordReset(_prev: { done?: boolean; error?: string } | undefined, form: FormData) {
  const parsed = resetSchema.safeParse({ email: form.get("email") });
  if (!parsed.success) return { error: "Enter a valid email." };
  const { ip } = await requestMeta();
  if (!rateLimit(`reset:${ip}`, LIMITS.signIn).ok) return { error: "Too many requests. Try again later." };
  const supabase = await supabaseServer();
  await supabase.auth.resetPasswordForEmail(parsed.data.email, { redirectTo: `${env.siteUrl()}/auth/callback?next=/reset` });
  return { done: true }; // Always "done", whether or not the email exists.
}

const passwordSchema = z
  .string()
  .min(12, "Use at least 12 characters.")
  .max(200)
  .refine((p) => /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p), "Mix upper and lower case letters and a number.");

export async function setNewPassword(_prev: { error?: string } | undefined, form: FormData) {
  const parsed = passwordSchema.safeParse(form.get("password"));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Choose a stronger password." };
  if (form.get("password") !== form.get("confirm")) return { error: "The two passwords don't match." };
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.updateUser({ password: parsed.data });
  if (error) return { error: "Could not update the password. Request a new link." };
  await auditEvent("setting", "auth", null, { step: "password_changed" });
  redirect("/");
}

/** Called after a successful two-step code, to record it in the audit log. */
export async function recordMfaSuccess() {
  const { ip } = await requestMeta();
  if (!rateLimit(`mfa-ok:${ip}`, LIMITS.mfa).ok) return;
  await auditEvent("login", "auth", null, { step: "mfa" });
}
