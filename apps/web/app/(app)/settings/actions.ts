"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { FLAGS, LEVELS, MODULES, MODULE_CATALOG, planIncludes, setModule } from "@yantra/core";
import { currentPlan } from "@/lib/plan";
import { auditEvent, secureAction, UserError } from "@/lib/action";
import { encryptField } from "@/lib/security/encryption";
import { supabaseAdmin } from "@/lib/supabase/server";
import { env } from "@/lib/env";

const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Use a 6-digit hex color like #1E5B4A");

const companySchema = z.object({
  name: z.string().trim().min(2).max(120),
  legalName: z.string().trim().max(160).optional().default(""),
  accentColor: hex,
  line1: z.string().trim().max(120).optional().default(""),
  line2: z.string().trim().max(120).optional().default(""),
  city: z.string().trim().max(80).optional().default(""),
  state: z.string().trim().max(2).optional().default(""),
  zip: z.string().trim().max(10).optional().default(""),
  phone: z.string().trim().max(30).optional().default(""),
  fax: z.string().trim().max(30).optional().default(""),
  email: z.union([z.email(), z.literal("")]).optional().default(""),
  website: z.string().trim().max(120).optional().default(""),
  defaultTerms: z.string().trim().min(2).max(40),
  retainagePercent: z.coerce.number().min(0).max(50),
  taxMethod: z.enum(["standard", "virginia", "none"]),
  taxRate: z.coerce.number().min(0).max(20),
});

export const saveCompany = secureAction({ module: "settings", level: "admin", schema: companySchema }, async (c, { db, user }) => {
  const update: Record<string, unknown> = {
    name: c.name, legal_name: c.legalName || null,
    address_parts: { line1: c.line1, line2: c.line2, city: c.city, state: c.state.toUpperCase(), zip: c.zip },
    phone: c.phone || null, fax: c.fax || null, email: c.email || null, website: c.website || null,
    default_terms: c.defaultTerms, retainage_percent: c.retainagePercent,
    tax: { method: c.taxMethod, ratePercent: c.taxRate },
    updated_by: user.id,
  };
  // Branding needs its own flag (a settings admin may not be allowed to change the look).
  if (user.role.flags.manage_branding) update.accent_color = c.accentColor;
  const { error } = await db.from("company_settings").update(update).eq("id", true);
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
  return { ok: true };
});

const LOGO_TYPES = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" } as const;

export async function uploadLogo(fd: FormData) {
  return logoAction({ file: fd.get("file") });
}
const logoAction = secureAction({ module: "settings", level: "admin", schema: z.object({ file: z.instanceof(File) }) }, async ({ file }, { db, user }) => {
  if (!user.role.flags.manage_branding) throw new UserError("Changing the logo needs the branding permission.");
  const ext = LOGO_TYPES[file.type as keyof typeof LOGO_TYPES];
  if (!ext) throw new UserError("Use a PNG, JPG or WebP image. SVG is not accepted because it can carry scripts.");
  if (file.size > 1_000_000) throw new UserError("The logo must be under 1 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  // Check the real file signature, not just the declared type.
  const sig = Array.from(bytes.slice(0, 12));
  const ok = (ext === "png" && sig[0] === 0x89 && sig[1] === 0x50) || (ext === "jpg" && sig[0] === 0xff && sig[1] === 0xd8) || (ext === "webp" && sig[8] === 0x57 && sig[9] === 0x45);
  if (!ok) throw new UserError("That file does not look like the image type it claims to be.");
  const path = `branding/logo-${Date.now()}.${ext}`;
  const up = await db.storage.from("company-files").upload(path, bytes, { contentType: file.type, upsert: false });
  if (up.error) throw new Error(up.error.message);
  const { error } = await db.from("company_settings").update({ logo_path: path }).eq("id", true);
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
  return { path };
});

export const toggleModule = secureAction(
  { module: "settings", level: "admin", schema: z.object({ key: z.enum(MODULE_CATALOG.map((m) => m.key) as [string, ...string[]]), on: z.boolean() }) },
  async ({ key, on }, { db }) => {
    const { data } = await db.from("enabled_modules").select("key, enabled");
    const current = new Set((data ?? []).filter((m) => m.enabled).map((m) => m.key as string));
    const next = setModule(current, key, on);
    const plan = currentPlan();
    const blocked = MODULE_CATALOG.filter((m) => next.has(m.key) && !current.has(m.key) && !planIncludes(plan, m));
    if (blocked.length) throw new UserError(`${blocked.map((m) => m.name).join(", ")} is not on your plan.`);
    const rows = MODULE_CATALOG.map((m) => ({ key: m.key, enabled: next.has(m.key) }));
    const { error } = await db.from("enabled_modules").upsert(rows);
    if (error) throw new Error(error.message);
    await auditEvent("setting", "enabled_modules", key, { on, enabled: [...next] });
    revalidatePath("/", "layout");
    return { enabled: [...next] };
  },
);

const roleSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/, "Lowercase letters, numbers and _"),
  name: z.string().trim().min(2).max(60),
  levels: z.record(z.enum(MODULES), z.enum(LEVELS)),
  flags: z.record(z.enum(FLAGS), z.boolean()),
  requireMfa: z.boolean(),
});

export const saveRole = secureAction({ module: "users", level: "admin", schema: roleSchema }, async (r, { db, user }) => {
  if (r.key === user.role.key && r.levels.users !== "admin") throw new UserError("You can't remove your own access to manage roles.");
  const { data: existing } = await db.from("roles").select("is_system").eq("key", r.key).maybeSingle();
  const adminLike = r.levels.settings === "admin" || r.levels.users === "admin" || r.flags.run_payroll || r.flags.see_costs;
  // Roles with admin powers, payroll or cost visibility always need two-step sign-in.
  const requireMfa = adminLike ? true : r.requireMfa;
  if (existing?.is_system && (r.key === "owner")) throw new UserError("The Owner role can't be changed.");
  const { error } = await db.from("roles").upsert({ key: r.key, name: r.name, levels: r.levels, flags: r.flags, require_mfa: requireMfa });
  if (error) throw new Error(error.message);
  revalidatePath("/settings/roles");
  return { requireMfa };
});

