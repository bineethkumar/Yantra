"use client";
import { useAsk } from "@/components/ask";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, inputCls } from "@/components/ui";
import { saveRole } from "../actions";

type Level = "none" | "view" | "edit" | "approve" | "admin";
interface Role { key: string; name: string; levels: Record<string, Level>; flags: Record<string, boolean>; requireMfa: boolean; isSystem: boolean }
const LEVELS: Level[] = ["none", "view", "edit", "approve", "admin"];
const FLAG_LABEL: Record<string, string> = { see_costs: "See costs & margins", see_all_time: "See everyone's time", run_payroll: "Run payroll export", manage_branding: "Change branding" };

export function RoleEditor({ roles, modules, flags }: { roles: Role[]; modules: string[]; flags: string[] }) {
  const router = useRouter();
  const [list, setList] = useState(roles);
  const [sel, setSel] = useState(roles[0]?.key ?? "");
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [dialog, ask] = useAsk();
  const role = list.find((r) => r.key === sel);
  const patch = (p: Partial<Role>) => setList((ls) => ls.map((r) => (r.key === sel ? { ...r, ...p } : r)));

  return (
    <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
      <aside className="flex flex-col gap-1">
        {dialog}
        {list.map((r) => (
          <button key={r.key} type="button" onClick={() => setSel(r.key)} className={`rounded-ui px-3 py-2 text-left text-sm ${r.key === sel ? "bg-ink text-white" : "hover:bg-band"}`}>{r.name}</button>
        ))}
        <Button className="mt-2" onClick={async () => {
          const name = await ask({ title: "New role", message: "It starts as a copy of the selected role.", input: { label: "Role name", placeholder: "Site supervisor", minLength: 2 }, confirmLabel: "Create" });
          if (typeof name !== "string") return;
          const key = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "role";
          if (list.some((r) => r.key === key)) { setMsg({ bad: true, text: "A role with that name exists." }); return; }
          setList((ls) => [...ls, { ...(role ?? { levels: {}, flags: {}, requireMfa: true }), key, name, isSystem: false } as Role]);
          setSel(key);
        }}>New role</Button>
      </aside>
      {role ? (
        <section className="flex flex-col gap-4 rounded-ui border border-line bg-white p-6">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-2 text-[12px] font-medium text-ink-2">Name<input value={role.name} onChange={(e) => patch({ name: e.target.value })} disabled={role.key === "owner"} className={`${inputCls} w-64`} /></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={role.requireMfa} onChange={(e) => patch({ requireMfa: e.target.checked })} disabled={role.key === "owner"} /> Require two-step sign-in</label>
          </div>
          <table className="w-full text-sm">
            <thead><tr><th className="caps-sm py-2 text-left text-muted">Module</th>{LEVELS.map((l) => <th key={l} className="caps-sm w-20 py-2 text-center text-muted">{l}</th>)}</tr></thead>
            <tbody>
              {modules.map((m) => (
                <tr key={m} className="border-t border-line-2">
                  <td className="py-1.5 capitalize">{m.replace(/_/g, " ")}</td>
                  {LEVELS.map((l) => (
                    <td key={l} className="text-center">
                      <input type="radio" name={`lvl-${m}`} aria-label={`${m} ${l}`} checked={(role.levels[m] ?? "none") === l} disabled={role.key === "owner"} onChange={() => patch({ levels: { ...role.levels, [m]: l } })} className="accent-[var(--accent)]" />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <fieldset className="flex flex-wrap gap-4 border-t border-line-2 pt-3">
            <legend className="caps-sm mb-2 text-muted">Extra permissions</legend>
            {flags.map((f) => (
              <label key={f} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(role.flags[f])} disabled={role.key === "owner"} onChange={(e) => patch({ flags: { ...role.flags, [f]: e.target.checked } })} /> {FLAG_LABEL[f] ?? f}</label>
            ))}
          </fieldset>
          <div className="flex items-center gap-3">
            <Button variant="primary" disabled={pending || role.key === "owner"} onClick={() => start(async () => {
              const r = await saveRole({ key: role.key, name: role.name, levels: Object.fromEntries(modules.map((m) => [m, role.levels[m] ?? "none"])), flags: Object.fromEntries(flags.map((f) => [f, Boolean(role.flags[f])])), requireMfa: role.requireMfa });
              if (!r.ok) { setMsg({ bad: true, text: r.error }); return; }
              patch({ requireMfa: r.data.requireMfa });
              setMsg({ bad: false, text: r.data.requireMfa && !role.requireMfa ? "Saved. Two-step sign-in was turned on because this role has admin, payroll or cost access." : "Saved" });
              router.refresh();
            })}>Save role</Button>
            {role.key === "owner" ? <span className="text-sm text-muted">The Owner role always has full access.</span> : null}
            {msg ? <span role="status" className={`text-sm ${msg.bad ? "text-bad" : "text-good"}`}>{msg.text}</span> : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}
