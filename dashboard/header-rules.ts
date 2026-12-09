// The top bar (docs/department-pages.md, slice 9): one working pill in place of an icon per agent, the
// bell (a link to the Inbox since inbox slice 1), and your initial's menu. Which runs are live and where each opens. Pure: no database, no network, so `npm run check:header` can test it.
import { QUICK_LIVE_MS, isLiveRun } from "../core/long-run-rules";
import { seatOf, type Org } from "@/core/org-rules";
import { deptHue, tabHref } from "./dept-rules";
import { agentHref } from "./agent-page-rules";

/** What the pill says: "2 working" while runs are live, "All quiet" otherwise. */
export const workingWord = (n: number) => (n > 0 ? `${n} working` : "All quiet");

/** A run as the top bar needs it (the floor's Run has more). */
export interface LiveRunIn { id: string; agent_id: string; status: string; started_at: string; hops?: number | null }
export interface LiveRow { id: string; name: string; role: string; dept: string | null; hue: string | null; mins: number; href: string }

/** A run counts as working while it says running and started under 6 minutes ago, or 35 for a long run that hopped (the same rule as isLive). */
export const LIVE_MS = QUICK_LIVE_MS;

/**
 * Each live run, newest first: who, their department and its colour, how many minutes in, and where it
 * opens: the department's chat (where the run posts its checklist), or the agent's sheet when it has no department.
 */
export function liveRows(runs: readonly LiveRunIn[], byId: Record<string, { name: string; role: string } | undefined>, org: Org | null, now: number): LiveRow[] {
  return runs
    .filter((r) => isLiveRun(r, now) && byId[r.agent_id])
    .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))
    .map((r) => {
      const a = byId[r.agent_id]!;
      const deptId = org ? seatOf(org, r.agent_id)?.departmentId ?? null : null;
      const i = deptId && org ? org.departments.findIndex((d) => d.id === deptId) : -1;
      const dept = i >= 0 ? org!.departments[i] : null;
      return {
        id: r.id, name: a.name, role: a.role, dept: dept?.name ?? null, hue: dept ? deptHue(i) : null,
        mins: Math.max(0, Math.floor((now - Date.parse(r.started_at)) / 6e4)),
        href: dept ? tabHref(dept.id, "overview") : agentHref(r.agent_id),
      };
    });
}

/** "just now", "3 min", "1 hr". */
export const minsWord = (m: number) => (m < 1 ? "just now" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr`);
