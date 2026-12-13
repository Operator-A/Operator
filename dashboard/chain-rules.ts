// Chains where they live (chains slice 1, card 430): which chains a department page's Chains tab, an agent's sheet
// and Settings > Schedule list, the words between steps, and a new chain. Pure: no database, no network, so
// `npm run check:chains` tests it. The chains themselves, their checks and how they run are core/flow-rules.ts.
import { chainOwner, dayWords, MAX_STEPS, type Chain, type Days, type Start, type Step } from "@/core/flow-rules";
import { eventStartWords } from "@/core/event-rules";
import { t12 } from "./format";

/** Where a chain belongs: the company, or a department (its own, or one of its agents'). */
export type Place = { kind: "company" } | { kind: "dept"; dept: string; via: "dept" | "agent"; agent?: string };

/** A chain's place, from its owner and which department each agent sits in (`deptOf`). */
export function placeOf(c: Chain, deptOf: Readonly<Record<string, string | null>>): Place {
  const o = chainOwner(c);
  if (!o) return { kind: "company" };
  if ("dept" in o) return { kind: "dept", dept: o.dept, via: "dept" };
  const d = deptOf[o.agent];
  return d ? { kind: "dept", dept: d, via: "agent", agent: o.agent } : { kind: "company" };
}

const DAY_SHORT: Partial<Record<string, string>> = { daily: "Every day", weekdays: "Weekdays", mondays: "Mondays" };
const daysLabel = (d: Days) => DAY_SHORT[d] ?? dayWords(d).replace(/^on /, "").replace(/^./, (m) => m.toUpperCase());

/** How a start reads on its card and in the list: "Mondays at 7:00 AM", "When a new order comes in", "After Weekly post finishes". */
export function startWords(s: Start, names: { chain: (key: string) => string; tool: (id: string) => string }): string {
  if (s.type === "schedule") return `${daysLabel(s.days)} at ${t12(s.time)}`;
  if (s.type === "button") return "When you press Run chain";
  if (s.type === "event") return eventStartWords(s);
  if (s.type === "after") return `After ${names.chain(s.chain)} finishes${s.when === "any" ? ", either way" : ""}`;
  return `When you ${s.decision === "any" ? "decide" : s.decision} ${names.tool(s.tool)}`;
}

/** The line between two steps, as the lane shows it: "passes its result if it worked", "then, if it failed". */
export function linkWords(next: Step): string {
  const w = next.when ?? "ok";
  const how = w === "ok" ? " if it worked" : w === "failed" ? " if it failed" : "";
  const extra = [next.check ? `${next.check.metric} ${next.check.op} ${next.check.value}` : "", next.days ? dayWords(next.days) : "", next.notBefore ? `not before ${t12(next.notBefore)}` : ""].filter(Boolean);
  return `${next.passAlong ? "passes its result" : "then"}${how}${extra.length ? ` · ${extra.join(" · ")}` : ""}`;
}

/** Whether one more step fits. */
export const roomFor = (c: Chain) => c.steps.length < MAX_STEPS;

/** The department page's Chains tab with a chain open; Settings > Schedule for a company chain. */
export function chainHref(c: Chain, deptOf: Readonly<Record<string, string | null>>): string {
  const p = placeOf(c, deptOf);
  return p.kind === "dept" ? `/dept/${encodeURIComponent(p.dept)}?tab=chains&chain=${encodeURIComponent(c.key)}` : `/settings/schedule?chain=${encodeURIComponent(c.key)}#chains`;
}
