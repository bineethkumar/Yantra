"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { secureAction } from "@/lib/action";

export const startConversation = secureAction(
  { module: "chat", level: "edit", schema: z.object({ kind: z.enum(["group", "direct"]), title: z.string().trim().max(120).default(""), memberIds: z.array(z.uuid()).min(1).max(200) }) },
  async ({ kind, title, memberIds }, { db }) => {
    const { data, error } = await db.rpc("start_conversation", { p_kind: kind, p_title: title, p_member_ids: memberIds });
    if (error) throw new Error(error.message);
    revalidatePath("/chat");
    return { id: data as string };
  },
);

/** Shares a record (change order, invoice, pay app…) into a room as a card people can open. */
export const shareRecordCard = secureAction(
  {
    module: "chat", level: "edit",
    schema: z.object({ conversationId: z.uuid(), recordType: z.enum(["change_order", "invoice", "pay_app", "proposal", "job"]), recordId: z.uuid(), note: z.string().trim().max(2000).default("") }),
  },
  async ({ conversationId, recordType, recordId, note }, { db, user }) => {
    const table = { change_order: "change_orders", invoice: "invoices", pay_app: "pay_apps", proposal: "proposals", job: "jobs" }[recordType];
    // RLS decides whether the sender can see the record; a card is only made from what they can read.
    const { data: rec } = await db.from(table).select("*").eq("id", recordId).maybeSingle();
    if (!rec) throw new Error("Record not found");
    const r = rec as Record<string, unknown>;
    // Ignore an accidental second click: same card, same room, within a minute.
    const { data: recent } = await db.from("messages").select("id").eq("conversation_id", conversationId).eq("kind", "approval_card").contains("payload", { record_id: recordId }).gte("created_at", new Date(Date.now() - 60_000).toISOString()).limit(1);
    if (recent?.length) return { ok: true };
    const title = String(r.number ?? r.invoice_no ?? r.job_no ?? r.title ?? recordType);
    const amount = typeof r.amount === "number" ? r.amount : typeof r.total === "number" ? r.total : null;
    const { error } = await db.from("messages").insert({
      conversation_id: conversationId, sender_id: user.id, kind: "approval_card", body: note || null,
      payload: { record_type: recordType, record_id: recordId, job_id: (r.job_id as string | undefined) ?? null, bid_id: (r.bid_id as string | undefined) ?? null, title, subtitle: String(r.title ?? r.name ?? ""), amount, status: String(r.status ?? "") },
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  },
);

export const listMyRooms = secureAction({ module: "chat", level: "view", schema: z.object({}) }, async (_i, { db }) => {
  // RLS returns only rooms the user belongs to.
  const { data } = await db.from("conversations").select("id, kind, title, created_at").eq("archived", false).order("created_at", { ascending: false }).limit(100);
  return (data ?? []).map((c) => ({ id: c.id as string, title: (c.title as string | null) ?? (c.kind === "direct" ? "Direct message" : "Group") }));
});

export const addMember = secureAction({ module: "chat", level: "edit", schema: z.object({ conversationId: z.uuid(), userId: z.uuid() }) }, async ({ conversationId, userId }, { db }) => {
  const { error } = await db.rpc("add_conversation_member", { p_conv: conversationId, p_user: userId });
  if (error) throw new Error(error.message);
  revalidatePath(`/chat/${conversationId}`);
  return { ok: true };
});
