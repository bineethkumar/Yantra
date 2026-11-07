import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { MfaVerify } from "./mfa-verify";

export const metadata = { title: "Enter your code" };

export default async function MfaVerifyPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!user.mfaEnrolled) redirect("/mfa/setup");
  if (user.aal === "aal2") redirect("/");
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <span className="caps text-muted">Two-step sign-in</span>
        <h1 className="text-[26px] font-normal">Enter your code</h1>
        <p className="text-sm text-muted">Open your authenticator app and enter the 6-digit code for Yantra.</p>
      </div>
      <MfaVerify />
    </div>
  );
}
