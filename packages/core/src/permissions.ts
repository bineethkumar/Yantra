/**
 * Permissions are data, not code: each company defines roles as a map of
 * permission key → level. One list replaces the NCM portal's 25 boolean
 * columns that had to be kept in sync across six files.
 *
 * The database enforces the same keys (see has_permission() in the tenant
 * schema), so hiding a button is never the only protection.
 */
export const MODULES = [
  "bids",
  "estimates",
  "jobs",
  "change_orders",
  "submittals",
  "billing",
  "invoices",
  "payments",
  "materials",
  "inventory",
  "production",
  "deliveries",
  "daily_reports",
  "time",
  "time_off",
  "chat",
  "documents",
  "assignments",
  "incidents",
  "settings",
  "users",
  "audit",
] as const;
export type ModuleKey = (typeof MODULES)[number];

export const LEVELS = ["none", "view", "edit", "approve", "admin"] as const;
export type Level = (typeof LEVELS)[number];

/** Extra, cross-cutting flags. */
export const FLAGS = ["see_costs", "see_all_time", "run_payroll", "manage_branding"] as const;
export type Flag = (typeof FLAGS)[number];

export interface RoleDefinition {
  key: string;
  name: string;
  levels: Partial<Record<ModuleKey, Level>>;
  flags: Partial<Record<Flag, boolean>>;
  /** Roles that must use two-step sign-in. Owners and admins always do. */
  requireMfa: boolean;
}

export function levelRank(level: Level | undefined): number {
  return LEVELS.indexOf(level ?? "none");
}

export function can(role: RoleDefinition | null | undefined, module: ModuleKey, needed: Level): boolean {
  if (!role) return false;
  return levelRank(role.levels[module]) >= levelRank(needed);
}

export function hasFlag(role: RoleDefinition | null | undefined, flag: Flag): boolean {
  return Boolean(role?.flags[flag]);
}

const all = (level: Level): Record<ModuleKey, Level> =>
  Object.fromEntries(MODULES.map((m) => [m, level])) as Record<ModuleKey, Level>;

/** Starting templates. Companies copy and edit these in Settings → Roles. */
export const ROLE_TEMPLATES: RoleDefinition[] = [
  { key: "owner", name: "Owner", levels: all("admin"), flags: { see_costs: true, see_all_time: true, run_payroll: true, manage_branding: true }, requireMfa: true },
  { key: "admin", name: "Admin", levels: all("admin"), flags: { see_costs: true, see_all_time: true, run_payroll: true, manage_branding: true }, requireMfa: true },
  {
    key: "estimator",
    name: "Estimator",
    levels: { bids: "edit", estimates: "edit", jobs: "view", change_orders: "edit", submittals: "view", chat: "edit", documents: "edit", time: "edit", time_off: "edit", assignments: "edit" },
    flags: { see_costs: true },
    requireMfa: true,
  },
  {
    key: "project_manager",
    name: "Project manager",
    levels: { bids: "view", estimates: "view", jobs: "edit", change_orders: "approve", submittals: "approve", billing: "edit", invoices: "edit", materials: "approve", production: "edit", deliveries: "edit", daily_reports: "approve", time: "view", time_off: "edit", chat: "edit", documents: "edit", assignments: "edit", incidents: "edit" },
    flags: { see_costs: true },
    requireMfa: true,
  },
  {
    key: "office_accounting",
    name: "Office accounting",
    levels: { jobs: "view", billing: "approve", invoices: "approve", payments: "approve", time: "approve", time_off: "approve", chat: "edit", documents: "edit" },
    flags: { see_costs: true, see_all_time: true, run_payroll: true },
    requireMfa: true,
  },
  {
    key: "shop",
    name: "Shop employee",
    levels: { jobs: "view", production: "view", materials: "edit", inventory: "edit", time: "edit", time_off: "edit", chat: "edit", daily_reports: "view" },
    flags: {},
    requireMfa: false,
  },
  {
    key: "install_crew",
    name: "Install crew",
    levels: { jobs: "view", materials: "edit", deliveries: "view", daily_reports: "edit", time: "edit", time_off: "edit", chat: "edit", incidents: "edit" },
    flags: {},
    requireMfa: false,
  },
];

/**
 * Two-step sign-in is required when the role says so, and always for anyone
 * who can see costs, run payroll, approve money or manage users.
 */
export function mfaRequired(role: RoleDefinition): boolean {
  if (role.requireMfa) return true;
  if (role.flags.see_costs || role.flags.run_payroll) return true;
  return (["billing", "invoices", "payments", "users", "settings"] as ModuleKey[]).some((m) => can(role, m, "approve"));
}
