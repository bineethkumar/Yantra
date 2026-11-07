import "server-only";
import { z } from "zod";
import { getSessionUser, requestMeta, type SessionUser } from "@/lib/auth";
import { LIMITS, rateLimit } from "@/lib/security/rate-limit";
import { supabaseServer } from "@/lib/supabase/server";

export class UserError extends Error {}
export type ActionResult<T = unknown> = { ok: true; data: T } | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

/** Every control-center action: signed in, platform admin, aal2, rate-limited, validated, audited. */
export function adminAction<S extends z.ZodType, T>(name: string, schema: S, handler: (input: z.infer<S>, ctx: { user: SessionUser; db: Awaited<ReturnType<typeof supabaseServer>> }) => Promise<T>) {
  return async (raw: unknown): Promise<ActionResult<T>> => {
    const user = await getSessionUser();
    if (!user || user.aal !== "aal2" || !user.isAdmin) return { ok: false, error: "Not allowed." };
    if (!rateLimit(`ctl:${user.id}`, LIMITS.action).ok) return { ok: false, error: "Too many requests." };
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: "Some fields need attention.", fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
    try {
      const db = await supabaseServer();
      const data = await handler(parsed.data, { user, db });
      await auditEvent(name, null, { input: redact(parsed.data) });
      return { ok: true, data };
    } catch (e) {
      console.error("[control]", name, e instanceof Error ? e.message : e);
      return { ok: false, error: e instanceof UserError ? e.message : "Something went wrong. It has been logged." };
    }
  };
}

function redact(v: unknown): unknown {
  if (!v || typeof v !== "object") return v;
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, /key|secret|token|password/i.test(k) ? "[redacted]" : x]));
}

/** Writes to control_audit (append-only for admins). Signature matches the tenant app's helper. */
export async function auditEvent(action: string, tenantIdOrTable: string | null, recordOrDetails?: unknown, details?: Record<string, unknown>) {
  const db = await supabaseServer();
  const meta = await requestMeta();
  const tenant = tenantIdOrTable && /^[0-9a-f-]{36}$/.test(tenantIdOrTable) ? tenantIdOrTable : null;
  await db.from("control_audit").insert({ action, tenant_id: tenant, details: { ...(details ?? (typeof recordOrDetails === "object" ? (recordOrDetails as object) : {})), ip: meta.ip, ua: meta.userAgent?.slice(0, 200) } });
}
