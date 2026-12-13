// Changing agents and goals by asking (docs/department-pages.md, slice 6): what a change card shows and
// which of its buttons are live. Pure: no database, no network, so `npm run check:dept` can test it.
//
// A card comes from a change the head filed with its File a proposal tool: a change to an agent in its
// department (when it runs, budget, job, good result, reads, cost cap) or a goal change. It is words until
// the owner's Approve. A change that makes a new version then shows Try it and, after a clean try, Go live,
// like the agent sheet.
import type { Days } from "@/core/flow-rules";
import type { ProposalPlan } from "@/core/proposal-rules";
import { hireWhenWords } from "@/dashboard/hire-rules";

type AgentChange = Extract<ProposalPlan, { kind: "change_agent" }>;

/** One line on the card: what changes, from what (null when there is nothing to compare, like a new goal) to what. */
export interface ChangeRow { k: string; from: string | null; to: string }

/** What the agent is now, for the Now side of each line. */
export interface AgentNow { days: Days | null; time: string | null; budget: number; job: string; goodResult: string; tools: string[]; costCap: number }

const dollars = (n: number) => `$${n.toFixed(2)}`;
const cut = (s: string, n = 160) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The lines of an agent change: each thing it changes, Now → New. Without `now`, only the New side. */
export function changeRows(p: AgentChange, labelOf: (id: string) => string, now: AgentNow | null = null): ChangeRow[] {
  const rows: ChangeRow[] = [];
  if (p.when) rows.push({ k: "When", from: now ? hireWhenWords(now.days, now.time) : null, to: hireWhenWords(p.when.days, p.when.time) });
  if (p.budget != null) rows.push({ k: "Daily budget", from: now ? dollars(now.budget) : null, to: dollars(p.budget) });
  if (p.job) rows.push({ k: "Job", from: now ? cut(now.job) : null, to: cut(p.job, 400) });
  if (p.goodResult) rows.push({ k: "Good result", from: now?.goodResult ? cut(now.goodResult) : null, to: cut(p.goodResult, 400) });
  if (p.add.length || p.drop.length) {
    const words = [...p.add.map((t) => `+ ${labelOf(t)}`), ...p.drop.map((t) => `− ${labelOf(t)}`)].join(", ");
    rows.push({ k: "Reads", from: null, to: words });
  }
  if (p.costCap != null) rows.push({ k: "Cost cap a run", from: now ? dollars(now.costCap) : null, to: dollars(p.costCap) });
  return rows;
}

/** Card 370: where an agent sits, as a move card shows it. Null parts read as none. */
export interface Place { dept: string | null; seat: string | null; boss: string | null }

/** What the goal is now, for the Now side. */
export interface GoalNow { title: string; measure: string | null; target: number | null; dueOn: string | null; state: string }
