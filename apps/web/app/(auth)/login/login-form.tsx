"use client";
import { useActionState } from "react";
import { signIn } from "../actions";
import { Button, Field, inputCls } from "@/components/ui";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(signIn, undefined);
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />
      <Field label="Work email">
        <input name="email" type="email" autoComplete="username" required className={inputCls} />
      </Field>
      <Field label="Password">
        <input name="password" type="password" autoComplete="current-password" required className={inputCls} />
      </Field>
      {state?.error ? <p role="alert" className="text-sm text-bad">{state.error}</p> : null}
      <Button variant="primary" type="submit" disabled={pending} className="justify-center">
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
