"use server";
import { z } from "zod";
import { supabaseServer } from "@/lib/supabase/server";
import { checkPublicToken } from "../../token";

const schema = z.object({ token: z.string(), decision: z.enum(["approved", "approved_as_noted", "rejected"]), comment: z.string().max(2000).default("") });

export async function decideSubmittal(_prev: { ok: boolean; message: string } | null, fd: FormData) {
  const parsed = schema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { ok: false, message: "Please choose a decision." };
  if ((await checkPublicToken(parsed.data.token)) !== "ok") return { ok: false, message: "This link is not valid or too many tries. Try again later." };
  const db = await supabaseServer();
  const { error } = await db.rpc("decide_submittal", { tok: parsed.data.token, decision: parsed.data.decision, comment: parsed.data.comment });
  if (error) return { ok: false, message: /no longer valid/i.test(error.message) ? "This link is no longer valid." : "Something went wrong. Please try again." };
  return { ok: true, message: "Thank you. Your decision was recorded." };
}