const inviteSchema = z.object({ email: z.email().max(200), fullName: z.string().trim().min(2).max(120), roleKey: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/), language: z.enum(["en", "es"]).default("en") });

/** Invites a person by email. They set their own password and two-step sign-in on first visit. */
export const invitePerson = secureAction({ module: "users", level: "admin", schema: inviteSchema }, async (p, { db }) => {
  const { count } = await db.from("profiles").select("user_id", { count: "exact", head: true }).eq("email", p.email.toLowerCase());
  if (count) throw new UserError("That email already has an account.");
  const { data: role } = await db.from("roles").select("key").eq("key", p.roleKey).maybeSingle();
  if (!role) throw new UserError("Pick a role.");
  if (p.roleKey === "owner") throw new UserError("Owners are set up by Yantra support.");
  const admin = supabaseAdmin();
  const { data, error } = await admin.auth.admin.inviteUserByEmail(p.email.toLowerCase(), { redirectTo: `${env.siteUrl()}/auth/callback?next=/reset` });
  if (error || !data.user) throw new UserError(/already/i.test(error?.message ?? "") ? "That email already has an account." : "The invite could not be sent.");
  // profiles has no insert policy for signed-in users, so only this server action (after the
  // admin + two-step checks above) can create one. The audit entry below records who did it.
  const ins = await admin.from("profiles").insert({ user_id: data.user.id, email: p.email.toLowerCase(), full_name: p.fullName, role_key: p.roleKey, language: p.language });
  if (ins.error) throw new Error(ins.error.message);
  await auditEvent("setting", "profiles", data.user.id, { invited: p.email.toLowerCase(), role: p.roleKey });
  revalidatePath("/settings/people");
  return { ok: true };
});

const personSchema = z.object({
  userId: z.uuid(),
  roleKey: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/),
  active: z.boolean(),
  payrollId: z.string().trim().max(40).optional(),
  phone: z.string().trim().max(30).optional(),
});

export const updatePerson = secureAction({ module: "users", level: "admin", schema: personSchema }, async (p, { db, user }) => {
  if (p.userId === user.id && (!p.active || p.roleKey !== user.role.key)) throw new UserError("You can't change your own role or deactivate yourself.");
  const update: Record<string, unknown> = { role_key: p.roleKey, active: p.active };
  // Payroll ID and phone are encrypted (AES-256-GCM) before they reach the database.
  if (p.payrollId !== undefined && p.payrollId !== "") update.payroll_id_enc = encryptField(p.payrollId, `profile:${p.userId}:payroll`);
  if (p.phone !== undefined && p.phone !== "") update.phone_enc = encryptField(p.phone, `profile:${p.userId}:phone`);
  const { error } = await db.from("profiles").update(update).eq("user_id", p.userId);
  if (error) throw new Error(error.message);
  // Deactivated people can't sign in at all (their sessions stop at the next token refresh);
  // reactivating lifts the block. RLS already returns nothing for inactive profiles.
  await supabaseAdmin().auth.admin.updateUserById(p.userId, { ban_duration: p.active ? "none" : "876000h" });
  revalidatePath("/settings/people");
  return { ok: true };
});

// ---------------------------------------------------------------- numbering
const startText = z.string().max(12).regex(/^[A-Za-z0-9\-_/ .]*$/, "Letters, numbers and - _ / . only");
const series = z.object({ start: startText, year: z.boolean(), digits: z.union([z.literal(0), z.literal(3), z.literal(4), z.literal(5), z.literal(6)]), next: z.coerce.number().int().min(1).max(999999999) });
const numberingSchema = z.object({
  estimate: series,
  invoice: series,
  changeOrder: z.object({ middle: z.string().max(12).regex(/^[A-Za-z0-9\-_/ .]*$/, "Letters, numbers and - _ / . only") }),
});

/** Turns the simple choices into a pattern: text + optional year + padded counter. */
function toPattern(s: z.infer<typeof series>): string {
  return `${s.start}${s.year ? "{yy}-" : ""}${s.digits ? `{seq:${"0".repeat(s.digits)}}` : "{seq}"}`;
}

export const saveNumbering = secureAction({ module: "settings", level: "admin", schema: numberingSchema }, async (n, { db }) => {
  const { data: cur } = await db.from("company_settings").select("numbering").single();
  const numbering = {
    ...((cur?.numbering as Record<string, unknown>) ?? {}),
    estimate: toPattern(n.estimate),
    invoice: toPattern(n.invoice),
    change_order: `{job}${n.changeOrder.middle}{n}`,
    simple: { estimate: { start: n.estimate.start, year: n.estimate.year, digits: n.estimate.digits }, invoice: { start: n.invoice.start, year: n.invoice.year, digits: n.invoice.digits }, change_order: { middle: n.changeOrder.middle } },
  };
  const { error } = await db.from("company_settings").update({ numbering }).eq("id", true);
  if (error) throw new Error(error.message);
  const [e, i] = await Promise.all([
    db.rpc("set_next_number", { p_kind: "estimate", p_next: n.estimate.next }),
    db.rpc("set_next_number", { p_kind: "invoice", p_next: n.invoice.next }),
  ]);
  if (e.error || i.error) throw new Error((e.error ?? i.error)!.message);
  revalidatePath("/settings");
  return { estimateNext: Number(e.data), invoiceNext: Number(i.data) };
});
