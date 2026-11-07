"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, inputCls } from "@/components/ui";
import { startConversation } from "./actions";

export function NewConversation({ people }: { people: { user_id: string; full_name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <Button variant="primary" onClick={() => setOpen(true)}>New message</Button>;
  const list = people.filter((p) => p.full_name.toLowerCase().includes(filter.toLowerCase()));
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-ink/40 p-6 pt-24" role="dialog" aria-modal="true" aria-label="New conversation">
      <div className="flex w-full max-w-md flex-col gap-3 rounded-ui border border-line bg-white p-6">
        <h2 className="text-lg font-semibold">New conversation</h2>
        <input placeholder="Find people" value={filter} onChange={(e) => setFilter(e.target.value)} className={inputCls} autoFocus />
        <div className="max-h-64 overflow-y-auto rounded-ui border border-line-2">
          {list.map((p) => (
            <label key={p.user_id} className="flex cursor-pointer items-center gap-2 border-b border-line-2 px-3 py-2 text-sm last:border-0">
              <input type="checkbox" checked={picked.includes(p.user_id)} onChange={(e) => setPicked((x) => (e.target.checked ? [...x, p.user_id] : x.filter((y) => y !== p.user_id)))} />
              {p.full_name}
            </label>
          ))}
        </div>
        {picked.length > 1 ? <input placeholder="Group name" value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} /> : null}
        {error ? <p role="alert" className="text-sm text-bad">{error}</p> : null}
        <div className="flex gap-2">
          <Button variant="primary" disabled={!picked.length || pending} onClick={() => start(async () => {
            const r = await startConversation({ kind: picked.length > 1 ? "group" : "direct", title, memberIds: picked });
            if (!r.ok) { setError(r.error); return; }
            router.push(`/chat/${r.data.id}`);
          })}>Start</Button>
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
        </div>
      </div>
    </div>
  );
}
