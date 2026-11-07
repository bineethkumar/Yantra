"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { moveJobStage } from "./actions";

export function StageSelect({ jobId, stage, stages }: { jobId: string; stage: string; stages: { key: string; label: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <select aria-label="Move to stage" value={stage} disabled={pending} onChange={(e) => start(async () => { await moveJobStage({ jobId, stage: e.target.value }); router.refresh(); })}
      className="min-h-[32px] rounded-ui border border-line bg-white px-2 text-xs">
      {stages.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
    </select>
  );
}
