// Department pages (docs/department-pages.md): which tab is open, what needs the owner in each
// department, and who works there. Pure: no database, no network, so `npm run check:dept` can test it.
import { deptAgentIds, headOf, type Org } from "@/core/org-rules";

/**
 * The tabs a department page has. Overview comes first and opens by default (overview slice 1, in place of Chat,
 * which moved behind the Ask button); Chains is chains slice 1 (card 430).
 */
export const DEPT_TABS = ["overview", "agents", "goals", "chains", "approvals"] as const;
export type DeptTab = (typeof DEPT_TABS)[number];

/** The tab's address: Overview is the page itself. */
export const tabHref = (deptId: string, t: DeptTab) => (t === "overview" ? `/dept/${deptId}` : `/dept/${deptId}?tab=${t}`);
/**
 * The head's chat: the department's Ask page ("Pages instead of drawers" slice 3). `t` is the tab Back returns to;
 * `say` is typed into the box.
 */
export const askHref = (deptId: string, t: DeptTab = "overview", say?: string | null) => {
  const q = [t === "overview" ? null : `from=${t}`, say ? `say=${encodeURIComponent(say)}` : null].filter(Boolean);
  return `/dept/${encodeURIComponent(deptId)}/ask${q.length ? `?${q.join("&")}` : ""}`;
};
/**
 * The goal form (goals from connector numbers slice 2), in place of asking in the chat: a new goal for the department, or
 * an edit of one. `from` is a head's goal proposal the form opens filled in.
 */
export const newGoalHref = (deptId: string, from?: string | null) => `/dept/${encodeURIComponent(deptId)}/goals/new${from ? `?from=${encodeURIComponent(from)}` : ""}`;
export const editGoalHref = (goalId: string, from?: string | null) => `/goals/${encodeURIComponent(goalId)}/edit${from ? `?from=${encodeURIComponent(from)}` : ""}`;
/** A goal's own page. */
export const goalPageHref = (goalId: string) => `/goals/${encodeURIComponent(goalId)}`;

/** Agents seated in a department, its head first, then down the chart (core/org-rules.ts). */
export { deptAgentIds };

/** The head's agent id, or null when the head seat is open or held by the owner. */
export function headAgentId(org: Org, deptId: string): string | null {
  const h = headOf(org, deptId);
  return h?.holder === "agent" ? h.agentId : null;
}


/** Each department's colour, by its place on the chart (the Crew canvas uses the same list). */
export const DEPT_HUES = ["#AEB8FF", "#FFC9B8", "#BFEFDD", "#F5D98A", "#F6B8C9"] as const;
export const deptHue = (index: number) => DEPT_HUES[((index % DEPT_HUES.length) + DEPT_HUES.length) % DEPT_HUES.length];
