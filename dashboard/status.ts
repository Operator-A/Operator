// Agent and run status in plain words, as the design names them.
import { isLiveRun } from "@/core/long-run-rules";
import type { CrewMember } from "./crew";
import type { AgentRow, Run, RunStatus } from "./data";
import { claudeRunning } from "@/core/routine-rules";

export interface Look { label: string; dot: string; bg: string; fg: string; pulse?: boolean }

export const RUN_LOOK: Record<RunStatus, Look> = {
  running: { label: "Running", dot: "var(--acc)", bg: "var(--acc-soft)", fg: "var(--acc-ink)", pulse: true },
  ok: { label: "OK", dot: "var(--mint)", bg: "var(--mint-soft)", fg: "var(--mint-ink)" },
  skipped: { label: "Skipped", dot: "var(--mut2)", bg: "var(--soft)", fg: "var(--ink2)" },
  failed: { label: "Failed", dot: "var(--red)", bg: "var(--red-soft)", fg: "var(--red-ink)" },
};

/** A run whose Claude session is still going (2026-11-27): the row says ok, but no result has come back yet. */
export const CLAUDE_LOOK: Look = { label: "Running in Claude", dot: "var(--acc)", bg: "var(--acc-soft)", fg: "var(--acc-ink)", pulse: true };
export const inClaude = (r: Pick<Run, "claude_fired_at" | "claude_finished_at">, now = Date.now()) => claudeRunning({ fired_at: r.claude_fired_at, finished_at: r.claude_finished_at }, now);
/** How a run looks: its status, or running in Claude while its session hasn't posted a result. */
export const runLook = (r: Run, now = Date.now()): Look => (inClaude(r, now) ? CLAUDE_LOOK : RUN_LOOK[r.status]);

export type AgentState = "missing" | "running" | "paused" | "over" | "manual" | "active";

/** A run row stuck at "running" past the function limit (5 min) died without finishing. */
/** Running and inside its window: 6 minutes, or 35 for a long run that hopped (core/long-run-rules.ts). */
export const isLive = (r: Run, now = Date.now()) => isLiveRun(r, now);

export function stateOf(a: CrewMember, row: AgentRow | undefined, runs: Run[], spent: number): AgentState {
  if (!row) return "missing";
  if (runs.some((r) => r.agent_id === a.id && isLive(r))) return "running";
  if (!row.enabled) return "paused";
  if (spent >= row.daily_budget_usd) return "over";
  if (!a.schedule || a.schedule.kind === "manual") return "manual";
  return "active";
}

export const STATE_LOOK: Record<AgentState, Look> = {
  missing: { label: "Not in the database", dot: "var(--red)", bg: "var(--red-soft)", fg: "var(--red-ink)" },
  running: { label: "Working now", dot: "var(--acc)", bg: "var(--acc-soft)", fg: "var(--acc-ink)", pulse: true },
  paused: { label: "Off duty", dot: "var(--mut)", bg: "var(--soft)", fg: "var(--ink2)" },
  over: { label: "Budget reached today", dot: "var(--red)", bg: "var(--red-soft)", fg: "var(--red-ink)" },
  manual: { label: "On call", dot: "var(--ink2)", bg: "var(--soft)", fg: "var(--ink)" },
  active: { label: "On shift", dot: "var(--mint)", bg: "var(--mint-soft)", fg: "var(--mint-ink)" },
};

/** How a state looks. While the org is off (docs/org-schedule.md) an agent off duty says so. */
export const stateLook = (st: AgentState, orgOn: boolean): Look => (st === "paused" && !orgOn ? { ...STATE_LOOK.paused, label: "Off: the org is off" } : STATE_LOOK[st]);

/** One sentence on what the two switches add up to. */
export function combined(a: CrewMember, row: AgentRow | undefined) {
  const manual = !a.schedule || a.schedule.kind === "manual";
  if (!row?.enabled) return manual ? "Off duty: anything you start is skipped and logged at $0." : "Off duty: scheduled runs are skipped and logged at $0.";
  return manual ? "On call: runs only when you press Run." : "On the crew: runs on schedule while the org is on, and whenever you press Run.";
}
