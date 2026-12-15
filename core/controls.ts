import { hostsManyBusinesses } from "@/core/admin-org";

/**
 * Controls that can spend money or wake an agent (real runs, back on the crew, budget changes). A deployment
 * that hosts many businesses (core/admin-org.ts) has them on unless DASHBOARD_CONTROLS says off (Nov 20: a hosted
 * founder can't set an env var, and budgets, caps and approval cards still hold every run); a self-hosted install
 * for one business keeps them off until it says on.
 */
export const controlsOn = () => controlsFrom(process.env.DASHBOARD_CONTROLS, hostsManyBusinesses());
export function controlsFrom(raw: string | undefined, manyBusinesses: boolean): boolean {
  const v = (raw ?? "").trim().toLowerCase();
  if (["on", "1", "true"].includes(v)) return true;
  if (["off", "0", "false"].includes(v)) return false;
  return manyBusinesses;
}
