"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminAction, UserError } from "@/lib/action";

const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{1,40}$/, "Lowercase letters, numbers and dashes");

/**
 * Registers a company and queues its provisioning. The actual cloud work
 * (new Supabase project, migrations, Vercel deployment, keys) is done by
 * `npm run tenant:create -- --job <id>` on an operator machine, so this web
 * app never holds cloud admin tokens.
 */
export const createTenant = adminAction("tenant.create", z.object({
  name: z.string().trim().min(2).max(120),
  slug,
  plan: z.enum(["starter", "pro", "enterprise"]),
  region: z.enum(["us-east-1", "us-east-2", "us-west-1", "us-west-2", "ca-central-1"]),
  trade: z.string().trim().max(60).optional().default(""),
  ownerEmail: z.email().max(200),
  ownerName: z.string().trim().min(2).max(120),
  emailDomain: z.string().trim().toLowerCase().max(120).regex(/^([a-z0-9-]+\.)+[a-z]{2,}$/).optional().or(z.literal("")),
}), async (t, { db }) => {
  const { data: exists } = await db.from("tenants").select("id").eq("slug", t.slug).maybeSingle();
  if (exists) throw new UserError("That slug is taken.");
  const { data: tenant, error } = await db.from("tenants").insert({ slug: t.slug, name: t.name, plan: t.plan, region: t.region, trade: t.trade || null, status: "provisioning" }).select("id").single();
  if (error) throw new Error(error.message);
  if (t.emailDomain) await db.from("tenant_email_domains").insert({ email_domain: t.emailDomain, tenant_id: tenant.id });
  await db.from("tenant_domains").insert({ domain: `${t.slug}.yantra.app`, tenant_id: tenant.id, is_primary: true });
  const job = await db.from("provisioning_jobs").insert({ tenant_id: tenant.id, kind: "create", step: "queued", log: [{ at: new Date().toISOString(), msg: "Queued", owner: { email: t.ownerEmail, name: t.ownerName } }] }).select("id").single();
  if (job.error) throw new Error(job.error.message);
  revalidatePath("/");
  return { id: tenant.id as string, jobId: job.data.id as string };
});

export const setTenantStatus = adminAction("tenant.status", z.object({ id: z.uuid(), status: z.enum(["trial", "active", "past_due", "paused"]), reason: z.string().trim().min(5).max(300) }), async ({ id, status }, { db }) => {
  const { error } = await db.from("tenants").update({ status }).eq("id", id).neq("status", "offboarded");
  if (error) throw new Error(error.message);
  revalidatePath(`/tenants/${id}`);
  return { ok: true };
});

export const setPlan = adminAction("tenant.plan", z.object({ id: z.uuid(), plan: z.enum(["starter", "pro", "enterprise"]) }), async ({ id, plan }, { db }) => {
  const { error } = await db.from("tenants").update({ plan }).eq("id", id);
  if (error) throw new Error(error.message);
  // The company's deployment reads YANTRA_PLAN; queue a deploy so it picks up the new plan.
  await db.from("provisioning_jobs").insert({ tenant_id: id, kind: "deploy", step: "queued", log: [{ at: new Date().toISOString(), msg: `Plan changed to ${plan}` }] });
  revalidatePath(`/tenants/${id}`);
  return { ok: true };
});

/** Time-boxed (1 hour), reasoned support access. Shown to the company in their audit log by the support tooling. */
export const grantSupportAccess = adminAction("support.grant", z.object({ tenantId: z.uuid(), reason: z.string().trim().min(10).max(500) }), async ({ tenantId, reason }, { db, user }) => {
  const { error } = await db.from("support_access_grants").insert({ tenant_id: tenantId, admin_id: user.id, reason });
  if (error) throw new Error(error.message);
  revalidatePath(`/tenants/${tenantId}`);
  return { ok: true };
});

export const setWave = adminAction("tenant.wave", z.object({ id: z.uuid(), wave: z.coerce.number().int().min(0).max(3) }), async ({ id, wave }, { db }) => {
  const { error } = await db.from("tenants").update({ release_wave: wave }).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath(`/tenants/${id}`);
  return { ok: true };
});

export const createRelease = adminAction("release.create", z.object({ version: z.string().regex(/^\d+\.\d+\.\d+$/), schemaVersion: z.string().regex(/^\d{4}$/), notes: z.string().trim().max(4000).default("") }), async (r, { db }) => {
  const { error } = await db.from("releases").insert({ version: r.version, schema_version: r.schemaVersion, notes: r.notes || null });
  if (error) throw new UserError(/duplicate/.test(error.message) ? "That version exists." : "Could not save the release.");
  revalidatePath("/releases");
  return { ok: true };
});
