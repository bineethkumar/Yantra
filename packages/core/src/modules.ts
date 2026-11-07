/**
 * The module catalog: what a company can switch on, what each needs, and which
 * plan includes it. The sidebar, routes and database policies all read this.
 */
export type Plan = "starter" | "pro" | "enterprise";

export interface ModuleDef {
  key: string;
  name: string;
  description: string;
  group: "Sales" | "Jobs" | "Money" | "Field" | "People" | "Workspace";
  minPlan: Plan;
  addOn?: boolean;
  requires?: string[];
  href: string;
}

export const MODULE_CATALOG: ModuleDef[] = [
  { key: "bids", name: "Bids", description: "Bid invites, due dates, win and loss", group: "Sales", minPlan: "starter", href: "/bids" },
  { key: "estimates", name: "Proposals and estimates", description: "Priced proposals with live estimate preview", group: "Sales", minPlan: "starter", requires: ["bids"], href: "/bids" },
  { key: "jobs", name: "Jobs", description: "One job number from award to closeout", group: "Jobs", minPlan: "pro", href: "/jobs" },
  { key: "change_orders", name: "Change orders", description: "Priced, sent and approved change orders", group: "Jobs", minPlan: "pro", requires: ["jobs"], href: "/jobs" },
  { key: "submittals", name: "Submittals", description: "Sample labels with QR approval", group: "Jobs", minPlan: "pro", requires: ["jobs"], href: "/jobs" },
  { key: "production", name: "Production", description: "Weekly shop board and cutlists", group: "Jobs", minPlan: "pro", addOn: true, requires: ["jobs"], href: "/production" },
  { key: "billing", name: "Billing and AIA pay apps", description: "Schedule of values, G702/G703, retainage", group: "Money", minPlan: "pro", requires: ["jobs", "invoices"], href: "/billing" },
  { key: "invoices", name: "Invoices", description: "Flexible splits, online payment, QuickBooks sync", group: "Money", minPlan: "pro", requires: ["jobs"], href: "/invoices" },
  { key: "materials", name: "Materials", description: "Requests, approvals, orders and deliveries", group: "Field", minPlan: "pro", requires: ["jobs"], href: "/materials" },
  { key: "inventory", name: "Inventory", description: "Stock levels, QR labels, scan station", group: "Field", minPlan: "pro", addOn: true, href: "/materials" },
  { key: "deliveries", name: "Delivery tickets", description: "Load, deliver and sign at the site", group: "Field", minPlan: "pro", addOn: true, requires: ["jobs"], href: "/jobs" },
  { key: "daily_reports", name: "Daily reports", description: "Crew, hours and photos from the site", group: "Field", minPlan: "pro", requires: ["jobs"], href: "/jobs" },
  { key: "time", name: "Time clock", description: "GPS, selfie check, breaks, payroll export", group: "People", minPlan: "starter", href: "/time" },
  { key: "time_off", name: "Time off", description: "Requests and approvals", group: "People", minPlan: "starter", href: "/time" },
  { key: "chat", name: "Chat", description: "Job rooms, direct messages, approval cards", group: "Workspace", minPlan: "starter", href: "/chat" },
  { key: "documents", name: "Documents", description: "Files with versions and expiry tracking", group: "Workspace", minPlan: "starter", href: "/documents" },
  { key: "assignments", name: "Assignments", description: "Tasks with reminders", group: "Workspace", minPlan: "starter", href: "/assignments" },
  { key: "incidents", name: "Incident reports", description: "Safety incidents and corrective actions", group: "Field", minPlan: "pro", href: "/incidents" },
];

const PLAN_RANK: Record<Plan, number> = { starter: 0, pro: 1, enterprise: 2 };

export function planIncludes(plan: Plan, mod: ModuleDef): boolean {
  return PLAN_RANK[plan] >= PLAN_RANK[mod.minPlan];
}

/** Turning a module on also turns on what it requires; off turns off what depends on it. */
export function setModule(enabled: ReadonlySet<string>, key: string, on: boolean): Set<string> {
  const next = new Set(enabled);
  const byKey = new Map(MODULE_CATALOG.map((m) => [m.key, m]));
  if (on) {
    const stack = [key];
    while (stack.length) {
      const k = stack.pop()!;
      if (next.has(k)) continue;
      next.add(k);
      for (const r of byKey.get(k)?.requires ?? []) stack.push(r);
    }
  } else {
    const stack = [key];
    while (stack.length) {
      const k = stack.pop()!;
      if (!next.delete(k)) continue;
      for (const m of MODULE_CATALOG) if (m.requires?.includes(k)) stack.push(m.key);
    }
  }
  return next;
}
