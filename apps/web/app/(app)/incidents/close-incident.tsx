"use client";
import { useAsk } from "@/components/ask";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { closeIncident } from "./actions";

export function CloseIncident({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [dialog, ask] = useAsk();
  return <>{dialog}<Button disabled={pending} onClick={async () => { const c = await ask({ title: "Close incident", input: { label: "Corrective action taken", minLength: 5, multiline: true }, confirmLabel: "Close incident" }); if (typeof c === "string") start(async () => { await closeIncident({ id, correctiveAction: c }); router.refresh(); }); }}>Close</Button></>;
}
