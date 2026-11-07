import { requirePermission } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { ConversationList } from "./conversation-list";
import { NewConversation } from "./new-conversation";

export const metadata = { title: "Chat" };

export default async function ChatPage() {
  const user = await requirePermission("chat", "view");
  const db = await supabaseServer();
  const [{ data: convs }, { data: people }] = await Promise.all([
    db.from("conversations").select("id, kind, title, job_id, conversation_members(user_id, last_read_at, profiles(full_name)), messages(body, kind, created_at)").eq("archived", false).order("created_at", { referencedTable: "messages", ascending: false }).limit(1, { referencedTable: "messages" }).limit(200),
    db.rpc("chat_directory"),
  ]);
  return (
    <>
      <PageHeader eyebrow="Workspace" title="Chat" actions={<NewConversation people={((people ?? []) as { user_id: string; full_name: string }[]).filter((p) => p.user_id !== user.id)} />} />
      <ConversationList userId={user.id} conversations={(convs ?? []) as never} />
    </>
  );
}
