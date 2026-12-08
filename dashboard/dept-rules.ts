// Department pages (docs/department-pages.md): which tab is open, what needs the owner in each
// department, and who works there. Pure: no database, no network, so `npm run check:dept` can test it.
import { deptAgentIds, headOf, type Org } from "@/core/org-rules";

/**
 * The tabs a department page has. Overview comes first and opens by default (overview slice 1, in place of Chat,
 * which moved behind the Ask button); Chains is chains slice 1 (card 430).
 */
export const DEPT_TABS = ["overview", "agents", "goals", "chains", "approvals"] as const;
export type DeptTab = (typeof DEPT_TABS)[number];
export const TAB_LABEL: Record<DeptTab, string> = { overview: "Overview", agents: "Agents", goals: "Goals", chains: "Chains", approvals: "Approvals" };

/** The tab in the address, or Overview. */
export const deptTab = (raw: unknown): DeptTab => (DEPT_TABS as readonly string[]).includes(String(raw)) ? (raw as DeptTab) : "overview";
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
/** Whether an old address opened the Ask sheet (?ask, or words to type in, ?say=…); it now goes to the Ask page. */
export const asksOpen = (sp: { ask?: unknown; say?: unknown }) => sp.ask != null || (typeof sp.say === "string" && sp.say.length > 0);
/**
 * The goal form (goals from connector numbers slice 2), in place of asking in the chat: a new goal for the department, or
 * an edit of one. `from` is a head's goal proposal the form opens filled in.
 */
export const newGoalHref = (deptId: string, from?: string | null) => `/dept/${encodeURIComponent(deptId)}/goals/new${from ? `?from=${encodeURIComponent(from)}` : ""}`;
export const editGoalHref = (goalId: string, from?: string | null) => `/goals/${encodeURIComponent(goalId)}/edit${from ? `?from=${encodeURIComponent(from)}` : ""}`;
/** A goal's own page. */
export const goalPageHref = (goalId: string) => `/goals/${encodeURIComponent(goalId)}`;
/** The department's chat (its Ask page) with a hire typed in, ready to send: where every "hire an agent" link goes (slice 5). */
export const hireHref = (deptId: string, seat?: { title: string; sub?: string | null } | null) =>
  askHref(deptId, "overview", seat ? `Hire an agent for the ${seat.title} seat${seat.sub ? `: ${seat.sub}` : ""}.` : "I want to hire an agent to ");
/** The department's settings page ("Pages instead of drawers" slice 4); `t` is the tab Back returns to. */
export const settingsHref = (deptId: string, t: DeptTab = "overview") => `/dept/${encodeURIComponent(deptId)}/settings${t === "overview" ? "" : `?from=${t}`}`;
/** Export as a pack, on its own page (slice 4): the department, or one agent in it (Back then goes to the agent). */
export const exportHref = (deptId: string, agentId?: string | null) => `/dept/${encodeURIComponent(deptId)}/export${agentId ? `?agent=${encodeURIComponent(agentId)}` : ""}`;

/**
 * The red count on each department: approvals waiting on the owner, by the department stamped on
 * the card when it was made (the same field the Approvals page filters on, so the two always agree).
 * `none` is cards from no department; `gone` is cards from a department no longer on the chart.
 * Every waiting card is counted exactly once: the parts add up to the total.
 */
export function needsByDept(deptIds: readonly string[], approvalDepts: readonly (string | null)[]): { byDept: Record<string, number>; none: number; gone: number } {
  const byDept: Record<string, number> = Object.fromEntries(deptIds.map((d) => [d, 0]));
  let none = 0, gone = 0;
  for (const d of approvalDepts) {
    if (d == null) none++;
    else if (d in byDept) byDept[d]++;
    else gone++;
  }
  return { byDept, none, gone };
}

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
