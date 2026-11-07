"use client";
import { useActionState } from "react";
import { decideSubmittal } from "./actions";

export function DecisionForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(decideSubmittal, null);
  if (state?.ok) return <p className="text-sm font-medium text-good">{state.message}</p>;
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="token" value={token} />
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className="caps-sm mb-2 text-muted">Decision</legend>
        <label className="flex items-center gap-2"><input type="radio" name="decision" value="approved" required /> Approved</label>
        <label className="flex items-center gap-2"><input type="radio" name="decision" value="approved_as_noted" /> Approved as noted</label>
        <label className="flex items-center gap-2"><input type="radio" name="decision" value="rejected" /> Revise and resubmit</label>
      </fieldset>
      <label className="flex flex-col gap-2 text-[12px] font-medium text-ink-2">Comments
        <textarea name="comment" rows={4} maxLength={2000} className="rounded-ui border border-line px-3 py-2 font-normal" />
      </label>
      {state && !state.ok ? <p role="alert" className="text-sm text-bad">{state.message}</p> : null}
      <button type="submit" disabled={pending} className="min-h-[42px] self-start rounded-ui bg-ink px-5 text-sm font-semibold text-white disabled:opacity-60">{pending ? "Sending…" : "Submit decision"}</button>
    </form>
  );
}
