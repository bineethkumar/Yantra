import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { YantraMark } from "@/components/logo";
import { signOut } from "@/app/(auth)/actions";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdmin();
  return (
    <div className="flex min-h-screen">
      <aside className="flex w-[232px] shrink-0 flex-col gap-6 bg-ink px-4 py-6 text-[#C9CED6]">
        <Link href="/" className="flex items-center gap-3 px-1.5 text-white"><YantraMark size={26} /><span className="caps text-[13px] tracking-[0.32em]">Control</span></Link>
        <nav className="flex flex-col gap-0.5 text-sm">
          <Link href="/" className="rounded-ui px-3 py-2 hover:bg-white/5 hover:text-white">Companies</Link>
          <Link href="/tenants/new" className="rounded-ui px-3 py-2 hover:bg-white/5 hover:text-white">New company</Link>
          <Link href="/releases" className="rounded-ui px-3 py-2 hover:bg-white/5 hover:text-white">Releases</Link>
        </nav>
        <div className="mt-auto flex flex-col gap-2 px-1.5 text-xs">
          <span>{user.name}</span>
          <span className="caps-sm text-good">2FA verified</span>
          <form action={signOut}><button className="text-left hover:text-white">Sign out</button></form>
        </div>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col gap-6 bg-paper px-8 py-7">{children}</main>
    </div>
  );
}
