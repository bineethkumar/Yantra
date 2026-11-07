"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Status, inputCls } from "@/components/ui";
import { invitePerson, updatePerson } from "../actions";

interface Person { id: string; name: string; email: string; roleKey: string; active: boolean; payrollMasked: string; lastSeen: string | null }

export function PeopleTable({ me, canAdmin, roles, people }: { me: string; canAdmin: boolean; roles: { key: string; name: string }[]; people: Person[] }) {
  const router = useRouter();
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const roleName = new Map(roles.map((r) => [r.key, r.name]));

  return (
    <div className="flex flex-col gap-4">
      {canAdmin ? (
        inviting ? (
          <form className="grid gap-3 rounded-ui border border-line bg-white p-4 md:grid-cols-5" action={(fd) => start(async () => {
            const r = await invitePerson(Object.fromEntries(fd));
            if (!r.ok) { setMsg({ bad: true, text: r.error }); return; }
            setInviting(false); setMsg({ bad: false, text: "Invite sent" }); router.refresh();
          })}>
            <Field label="Full name"><input name="fullName" required className={inputCls} /></Field>
            <Field label="Email"><input name="email" type="email" required className={inputCls} /></Field>
            <Field label="Role"><select name="roleKey" className={inputCls}>{roles.filter((r) => r.key !== "owner").map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</select></Field>
            <Field label="Language"><select name="language" className={inputCls}><option value="en">English</option><option value="es">Español</option></select></Field>
            <div className="flex items-end gap-2"><Button type="submit" variant="primary" disabled={pending}>Send invite</Button><Button type="button" variant="ghost" onClick={() => setInviting(false)}>Cancel</Button></div>
          </form>
        ) : <div><Button variant="primary" onClick={() => setInviting(true)}>Invite person</Button></div>
      ) : null}
      {msg ? <p role="status" className={`text-sm ${msg.bad ? "text-bad" : "text-good"}`}>{msg.text}</p> : null}
      <div className="overflow-x-auto rounded-ui border border-line bg-white">
        <table className="w-full text-sm">
          <thead><tr className="text-left"><th className="caps-sm px-3 py-2 text-muted">Name</th><th className="caps-sm px-3 py-2 text-muted">Email</th><th className="caps-sm px-3 py-2 text-muted">Role</th><th className="caps-sm px-3 py-2 text-muted">Payroll ID</th><th className="caps-sm px-3 py-2 text-muted">Status</th><th /></tr></thead>
          <tbody>
            {people.map((p) => editing === p.id ? (
              <tr key={p.id} className="border-t border-line-2 bg-band">
                <td colSpan={6} className="p-3">
                  <form className="grid gap-3 md:grid-cols-5" action={(fd) => start(async () => {
                    const r = await updatePerson({ userId: p.id, roleKey: fd.get("roleKey"), active: fd.get("active") === "on", payrollId: fd.get("payrollId") || undefined, phone: fd.get("phone") || undefined });
                    if (!r.ok) { setMsg({ bad: true, text: r.error }); return; }
                    setEditing(null); setMsg({ bad: false, text: "Saved" }); router.refresh();
                  })}>
                    <span className="self-center font-medium">{p.name}</span>
                    <Field label="Role"><select name="roleKey" defaultValue={p.roleKey} className={inputCls} disabled={p.id === me}>{roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</select></Field>
                    <Field label="New payroll ID (encrypted)"><input name="payrollId" autoComplete="off" className={inputCls} placeholder={p.payrollMasked || "Not set"} /></Field>
                    <Field label="New phone (encrypted)"><input name="phone" autoComplete="off" className={inputCls} /></Field>
                    <div className="flex items-end gap-3">
                      <label className="flex items-center gap-2 pb-2.5 text-sm"><input type="checkbox" name="active" defaultChecked={p.active} disabled={p.id === me} /> Active</label>
                      <Button type="submit" variant="primary" disabled={pending}>Save</Button>
                      <Button type="button" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                    </div>
                  </form>
                </td>
              </tr>
            ) : (
              <tr key={p.id} className="border-t border-line-2">
                <td className="px-3 py-2 font-medium">{p.name}</td>
                <td className="px-3 py-2 text-muted">{p.email}</td>
                <td className="px-3 py-2">{roleName.get(p.roleKey) ?? p.roleKey}</td>
                <td className="px-3 py-2 font-mono text-muted">{p.payrollMasked}</td>
                <td className="px-3 py-2"><Status tone={p.active ? "good" : "muted"}>{p.active ? "Active" : "Deactivated"}</Status></td>
                <td className="px-3 py-2 text-right">{canAdmin ? <button type="button" className="text-sm underline-offset-2 hover:underline" onClick={() => setEditing(p.id)}>Edit</button> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
