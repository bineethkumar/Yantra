"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, inputCls } from "@/components/ui";
import { documentLink, uploadDocument } from "./actions";

export function UploadForm({ jobs }: { jobs: { id: string; label: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <div><Button variant="primary" onClick={() => setOpen(true)}>Upload document</Button></div>;
  return (
    <form className="grid gap-3 rounded-ui border border-line bg-white p-4 md:grid-cols-4" action={(fd) => start(async () => { const r = await uploadDocument(fd); if (!r.ok) { setError(r.error); return; } setOpen(false); router.refresh(); })}>
      <Field label="Title (same title = new version)"><input name="title" required className={inputCls} /></Field>
      <Field label="Job"><select name="jobId" className={inputCls}><option value="">Company-wide</option>{jobs.map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}</select></Field>
      <Field label="Expires on (insurance, licenses)"><input name="expiresOn" type="date" className={inputCls} /></Field>
      <Field label="File"><input name="file" type="file" required accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.csv" className="text-sm" /></Field>
      {error ? <p role="alert" className="text-sm text-bad md:col-span-4">{error}</p> : null}
      <div className="flex gap-2 md:col-span-4"><Button type="submit" variant="primary" disabled={pending}>{pending ? "Uploading…" : "Upload"}</Button><Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button></div>
    </form>
  );
}

export function OpenButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return <button type="button" disabled={pending} className="text-sm underline underline-offset-2" onClick={() => start(async () => { const r = await documentLink({ id }); if (r.ok) window.open(r.data.url, "_blank", "noopener,noreferrer"); })}>Open</button>;
}
