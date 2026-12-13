import "server-only";
// The business's own numbers (core/goal-number-rules.ts), from the servers it added, as code last found them in a tool's reply. A model never supplies a number here. Goals and their daily readings were
// removed in jobs slice 2 (decided 2026-12-13); Settings' cost of goods picks from these.
import type { MeasureDef } from "@/core/goal-rules";
import { numberDefs, type NumberSource } from "@/core/goal-number-rules";
import { ownNumberSources } from "@/core/tools/custom";

/** The business's own numbers, as measures. Empty when none, or when they can't be listed. */
export async function ownMeasures(): Promise<{ sources: NumberSource[]; defs: ReturnType<typeof numberDefs> }> {
  // the servers you added, from what code saved (built-in connectors' numbers went with goals: cost of goods reads only these)
  const sources = await ownNumberSources().catch(() => []);
  return { sources, defs: numberDefs(sources) };
}

/** The own numbers' definitions (the servers you added), for a picker such as Settings' cost of goods. */
export async function ownMeasureDefs(): Promise<MeasureDef[]> {
  return (await ownMeasures()).defs;
}
