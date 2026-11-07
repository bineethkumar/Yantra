import { MODULE_CATALOG, planIncludes } from "@yantra/core";
import { currentPlan } from "@/lib/plan";
import { requirePermission } from "@/lib/auth";
import { getCompany } from "@/lib/company";
import { PageHeader } from "@/components/ui";
import { SettingsNav } from "../settings-nav";
import { ModuleToggles } from "./module-toggles";

export const metadata = { title: "Modules" };

export default async function ModulesPage() {
  const user = await requirePermission("settings", "admin");
  const company = await getCompany();
  const plan = currentPlan();
  return (
    <>
      <PageHeader eyebrow="Settings" title="Modules" />
      <SettingsNav role={user.role} active="modules" />
      <p className="text-sm text-muted">Turn on only what your company uses. Turning a module off hides it and its data for everyone; nothing is deleted. Your plan: <strong className="capitalize text-ink">{plan}</strong>.</p>
      <ModuleToggles
        enabled={[...company.enabledModules]}
        modules={MODULE_CATALOG.map((m) => ({ key: m.key, name: m.name, description: m.description, group: m.group, requires: m.requires ?? [], addOn: Boolean(m.addOn), available: planIncludes(plan, m), minPlan: m.minPlan }))}
      />
    </>
  );
}
