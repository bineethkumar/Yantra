import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { MfaSetup } from "./mfa-setup";

export const metadata = { title: "Set up two-step sign-in" };

export default async function MfaSetupPage({ searchParams }: { searchParams: Promise<{ add?: string }> }) {
  const { add } = await searchParams;
  const user = await getSessionUser();
  if (!user) redirect("/login");
  // Adding another authenticator is allowed only from a session that already passed two-step sign-in.
  if (user.mfaEnrolled && user.aal !== "aal2") redirect("/mfa/verify");
  if (user.mfaEnrolled && add !== "1") redirect("/");
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <span className="caps text-muted">Security</span>
        <h1 className="text-[26px] font-normal">Set up two-step sign-in</h1>
        <p className="text-sm text-muted">
          Your role can see money or approve work, so Yantra asks for a 6-digit code from an authenticator app
          (Google Authenticator, Microsoft Authenticator, 1Password, Authy) every time you sign in.
        </p>
      </div>
      <MfaSetup />
    </div>
  );
}
