"use client";
import { useActionState } from "react";
import Link from "next/link";
import { requestPasswordReset } from "../actions";
import { Button, Field, inputCls } from "@/components/ui";

export default function ForgotPage() {
  const [state, action, pending] = useActionState(requestPasswordReset, undefined);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <span className="caps text-muted">Password</span>
        <h1 className="text-[26px] font-normal">Reset your password</h1>
      </div>
      {state?.done ? (
        <p className="text-sm">If that email has an account, a reset link is on its way. It works once and expires soon.</p>
      ) : (
        <form action={action} className="flex flex-col gap-4">
          <Field label="Work email"><input name="email" type="email" required className={inputCls} /></Field>
          {state?.error ? <p role="alert" className="text-sm text-bad">{state.error}</p> : null}
          <Button variant="primary" type="submit" disabled={pending} className="justify-center">Send reset link</Button>
        </form>
      )}
      <Link href="/login" className="text-sm text-accent">Back to sign in</Link>
    </div>
  );
}
