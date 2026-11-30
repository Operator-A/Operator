// The first run (docs/setup.md, task-first onboarding slice 3, decided 2026-11-30): after the picks are installed,
// the founder picks which agent goes first, from those whose tools are connected. Code works out which can run and
// checks the tap; the model never chooses. Pure, so check:first-job can test it.
import { NEED_TILE, TOOL_TILES, type ToolTileId } from "@/core/tools-step-rules";

/** One picked task on First run (and on the Company page's first-run card until one has run). */
export interface FirstRunRow {
  task: string;
  agentId: string;
  name: string;
  /** The task's title, and its department and what comes back. */
  title: string;
  dept: string;
  back: string;
  /** Its first playbook's steps can all run now, and it has one waiting for approval. */
  ready: boolean;
  /** The tiles its first playbook waits on, in tile order. */
  waitsOn: ToolTileId[];
  /** The proposed playbook's step tools, in order (empty when there is none). */
  steps: string[];
}

/**
 * The steps of a playbook that can run now (indices): every tile the step's tool needs is connected. A step needing
 * only the app's own data, or nothing, always can. A first playbook is approved with only these (card 189).
 */
export function runnableSteps(stepTools: readonly string[], needsOf: (toolId: string) => readonly string[], connected: ReadonlySet<ToolTileId>): number[] {
  return stepTools.flatMap((id, i) => (missingTiles([id], needsOf, connected).length ? [] : [i]));
}

/** The tiles a list of tools needs that aren't connected, in tile order. */
export function missingTiles(tools: readonly string[], needsOf: (toolId: string) => readonly string[], connected: ReadonlySet<ToolTileId>): ToolTileId[] {
  const want = new Set(tools.flatMap((id) => needsOf(id).map((n) => NEED_TILE[n]).filter(Boolean)));
  return TOOL_TILES.map((x) => x.id).filter((id) => want.has(id) && !connected.has(id));
}

/**
 * The picked tasks in pick order, each with whether its agent can go first: it is installed, has a proposed playbook,
 * and every step of it can run with what's connected. `pending` is each agent's newest proposed playbook as step tools.
 */
export function firstRunRows(
  picked: readonly { task: string; agent: string }[],
  o: {
    taskOf: (id: string) => { title: string; back: string; dept: string } | null;
    agents: Readonly<Record<string, { name: string }>>;
    pending: ReadonlyMap<string, readonly string[]>;
    needsOf: (toolId: string) => readonly string[];
    connected: ReadonlySet<ToolTileId>;
  },
): FirstRunRow[] {
  return picked.flatMap((p) => {
    const t = o.taskOf(p.task), a = o.agents[p.agent];
    if (!t || !a) return [];
    const steps = [...(o.pending.get(p.agent) ?? [])];
    const waitsOn = missingTiles(steps, o.needsOf, o.connected);
    return [{ task: p.task, agentId: p.agent, name: a.name, title: t.title, dept: t.dept, back: t.back, ready: steps.length > 0 && !waitsOn.length, waitsOn, steps }];
  });
}

/** The tapped agent, checked against the rows worked out in code now. */
export function readFirstJobTap(agentId: unknown, s: { offer: boolean; firstJob: unknown }, rows: readonly FirstRunRow[]): { agentId: string } | { problem: string } {
  if (!s.offer) return { problem: "This business wasn’t set up with a first run. Approve playbooks on the agents’ pages instead." };
  if (s.firstJob) return { problem: "The first run already started." };
  const row = rows.find((r) => r.agentId === String(agentId ?? ""));
  if (!row) return { problem: "That agent isn’t one of your picks. Reload the page and tap again." };
  if (!row.ready) return { problem: `${row.name} waits on a tool: connect it first, or pick another.` };
  return { agentId: row.agentId };
}

/** The agent shown picked when First run opens: the first one that can run. */
export const firstReady = (rows: readonly FirstRunRow[]): string | null => rows.find((r) => r.ready)?.agentId ?? null;

/** How long the Company page keeps the first run's result up after its run ends. */
export const DONE_FOR_MS = 24 * 3600e3;

export interface JobRun { agent_id: string; trigger: string; started_at: string; ended_at: string | null; status: string }
export type FirstJobPhase<R extends JobRun = JobRun> =
  | { phase: "offer" }
  | { phase: "running"; run: R | null }
  | { phase: "done"; run: R }
  | null;

/**
 * What the Company page shows: the offer until the first run starts, then its run while it goes, then its result for a day.
 * Null for a business that wasn't offered one (never went through setup, or set up before the first run existed).
 */
export function firstJobPhase<R extends JobRun>(s: { offer: boolean; firstJob: { agentId: string; at: string } | null }, runs: readonly R[], now: number): FirstJobPhase<R> {
  if (!s.offer) return null;
  if (!s.firstJob) return { phase: "offer" };
  const since = Date.parse(s.firstJob.at) - 60e3;
  const run = runs.filter((r) => r.agent_id === s.firstJob!.agentId && r.trigger !== "preview" && Date.parse(r.started_at) >= since)
    .sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at))[0] ?? null;
  if (!run || run.status === "running") return now - Date.parse(s.firstJob.at) < DONE_FOR_MS ? { phase: "running", run } : null;
  const ended = Date.parse(run.ended_at ?? run.started_at);
  return now - ended < DONE_FOR_MS ? { phase: "done", run } : null;
}

/**
 * The chains the first run turns on: every chain with a step for one of `ids` (the first agent and Avery). Steps of
 * agents still off duty are skipped at $0 by withRun, so a shared chain like the morning one still reaches Avery when
 * its step runs on "any". A chain with none of them stays as it is.
 */
export function firstJobChains<C extends { key: string; on: boolean; steps: readonly { agent?: string }[] }>(chains: readonly C[], ids: readonly string[]): { chains: C[]; on: string[] } {
  const next = chains.map((c) => (c.on || !c.steps.some((s) => !!s.agent && ids.includes(s.agent)) ? c : { ...c, on: true }));
  return { chains: next, on: next.filter((c, i) => c.on && !chains[i].on).map((c) => c.key) };
}

/** "11 seconds", "2 minutes": how long the first run took, from its start and end. */
export function tookWords(startedAt: string, endedAt: string | null): string | null {
  if (!endedAt) return null;
  const s = Math.max(0, Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 1000));
  if (!Number.isFinite(s)) return null;
  if (s < 90) return `${s} second${s === 1 ? "" : "s"}`;
  const m = Math.round(s / 60);
  return `${m} minute${m === 1 ? "" : "s"}`;
}
