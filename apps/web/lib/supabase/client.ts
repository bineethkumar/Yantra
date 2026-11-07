"use client";
import { createBrowserClient } from "@supabase/ssr";

/** Browser client (realtime chat, MFA enrollment). Uses the user's session. */
export function supabaseBrowser() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  );
}
