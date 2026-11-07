export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-paper px-4 py-10">
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6">{children}</div>
      <p className="caps-sm mt-10 text-center text-muted">Powered by Yantra · Secure link</p>
    </main>
  );
}
