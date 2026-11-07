import Link from "next/link";
import { can, type RoleDefinition } from "@yantra/core";

export function SettingsNav({ role, active }: { role: RoleDefinition; active: string }) {
  const items = [
    ["company", "/settings", "Company & documents", can(role, "settings", "admin")],
    ["modules", "/settings/modules", "Modules", can(role, "settings", "admin")],
    ["roles", "/settings/roles", "Roles", can(role, "users", "admin")],
    ["people", "/settings/people", "People", can(role, "users", "view")],
    ["security", "/settings/security", "My security", true],
  ] as const;
  return (
    <nav aria-label="Settings" className="flex flex-wrap gap-1 border-b border-line">
      {items.filter((i) => i[3]).map(([k, href, label]) => (
        <Link key={k} href={href} className={`-mb-px border-b-2 px-3 py-2 text-sm ${active === k ? "border-ink font-semibold" : "border-transparent text-muted hover:text-ink"}`}>{label}</Link>
      ))}
    </nav>
  );
}
