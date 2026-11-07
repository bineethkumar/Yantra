import "server-only";
import { requestMeta } from "@/lib/auth";
import { LIMITS, rateLimit } from "@/lib/security/rate-limit";

/** Public links carry a random token. Validate its shape and rate-limit guesses per IP. */
export async function checkPublicToken(token: string): Promise<"ok" | "invalid" | "limited"> {
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return "invalid";
  const { ip } = await requestMeta();
  return rateLimit(`public:${ip ?? "unknown"}`, LIMITS.publicToken).ok ? "ok" : "limited";
}
