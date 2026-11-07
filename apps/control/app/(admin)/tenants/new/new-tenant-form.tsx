"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, inputCls } from "@/components/ui";
import { createTenant } from "../../actions";

export function NewTenantForm() {
  const router = useRouter();
  const [slug, setSlug] = useState("");
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="grid max-w-3xl grid-cols-2 gap-4 rounded-ui border border-line bg-white p-5" action={(fd) => start(async () => {
      const r = await createTenant(Object.fromEntries(fd));
      if (!r.ok) { setError(r.error); setErrors(r.fieldErrors ?? {}); return; }
      router.push(`/tenants/${r.data.id}`);
    })}>
      <Field label="Company name" error={errors.name}><input name="name" required className={inputCls} onBlur={(e) => { if (!slug) setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40)); }} /></Field>
      <Field label="Slug (web address)" error={errors.slug}><div className="flex items-center gap-1"><input name="slug" value={slug} onChange={(e) => setSlug(e.target.value)} required className={`${inputCls} flex-1 font-mono`} /><span className="text-sm text-muted">.yantra.app</span></div></Field>
      <Field label="Plan"><select name="plan" className={inputCls}><option value="starter">Starter</option><option value="pro">Pro</option><option value="enterprise">Enterprise</option></select></Field>
      <Field label="Region (their data stays here)"><select name="region" className={inputCls}><option value="us-east-1">US East (N. Virginia)</option><option value="us-east-2">US East (Ohio)</option><option value="us-west-1">US West (N. California)</option><option value="us-west-2">US West (Oregon)</option><option value="ca-central-1">Canada (Central)</option></select></Field>
      <Field label="Trade"><input name="trade" placeholder="Millwork, glazing, HVAC…" className={inputCls} /></Field>
      <Field label="Work email domain (mobile app sign-in)" error={errors.emailDomain}><input name="emailDomain" placeholder="example.com" className={`${inputCls} font-mono`} /></Field>
      <Field label="Owner name" error={errors.ownerName}><input name="ownerName" required className={inputCls} /></Field>
      <Field label="Owner email" error={errors.ownerEmail}><input name="ownerEmail" type="email" required className={inputCls} /></Field>
      {error ? <p role="alert" className="col-span-2 text-sm text-bad">{error}</p> : null}
      <div className="col-span-2"><Button type="submit" variant="primary" disabled={pending}>Register and queue setup</Button></div>
    </form>
  );
}
