import { notFound } from "next/navigation";
import { can } from "@yantra/core";
import { requirePermission } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { ChatRoom, type ChatMessage } from "./chat-room";

export const metadata = { title: "Chat" };

export default async function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requirePermission("chat", "view");
  const db = await supabaseServer();
  const { data: conv } = await db.from("conversations").select("id, kind, title, job_id, conversation_members(user_id, profiles(full_name))").eq("id", id).maybeSingle();
  if (!conv) notFound(); // RLS: non-members see nothing
  const { data: directory } = await db.rpc("chat_directory");
  const { data: msgs } = await db.from("messages").select("id, sender_id, kind, body, payload, translations, created_at, edited_at, client_id").eq("conversation_id", id).order("created_at", { ascending: false }).limit(100);
  await db.from("conversation_members").update({ last_read_at: new Date().toISOString() }).eq("conversation_id", id).eq("user_id", user.id);
  const members = ((conv.conversation_members ?? []) as unknown as { user_id: string; profiles: { full_name: string } | { full_name: string }[] | null }[]).map((m) => ({
    id: m.user_id, name: (Array.isArray(m.profiles) ? m.profiles[0]?.full_name : m.profiles?.full_name) ?? "",
  }));
  return (
    <ChatRoom
      conversation={{ id: conv.id, title: conv.title ?? members.filter((m) => m.id !== user.id).map((m) => m.name).join(", "), jobId: conv.job_id }}
      me={{ id: user.id, language: user.language }}
      members={members}
      initial={((msgs ?? []) as ChatMessage[]).reverse()}
      canSend={can(user.role, "chat", "edit")}
      canAdd={can(user.role, "chat", "edit") && conv.kind !== "direct"}
      directory={(directory ?? []) as { user_id: string; full_name: string }[]}
    />
  );
}
