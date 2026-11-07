import "server-only";
import { z } from "zod";
import { can, type Level, type ModuleKey } from "@yantra/core";
import { getSessionUser, requestMeta, type SessionUser } from "@/lib/auth";
import { mfaRequired } from "@yantra/core";
import { LIMITS, rateLimit } from "@/lib/security/rate-limit";
import { supabaseServer } from "@/lib/supabase/server";

/** Throw this for a message that is safe to show the user as written. */
export class UserError extends Error {}

export type ActionResult<T = unknown> = { ok: true; data: T } | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

/**
 * Every Server Action goes through this wrapper:
 *  1. rate limit per user,
 *  2. signed in + active + two-step sign-in when the role needs it,
 *  3. permission check (the database checks again with RLS),
 *  4. input validated with zod (unknown fields stripped),
 *  5. errors returned as plain messages; internals are never leaked.
 * Server Actions already reject cross-site requests by comparing Origin and Host.
 */
export function secureAction<S extends z.ZodType, T>(
  opts: { module: ModuleKey; level: Level; schema: S },
  handler: (input: z.infer<S>, ctx: { user: SessionUser; db: Awaited<ReturnType<typeof supabaseServer>> }) => Promise<T>,
) {
  return async (raw: unknown): Promise<ActionResult<T>> => {
    const user = await getSessionUser();
    if (!user) return { ok: false, error: "Please sign in again." };
    if (mfaRequired(user.role) && user.aal !== "aal2") return { ok: false, error: "Two-step sign-in is required." };
    const limited = rateLimit(`action:${user.id}`, LIMITS.action);
    if (!limited.ok) return { ok: false, error: `Too many requests. Try again in ${limited.retryAfterSec}s.` };
    if (!can(user.role, opts.module, opts.level)) return { ok: false, error: "You don't have permission to do this." };
    const parsed = opts.schema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: "Some fields need attention.", fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
    }
    try {
      const db = await supabaseServer();
      const data = await handler(parsed.data, { user, db });
      return { ok: true, data };
    } catch (e) {
      const message = e instanceof Error ? e.message : "Something went wrong.";
      // Database errors raised on purpose are safe to show; anything else is generic.
      const safe = e instanceof UserError || /locked|not allowed|already sent|must equal|not open|not found|no longer valid|more than/i.test(message)
        ? message
        : process.env.NODE_ENV !== "production"
          ? `Something went wrong (dev detail: ${message.slice(0, 300)})` // shown only while developing locally
          : "Something went wrong. It has been logged.";
      console.error("[action]", opts.module, user.id, message);
      return { ok: false, error: safe };
    }
  };
}

/** Writes an audit entry for actions the database triggers don't see (exports, logins). */
export async function auditEvent(action: "login" | "export" | "support_access" | "setting", table: string, recordId: string | null, changes?: Record<string, unknown>) {
  const db = await supabaseServer();
  const meta = await requestMeta();
  const { data } = await db.auth.getUser();
  await db.from("audit_log").insert({ action, table_name: table, record_id: recordId, changes: changes ?? null, ip: meta.ip, user_agent: meta.userAgent, actor: data.user?.id });
}
