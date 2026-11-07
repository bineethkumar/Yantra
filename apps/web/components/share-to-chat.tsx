"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { listMyRooms, shareRecordCard } from "@/app/(app)/chat/actions";

type RecordType = "change_order" | "invoice" | "pay_app" | "proposal" | "job";

/** Posts a record (invoice, pay app, change order…) into a chat room as a card people can open. */
export function ShareToChat({ recordType, recordId, label = "Share to chat" }: { recordType: RecordType; recordId: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const [rooms, setRooms] = useState<{ id: string; title: string }[] | null>(null);
  const [room, setRoom] = useState("");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const show = () => start(async () => {
    setOpen(true); setMsg(null);
    const r = await listMyRooms({});
    if (!r.ok) { setMsg({ bad: true, text: r.error }); return; }
    setRooms(r.data); setRoom(r.data[0]?.id ?? "");
  });
  if (!open) return <span className="inline-flex items-center gap-2"><Button variant="ghost" onClick={show} disabled={pending}>{label}</Button>{msg && !msg.bad ? <span role="status" className="text-xs text-good">{msg.text}</span> : null}</span>;
  return (
    <div className="flex w-full flex-col gap-2 rounded-ui border border-line bg-white p-3 text-left text-sm">
      {rooms && !rooms.length ? <p className="text-muted">You're not in any chat rooms yet.</p> : null}
      {rooms?.length ? (
        <>
          <select value={room} onChange={(e) => setRoom(e.target.value)} aria-label="Room" className="min-h-[38px] rounded-ui border border-[#c8ced6] bg-white px-2">
            {rooms.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
          </select>
          <input value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="Add a note (optional)" className="min-h-[38px] rounded-ui border border-[#c8ced6] px-2" />
          <div className="flex gap-2">
            <Button variant="primary" disabled={pending || !room} onClick={() => start(async () => {
              const r = await shareRecordCard({ conversationId: room, recordType, recordId, note });
              if (!r.ok) { setMsg({ bad: true, text: r.error }); return; }
              setMsg({ bad: false, text: "Posted to chat" }); setOpen(false);
            })}>Post card</Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </>
      ) : null}
      {msg ? <span role="status" className={msg.bad ? "text-bad" : "text-good"}>{msg.text}</span> : null}
    </div>
  );
}
