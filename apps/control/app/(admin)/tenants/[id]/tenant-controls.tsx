"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Field, inputCls } from "@/components/ui";
import { grantSupportAccess, setPlan, setTenantStatus, setWave } from "../../actions";

export function TenantControls({ tenant }: { tenant: { id: string; status: string; plan: string; wave: number } }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const run = (p: Promise<{ ok: boolean; error?: string }>, ok: string) => start(async () => { const r = await p; setMsg(r.ok ? { bad: false, text: ok } : { bad: true, text: r.error ?? "Failed" }); if (r.ok) router.refresh(); });
  return (
    <Card title="Manage">
      <div className="flex flex-col gap-4">
        <Field label="Status">
          <select defaultValue={tenant.status} disabled={pending || tenant.status === "provisioning"} className={inputCls} onChange={(e) => { const reason = window.prompt("Reason for the status change:"); if (reason) run(setTenantStatus({ id: tenant.id, status: e.target.value, reason }), "Status updated"); }}>
            {["trial", "active", "past_due", "paused"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
            {tenant.status === "provisioning" ? <option value="provisioning">provisioning</option> : null}
          </select>
        </Field>
        <Field label="Plan">
          <select defaultValue={tenant.plan} disabled={pending} className={inputCls} onChange={(e) => run(setPlan({ id: tenant.id, plan: e.target.value }), "Plan changed; a deploy was queued")}>
            <option value="starter">Starter</option><option value="pro">Pro</option><option value="enterprise">Enterprise</option>
          </select>
        </Field>
        <Field label="Release wave (0 = internal, 3 = last)">
          <select defaultValue={tenant.wave} disabled={pending} className={inputCls} onChange={(e) => run(setWave({ id: tenant.id, wave: e.target.value }), "Wave updated")}>
            {[0, 1, 2, 3].map((w) => <option key={w} value={w}>Wave {w}</option>)}
          </select>
        </Field>
        <Button disabled={pending} onClick={() => { const reason = window.prompt("Why do you need support access? (at least 10 characters, the company will see this)"); if (reason) run(grantSupportAccess({ tenantId: tenant.id, reason }), "Support access granted for 1 hour"); }}>Request support access</Button>
        {msg ? <p role="status" className={`text-sm ${msg.bad ? "text-bad" : "text-good"}`}>{msg.text}</p> : null}
      </div>
    </Card>
  );
}
