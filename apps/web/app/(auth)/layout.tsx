import { YantraWordmark } from "@/components/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen flex-wrap">
      <div className="flex min-h-[220px] flex-[1_1_380px] flex-col justify-between bg-ink p-10 text-[#F5F6F8]">
        <YantraWordmark />
        <div className="flex flex-col gap-3">
          <p className="text-[28px] font-light leading-snug">Bids, jobs, billing and crews.<br />One job number, start to finish.</p>
          <span className="caps-sm text-faint">Encrypted · Two-step sign-in · Your own database</span>
        </div>
      </div>
      <div className="flex flex-[1_1_480px] items-center justify-center bg-white p-8">
        <div className="w-full max-w-[400px]">{children}</div>
      </div>
    </main>
  );
}
