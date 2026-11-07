"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toggleModule } from "../actions";

interface Mod { key: string; name: string; description: string; group: string; requires: string[]; addOn: boolean; available: boolean; minPlan: string }

export function ModuleToggles({ enabled, modules }: { enabled: string[]; modules: Mod[] }) {
  const router = useRouter();
  const [on, setOn] = useState(new Set(enabled));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const groups = [...new Set(modules.map((m) => m.group))];
  const names = new Map(modules.map((m) => [m.key, m.name]));
  return (
    <div className="flex flex-col gap-6">
      {error ? <p role="alert" className="text-sm text-bad">{error}</p> : null}
      {groups.map((g) => (
        <section key={g} className="flex flex-col gap-2">
          <h2 className="caps-sm text-muted">{g}</h2>
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {modules.filter((m) => m.group === g).map((m) => {
              const isOn = on.has(m.key);
              return (
                <label key={m.key} className={`flex items-start gap-3 rounded-ui border bg-white p-4 ${isOn ? "border-ink" : "border-line"} ${!m.available ? "opacity-60" : "cursor-pointer"}`}>
                  <input type="checkbox" role="switch" className="mt-1 accent-[var(--accent)]" checked={isOn} disabled={!m.available || pending}
                    onChange={(e) => start(async () => {
                      const r = await toggleModule({ key: m.key, on: e.target.checked });
                      if (!r.ok) { setError(r.error); return; }
                      setOn(new Set(r.data.enabled)); router.refresh();
                    })} />
                  <span className="flex flex-col gap-0.5">
                    <span className="text-sm font-semibold">{m.name} {m.addOn ? <span className="caps-sm ml-1 text-muted">Add-on</span> : null}</span>
                    <span className="text-xs text-muted">{m.description}</span>
                    {m.requires.length ? <span className="text-[11px] text-muted">Needs {m.requires.map((r) => names.get(r)).join(", ")}</span> : null}
                    {!m.available ? <span className="text-[11px] text-warn">Available on the {m.minPlan} plan</span> : null}
                  </span>
                </label>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
