import "server-only";
// Goals as the Control Room draws them (docs/company-mode.md, slice 2): plain data for
// components/goals.tsx, built from core/goals.ts. Every number and status comes from code.
import { markOfCustom, markOfServer, type MarkData } from "@/core/connection-marks";
import { MAX_GOALS_PER_DEPT } from "@/core/goal-rules";
import type { GoalForm } from "@/core/goal-form";
import type { GoalFormView } from "@/dashboard/components/goalForm";
import { agentNames, type Org } from "@/core/org";
import { goalShape, measureOf, STATUS_WORDS, type GoalStatus, type MeasureDef } from "@/core/goal-rules";
import { goalsNow, listGoals, ownMeasureDefs, ownerOf, type GoalNow } from "@/core/goals";
import { keptDefs } from "@/core/goal-number-rules";
import type { Detail } from "@/core/measures";

export interface GoalView {
  id: string; deptId: string; deptName: string; title: string;
  status: GoalStatus; statusLabel: string;
  line: string; pace: string | null; pct: number | null;
  measure: string | null; how: string | null; needs: string | null;
  /** The mark of the server its measure reads (connection icons slice 3). */
  source: MarkData | null;
  target: number | null; dueOn: string | null; paused: boolean;
  /** Which way is better: down for a level to stay at or below (a ceiling), else up. */
  better: "up" | "down";
  owner: string; setOn: string;
  detail: Detail;
}

export function goalView(n: GoalNow, org: Org, names: Record<string, string>, own: readonly MeasureDef[] = []): GoalView {
  const g = n.goal, m = measureOf(g.measure, own), o = ownerOf(org, g.department_id);
  return {
    id: g.id, deptId: g.department_id, deptName: org.departments.find((d) => d.id === g.department_id)?.name ?? g.department_id, title: g.title,
    status: n.progress.status, statusLabel: STATUS_WORDS[n.progress.status], line: n.progress.line, pace: n.progress.pace, pct: n.progress.pct,
    measure: m?.label ?? null, how: m?.how ?? null, needs: m && !m.available ? m.needs ?? null : null,
    source: m?.source ? markOfServer(m.source) : null,
    target: g.target, dueOn: g.due_on, paused: g.state === "paused",
    better: m && goalShape(g, m) === "ceiling" ? "down" : "up",
    owner: o.agentId ? `${names[o.agentId] ?? o.agentId}, ${o.label}` : o.label, setOn: g.created_at,
    detail: n.detail,
  };
}

/** Every active and paused goal with where it stands, by department id. Null when the goals table isn't there. */
export async function goalsByDept(org: Org | null): Promise<Record<string, GoalView[]> | null> {
  if (!org) return {};
  // two rounds, not four (card 302, docs/speed.md): the goals, the measures and the heads' names together, then where each goal stands
  const heads = org.departments.map((d) => ownerOf(org, d.id).agentId).filter((x): x is string => !!x);
  const ownP = ownMeasureDefs();
  ownP.catch(() => {}); // awaited below only when there are goals, as before
  const [goals, names] = await Promise.all([listGoals(), agentNames(heads).catch(() => ({} as Record<string, string>))]);
  if (goals == null) return null;
  const [now, own] = await Promise.all([goalsNow(goals), ownP]);
  const out: Record<string, GoalView[]> = {};
  const defs = [...own, ...keptDefs(goals, own)];
  for (const n of now) (out[n.goal.department_id] ??= []).push(goalView(n, org, names, defs));
  return out;
}

/** The goal form's data as its client component draws it: marks worked out here, the cap said in words. */
export function goalFormView(f: GoalForm, today: string, editing: boolean, cancelHref: string): GoalFormView {
  return {
    deptName: f.deptName, head: f.head, start: f.start, today, editing, cancelHref,
    full: !editing && f.open >= MAX_GOALS_PER_DEPT ? `${f.deptName} has ${MAX_GOALS_PER_DEPT} goals, the most a department holds. Mark one done or remove it first.` : null,
    groups: f.groups.map((g) => ({ ...g, mark: !g.mark ? null : "server" in g.mark ? markOfServer(g.mark.server) : markOfCustom(g.mark.custom, g.mark.url) })),
  };
}
