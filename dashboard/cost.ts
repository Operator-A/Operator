import "server-only";
// What an agent costs, for the Control Room (card 155): the rules in core/cost-rules.ts fed with the
// price list and the business's billing. Every screen that shows a cost reads it from here.
import { estimateRun, runCost, type Effort, type RealCost, type RunCost } from "@/core/cost-rules";
import { modelDef } from "@/integrations/models";

/** The parts of a spec the estimate reads, as saved (unknown fields fall back to safe defaults). */
export interface CostSpec { model: string; effort?: string; tools: readonly string[]; maxSteps?: number; maxCostUsd?: number }

const effortOf = (e: unknown): Effort => (e === "low" || e === "high" ? e : "medium");

/** One run's estimate from the model's price, or null for a model with no price. */
export function estimateOf(s: CostSpec): number | null {
  const m = modelDef(s.model);
  return estimateRun({ effort: effortOf(s.effort), tools: s.tools, limits: { maxSteps: s.maxSteps ?? 12, maxCostUsd: s.maxCostUsd ?? Infinity } }, m ? { in: m.in, out: m.out } : null);
}

/** A run's cost: real runs when there are enough, else the estimate. */
export const runCostOf = (s: CostSpec, real: RealCost | null): RunCost => runCost(real, estimateOf(s));
