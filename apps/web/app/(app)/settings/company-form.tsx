"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Field, inputCls } from "@/components/ui";
import { saveCompany, uploadLogo } from "./actions";

type Values = {
  name: string; legalName: string; accentColor: string; line1: string; line2: string; city: string; state: string; zip: string;
  phone: string; fax: string; email: string; website: string; defaultTerms: string; retainagePercent: number;
  taxMethod: "standard" | "virginia" | "none"; taxRate: number;
};

export function CompanyForm({ initial, canBrand, logoUrl }: { initial: Values; canBrand: boolean; logoUrl: string | null }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = <K extends keyof Values>(k: K) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV((x) => ({ ...x, [k]: e.target.value }));

  return (
    <form className="flex flex-col gap-6" action={() => start(async () => {
      const r = await saveCompany(v);
      if (!r.ok) { setErrors(r.fieldErrors ?? {}); setMsg({ bad: true, text: r.error }); return; }
      setErrors({}); setMsg({ bad: false, text: "Saved" }); router.refresh();
    })}>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Card title="Company">
          <div className="grid grid-cols-2 gap-x-5 gap-y-4">
            <Field label="Company name" error={errors.name}><input value={v.name} onChange={set("name")} className={inputCls} required /></Field>
            <Field label="Legal name"><input value={v.legalName} onChange={set("legalName")} className={inputCls} /></Field>
            <Field label="Address line 1"><input value={v.line1} onChange={set("line1")} className={inputCls} /></Field>
            <Field label="Address line 2"><input value={v.line2} onChange={set("line2")} className={inputCls} /></Field>
            <div className="col-span-2 grid grid-cols-[1fr_88px_120px] gap-x-5">
              <Field label="City"><input value={v.city} onChange={set("city")} className={inputCls} /></Field>
              <Field label="State"><input value={v.state} onChange={set("state")} maxLength={2} className={`${inputCls} uppercase`} /></Field>
              <Field label="ZIP"><input value={v.zip} onChange={set("zip")} className={inputCls} /></Field>
            </div>
            <Field label="Phone"><input value={v.phone} onChange={set("phone")} className={inputCls} /></Field>
            <Field label="Fax"><input value={v.fax} onChange={set("fax")} className={inputCls} /></Field>
            <Field label="Email" error={errors.email}><input type="email" value={v.email} onChange={set("email")} className={inputCls} /></Field>
            <Field label="Website"><input value={v.website} onChange={set("website")} className={inputCls} /></Field>
          </div>
        </Card>
        <Card title="Branding">
          {canBrand ? (
            <div className="flex flex-col gap-4">
              <Field label="Accent color" error={errors.accentColor}>
                <div className="flex items-center gap-3">
                  <input type="color" value={v.accentColor} onChange={set("accentColor")} className="h-10 w-14 rounded-ui border border-line" aria-label="Pick accent color" />
                  <input value={v.accentColor} onChange={set("accentColor")} className={`${inputCls} w-32 font-mono uppercase`} />
                  <span className="flex items-center gap-2 text-sm"><span className="diamond" style={{ background: v.accentColor }} /> Buttons, highlights, documents</span>
                </div>
              </Field>
              <div className="flex items-center gap-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {logoUrl ? <img src={logoUrl} alt="Current logo" className="h-14 w-auto rounded-ui border border-line bg-white p-1" /> : <span className="text-sm text-muted">No logo yet</span>}
                <label className="text-sm font-medium">Upload logo (PNG, JPG or WebP, under 1 MB)
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="mt-2 block text-sm font-normal file:mr-3 file:min-h-[38px] file:cursor-pointer file:rounded-ui file:border file:border-[#c8ced6] file:bg-white file:px-4 file:text-[11px] file:font-medium file:uppercase file:tracking-[0.18em] hover:file:bg-paper"
                    onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; const fd = new FormData(); fd.set("file", f); start(async () => { const r = await uploadLogo(fd); setMsg(r.ok ? { bad: false, text: "Logo updated" } : { bad: true, text: r.error }); if (r.ok) router.refresh(); }); }} />
                </label>
              </div>
            </div>
          ) : <p className="text-sm text-muted">Your role can't change branding.</p>}
        </Card>
        <Card title="Documents & billing">
          <div className="grid grid-cols-2 gap-x-5 gap-y-4">
            <Field label="Default terms"><input value={v.defaultTerms} onChange={set("defaultTerms")} className={inputCls} /></Field>
            <Field label="Default retainage %"><input type="number" min={0} max={50} step="0.5" value={v.retainagePercent} onChange={(e) => setV((x) => ({ ...x, retainagePercent: Number(e.target.value) }))} className={`${inputCls} font-mono`} /></Field>
            <Field label="Sales tax method">
              <select value={v.taxMethod} onChange={set("taxMethod")} className={inputCls}><option value="standard">Standard (rate × subtotal)</option><option value="virginia">Virginia (subtotal ÷ 3 × rate)</option><option value="none">No tax</option></select>
            </Field>
            <Field label="Tax rate %"><input type="number" min={0} max={20} step="0.001" value={v.taxRate} onChange={(e) => setV((x) => ({ ...x, taxRate: Number(e.target.value) }))} className={`${inputCls} font-mono`} /></Field>
          </div>
        </Card>
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" disabled={pending}>Save settings</Button>
        {msg ? <span role="status" className={`text-sm ${msg.bad ? "text-bad" : "text-good"}`}>{msg.text}</span> : null}
      </div>
    </form>
  );
}
