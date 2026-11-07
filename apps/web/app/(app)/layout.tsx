import Link from "next/link";
import { can, MODULE_CATALOG, type ModuleKey } from "@yantra/core";
import { requireUser } from "@/lib/auth";
import { getCompany } from "@/lib/company";
import { YantraMark } from "@/components/logo";
import { NavLink } from "@/components/nav-link";
import { signOut } from "../(auth)/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const company = await getCompany();
  const seen = new Set<string>();
  const nav = MODULE_CATALOG.filter((m) => company.enabledModules.has(m.key) && can(user.role, m.key as ModuleKey, "view")).filter((m) => {
    if (seen.has(m.href)) return false;
    seen.add(m.href);
    return true;
  });
  const groups = ["Sales", "Jobs", "Money", "Field", "People", "Workspace"] as const;
  const initials = company.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

  return (
    <div className="flex min-h-screen flex-col md:flex-row" style={{ ["--accent" as string]: company.accentColor }}>
      <nav aria-label="Main" className="no-print flex flex-col gap-4 bg-ink px-4 py-3 text-[#E8EAED] md:sticky md:top-0 md:h-screen md:w-[244px] md:shrink-0 md:gap-7 md:overflow-y-auto md:py-6">
        <div className="flex items-center justify-between">
        <Link href="/" className="flex items-center gap-3 px-1.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-[3px] text-[11px] font-semibold text-white" style={{ background: company.accentColor }}>{initials}</span>
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-semibold text-[#F5F6F8]">{company.name}</span>
            <span className="caps-sm text-[9px] text-faint">{user.role.name}</span>
          </span>
        </Link>
        {/* Phones and narrow windows: the menu folds behind this button. */}
        <label htmlFor="nav-toggle" className="caps-sm cursor-pointer rounded-ui border border-[#2a3038] px-3 py-2 text-[#C3C8D0] md:hidden">Menu</label>
        </div>
        <input id="nav-toggle" type="checkbox" className="peer sr-only" />
        <div className="hidden flex-1 flex-col gap-7 pb-4 peer-checked:flex md:flex md:pb-0">
        <div className="flex flex-col gap-0.5">
          <NavLink href="/">Overview</NavLink>
        </div>
        {groups.map((g) => {
          const items = nav.filter((m) => m.group === g);
          if (!items.length) return null;
          return (
            <div key={g} className="flex flex-col gap-0.5">
              <span className="caps-sm px-3 pb-2 text-faint">{g}</span>
              {items.map((m) => (
                <NavLink key={m.href} href={m.href}>{m.key === "estimates" ? "Bids" : m.name.split(" and ")[0]}</NavLink>
              ))}
            </div>
          );
        })}
        <div className="mt-auto flex flex-col gap-0.5 border-t border-[#2a3038] pt-4">
          {can(user.role, "settings", "admin") ? <NavLink href="/settings">Settings</NavLink> : null}
          {can(user.role, "audit", "view") ? <NavLink href="/audit">Audit log</NavLink> : null}
          <form action={signOut}>
            <button className="w-full rounded-ui px-3 py-2.5 text-left text-sm text-[#C3C8D0] hover:bg-[#1E242C]">Sign out</button>
          </form>
          <span className="mt-3 flex items-center gap-2 px-3 text-[9px] tracking-[0.16em] text-[#6B7380]">
            <YantraMark size={10} /> POWERED BY YANTRA
          </span>
        </div>
        </div>
      </nav>
      <main className="min-w-0 flex-1">
        <div className="app-page mx-auto flex max-w-[1480px] flex-col gap-7 px-6 py-9 md:px-11">{children}</div>
      </main>
    </div>
  );
}
