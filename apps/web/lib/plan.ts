import type { Plan } from "@yantra/core";

/** Set per company deployment by the provisioning script (control center owns the real plan). */
export function currentPlan(): Plan {
  const p = process.env.YANTRA_PLAN;
  return p === "starter" || p === "pro" || p === "enterprise" ? p : "pro";
}
