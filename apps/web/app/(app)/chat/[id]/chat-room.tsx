"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatUSD } from "@yantra/core";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { addMember } from "../actions";

export interface ChatMessage {
  id: string; sender_id: string | null; kind: "text" | "file" | "approval_card" | "system"; body: string | null;
  payload: { record_type?: string; record_id?: string; job_id?: string | null; bid_id?: string | null; title?: string; subtitle?: string; amount?: number | null; status?: string };
  translations: Record<string, string>; created_at: string; edited_at: string | null; client_id: string | null;
  pending?: boolean; failed?: boolean;
}

function cardHref(p: ChatMessage["payload"]): string {
  switch (p.record_type) {
    case "invoice": return `/invoices/${p.record_id}`;
    case "pay_app": return `/billing/${p.record_id}`;
    case "job": return `/jobs/${p.record_id}`;
    case "change_order": return p.job_id ? `/jobs/${p.job_id}` : "/jobs";
    case "proposal": return p.bid_id ? `/bids/${p.bid_id}` : "/bids";
    default: return "/chat";
  }
}

export function ChatRoom({ conversation, me, members, initial, canSend, canAdd, directory }: {
  conversation: { id: string; title: string; jobId: string | null };
  me: { id: string; language: "en" | "es" };
  members: { id: string; name: string }[];
  initial: ChatMessage[];
  canSend: boolean;
  canAdd: boolean;
  directory: { user_id: string; full_name: string }[];
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [addErr, setAddErr] = useState<string | null>(null);
  const notIn = directory.filter((d) => !members.some((m) => m.id === d.user_id));
  const db = useMemo(() => supabaseBrowser(), []);
  const [messages, setMessages] = useState<ChatMessage[]>(initial);
  const [text, setText] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const names = useMemo(() => new Map(members.map((m) => [m.id, m.name])), [members]);

  // Live delivery. RLS on the realtime channel means only members receive rows.
  useEffect(() => {
    const ch = db
      .channel(`room:${conversation.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${conversation.id}` }, (e) => {
        const m = e.new as ChatMessage;
        setMessages((xs) => (xs.some((x) => x.id === m.id || (m.client_id && x.client_id === m.client_id)) ? xs.map((x) => (x.client_id && x.client_id === m.client_id ? m : x)) : [...xs, m]));
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages", filter: `conversation_id=eq.${conversation.id}` }, (e) => {
        const m = e.new as ChatMessage;
        setMessages((xs) => xs.map((x) => (x.id === m.id ? m : x)));
      })
      .subscribe();
    return () => { void db.removeChannel(ch); };
  }, [db, conversation.id]);

  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [messages.length]);

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setText("");
    // client_id makes retries safe: the database rejects a duplicate.
    const clientId = crypto.randomUUID();
    const optimistic: ChatMessage = { id: clientId, sender_id: me.id, kind: "text", body, payload: {}, translations: {}, created_at: new Date().toISOString(), edited_at: null, client_id: clientId, pending: true };
    setMessages((xs) => [...xs, optimistic]);
    const { data, error } = await db.from("messages").insert({ conversation_id: conversation.id, sender_id: me.id, kind: "text", body, client_id: clientId, lang: me.language }).select().single();
    setMessages((xs) => xs.map((x) => (x.client_id === clientId ? (error ? { ...x, pending: false, failed: true } : (data as ChatMessage)) : x)));
  };

  return (
    <div className="full-bleed flex h-screen flex-col">
      <header className="flex items-center justify-between border-b border-line bg-white px-8 py-4">
        <div className="flex flex-col">
          <span className="caps-sm text-muted"><Link href="/chat" className="hover:underline">Chat</Link>{conversation.jobId ? <> · <Link href={`/jobs/${conversation.jobId}`} className="hover:underline">Job</Link></> : null}</span>
          <h1 className="text-lg font-semibold">{conversation.title}</h1>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted" title={members.map((m) => m.name).join(", ")}>{members.length} {members.length === 1 ? "member" : "members"}</span>
          {canAdd && notIn.length ? (
            adding ? (
              <select autoFocus aria-label="Add a person" defaultValue="" onBlur={() => setAdding(false)} className="min-h-[34px] rounded-ui border border-line bg-white px-2 text-sm"
                onChange={async (e) => { const id = e.target.value; if (!id) return; const r = await addMember({ conversationId: conversation.id, userId: id }); if (!r.ok) setAddErr(r.error); setAdding(false); router.refresh(); }}>
                <option value="" disabled>Add a person…</option>
                {notIn.map((d) => <option key={d.user_id} value={d.user_id}>{d.full_name}</option>)}
              </select>
            ) : <button type="button" onClick={() => setAdding(true)} className="rounded-ui border border-line px-3 py-1.5 text-xs font-medium hover:border-ink">Add people</button>
          ) : null}
          {addErr ? <span className="text-xs text-bad">{addErr}</span> : null}
        </div>
      </header>
      <div className="flex flex-1 flex-col gap-3 overflow-y-auto bg-paper px-8 py-6" aria-live="polite">
        {messages.map((m) => {
          const mine = m.sender_id === me.id;
          if (m.kind === "system") return <p key={m.id} className="caps-sm self-center text-muted">{m.body}</p>;
          const body = m.translations?.[me.language] || m.body;
          return (
            <div key={m.id} className={`flex max-w-[640px] flex-col gap-1 ${mine ? "items-end self-end" : "items-start"}`}>
              {!mine ? <span className="text-xs font-medium text-muted">{names.get(m.sender_id ?? "") ?? "Former member"}</span> : null}
              {m.kind === "approval_card" ? (
                <Link href={cardHref(m.payload)} className="relative flex w-[320px] flex-col gap-1 rounded-ui border border-line bg-white p-4 hover:border-ink">
                  <span className="absolute -left-px -top-px h-3 w-3 border-l-2 border-t-2 border-accent" />
                  <span className="caps-sm text-muted">{String(m.payload.record_type ?? "").replace(/_/g, " ")}</span>
                  <span className="font-mono text-sm font-semibold">{m.payload.title}</span>
                  {m.payload.subtitle ? <span className="text-sm">{m.payload.subtitle}</span> : null}
                  <span className="mt-1 flex justify-between text-xs"><span className="capitalize text-muted">{m.payload.status}</span>{typeof m.payload.amount === "number" ? <span className="font-mono">{formatUSD(m.payload.amount)}</span> : null}</span>
                  {m.body ? <span className="mt-2 border-t border-line-2 pt-2 text-sm">{m.body}</span> : null}
                </Link>
              ) : (
                <p className={`whitespace-pre-wrap rounded-ui px-3.5 py-2 text-sm ${mine ? "bg-ink text-white" : "border border-line bg-white"} ${m.pending ? "opacity-60" : ""}`}>{body}</p>
              )}
              <span className="text-[11px] text-muted">
                {new Date(m.created_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
                {m.edited_at ? " · edited" : ""}{m.failed ? <span className="text-bad"> · not sent</span> : null}
              </span>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>
      {canSend ? (
        <form className="flex gap-2 border-t border-line bg-white px-8 py-4" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <textarea aria-label="Message" rows={1} maxLength={8000} value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
            placeholder="Write a message" className="min-h-[44px] flex-1 resize-none rounded-ui border border-line px-3 py-2.5 text-sm" />
          <button type="submit" className="min-h-[44px] rounded-ui bg-ink px-5 text-sm font-semibold text-white">Send</button>
        </form>
      ) : null}
    </div>
  );
}
