// A department pack's agents as the app shows them (the new-agent sheet, the org chart, check:new-agent): each one's
// job, tools, schedule and estimated cost, worked out in code from the pack (core/cost-rules.ts). Pure.
import { dayRuns, type Chain } from "@/core/flow-rules";
import type { DepartmentPack } from "@/core/pack-rules";
import type { MonthCost } from "@/core/cost-rules";

export interface CompanyAgent {
  id: string;
  name: string;
  role: string;
  /** The template's mandate: the specific job it does. */
  job: string;
  /** Labels of the tools it uses, from the tool list in code. */
  tools: string[];
  /** Heads the department: its seat has no parent. */
  head: boolean;
  /** Runs a month on the template's schedule (DAY_RUNS), 0 by hand. */
  runsPerMonth: number;
  cost: MonthCost;
}

/** Runs a month for one agent on a template's routines: its first scheduled chain, the step's own days first. By hand only is 0. */
export function runsFor(id: string, chains: readonly unknown[], manualOnly: boolean): number {
  if (manualOnly) return 0;
  for (const raw of chains) {
    const c = raw as Chain;
    if (c.start?.type !== "schedule") continue;
    const step = c.steps.find((s) => s.agent === id);
    if (step) return dayRuns(step.days ?? c.start.days);
  }
  return 0;
}

/** One template's agents, heads first, in seat order. */
export function agentsOf(t: DepartmentPack, o: { toolLabel: (id: string) => string; costOf: (template: DepartmentPack, agentId: string, runsPerMonth: number) => MonthCost }): CompanyAgent[] {
  const specs = t.specs as Record<string, { mandate?: string; tools?: string[] }>;
  return t.seats.filter((s) => s.holder === "agent" && s.agent).map((s) => {
    const a = t.agents.find((x) => x.id === s.agent)!;
    const runs = runsFor(a.id, t.chains, a.manual_only);
    return {
      id: a.id, name: a.name, role: a.role || s.title,
      job: specs[a.id]?.mandate?.trim() || s.sub || s.title,
      tools: [...new Set((specs[a.id]?.tools ?? []).map(o.toolLabel))],
      head: s.parent == null, runsPerMonth: runs,
      cost: o.costOf(t, a.id, runs),
    };
  }).sort((x, y) => Number(y.head) - Number(x.head));
}
