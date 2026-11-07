"use client";
import { useActionState } from "react";
import { setNewPassword } from "../actions";
import { Button, Field, inputCls } from "@/components/ui";

export default function ResetPage() {
  const [state, action, pending] = useActionState(setNewPassword, undefined);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <span className="caps text-muted">Password</span>
        <h1 className="text-[26px] font-normal">Choose a new password</h1>
        <p className="text-sm text-muted">At least 12 characters, with upper and lower case letters and a number.</p>
      </div>
      <form action={action} className="flex flex-col gap-4">
        <Field label="New password"><input name="password" type="password" autoComplete="new-password" required minLength={12} className={inputCls} /></Field>
        <Field label="Confirm password"><input name="confirm" type="password" autoComplete="new-password" required className={inputCls} /></Field>
        {state?.error ? <p role="alert" className="text-sm text-bad">{state.error}</p> : null}
        <Button variant="primary" type="submit" disabled={pending} className="justify-center">Save password</Button>
      </form>
    </div>
  );
}
