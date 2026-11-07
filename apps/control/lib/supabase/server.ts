import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { env } from "@/lib/env";

/**
 * Supabase client for Server Components, Server Actions and Route Handlers.
 * It carries the signed-in user's session from cookies, so every query runs
 * under that user's database permissions (RLS). This is the default.
 */
export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(env.supabaseUrl(), env.supabaseAnonKey(), {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Called from a Server Component: the proxy refreshes cookies instead.
        }
      },
    },
  });
}

/**
 * Service-role client. Bypasses RLS, so it is used ONLY for the few actions
 * that cannot run as the user (sending invites, creating signed file URLs
 * after a permission check). Never import this into client code.
 */

// No service-role client here on purpose: the control web app only acts as the signed-in admin, under RLS.
