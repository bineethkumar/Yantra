import Link from "next/link";
import { Empty } from "@/components/ui";

interface Conv {
  id: string; kind: string; title: string | null;
  conversation_members: { user_id: string; last_read_at: string; profiles: { full_name: string } | { full_name: string }[] | null }[];
  messages: { body: string | null; kind: string; created_at: string }[];
}

const name = (p: Conv["conversation_members"][number]["profiles"]) => (Array.isArray(p) ? p[0]?.full_name : p?.full_name) ?? "";

export function ConversationList({ userId, conversations }: { userId: string; conversations: Conv[] }) {
  if (!conversations.length) return <Empty title="No conversations yet">Job rooms appear when a bid is awarded. Start a direct message or group any time.</Empty>;
  const rows = conversations
    .map((c) => {
      const me = c.conversation_members.find((m) => m.user_id === userId);
      const last = c.messages[0];
      const title = c.title ?? c.conversation_members.filter((m) => m.user_id !== userId).map((m) => name(m.profiles)).join(", ");
      return { ...c, title, last, unread: Boolean(last && me && last.created_at > me.last_read_at) };
    })
    .sort((a, b) => (b.last?.created_at ?? "").localeCompare(a.last?.created_at ?? ""));
  const groups: [string, typeof rows][] = [["Job rooms", rows.filter((r) => r.kind === "job")], ["Groups", rows.filter((r) => r.kind === "group" || r.kind === "record")], ["Direct", rows.filter((r) => r.kind === "direct")]];
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      {groups.map(([label, list]) => (
        <section key={label} className="flex flex-col rounded-ui border border-line bg-white">
          <h2 className="caps-sm border-b border-line px-4 py-3 text-muted">{label} <span className="font-mono">{list.length}</span></h2>
          {list.map((c) => (
            <Link key={c.id} href={`/chat/${c.id}`} className="flex flex-col gap-0.5 border-b border-line-2 px-4 py-3 last:border-0 hover:bg-band">
              <span className="flex items-center gap-2 text-sm font-medium">{c.unread ? <span className="diamond bg-accent" aria-label="Unread" /> : null}{c.title || "Conversation"}</span>
              <span className="truncate text-xs text-muted">{c.last ? (c.last.kind === "approval_card" ? "Shared a record" : c.last.body ?? "") : "No messages yet"}</span>
            </Link>
          ))}
          {!list.length ? <p className="px-4 py-3 text-sm text-muted">None</p> : null}
        </section>
      ))}
    </div>
  );
}
