"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { closeIncident } from "./actions";

export function CloseIncident({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return <Button disabled={pending} onClick={() => { const c = window.prompt("Corrective action taken:"); if (c) start(async () => { await closeIncident({ id, correctiveAction: c }); router.refresh(); }); }}>Close</Button>;
}
