import Link from "next/link";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <span className="caps text-muted">Sign in</span>
        <h1 className="text-[26px] font-normal">Welcome back</h1>
      </div>
      <LoginForm next={next ?? ""} />
      <div className="flex justify-between text-sm">
        <Link href="/forgot" className="text-accent">Forgot password?</Link>
        <span className="text-muted">Shop crew? Use the clock station PIN.</span>
      </div>
    </div>
  );
}
