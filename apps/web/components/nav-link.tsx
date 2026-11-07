"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const path = usePathname();
  const active = href === "/" ? path === "/" : path.startsWith(href);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex items-center gap-3 rounded-ui px-3 py-2.5 text-sm ${active ? "bg-[#1E242C] font-medium text-white" : "text-[#C3C8D0] hover:bg-[#181C22]"}`}
    >
      <span className={`diamond ${active ? "bg-accent-light" : "border border-[#4A525D]"}`} />
      {children}
    </Link>
  );
}
