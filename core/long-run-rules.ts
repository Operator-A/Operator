// Long runs (docs/desk.md, "Long runs"; agent desk slice 3), pure so `npm run check:long-runs` can test them.
// An agent's run length is Quick (its spec's own limits: 12 steps and $0.50 unless the owner picked lower, in
// 5 minutes) or Long (up to 80 steps and 30 minutes, with a cost cap the owner sets up to $5). A long run can't
// fit one 300-second function, so the runner saves its place before HOP_MS and a run_continue job picks it up
// through withRun again (on duty, budget and caps checked at every hop). Every limit here is a number in code.

export type RunLength = "quick" | "long";
export interface RunLengthSetting { length: RunLength; capUsd: number }

/** Long run limits in code (decided 2026-12-08): the owner picks the cost cap, never more than `cap.max`. */
export const LONG = {
  maxSteps: 80,
  maxMinutes: 30,
  cap: { default: 2, min: 0.5, max: 5 },
} as const;
/** A Quick run's time: one function's worth (every route stops at 300 seconds). */
export const QUICK_MINUTES = 5;
/**
 * How long one hop works before it saves its place: a model turn (up to about a minute and a half at 8,000
 * tokens) and its tool calls must still fit under the 300-second function limit after it.
 */
export const HOP_MS = 180_000;
/** The most hops one long run may take: 30 minutes in hops of HOP_MS, with room for slow kicks. */
export const MAX_HOPS = 12;
/** A saved place larger than this can't be carried to the next hop: the run wraps up instead. */
export const MAX_STATE_BYTES = 3_000_000;
/** A long run still "running" this long after it started lost its place (a hop never ran): marked failed. */
export const LOST_MS = (LONG.maxMinutes + 10) * 60_000;
/** A run that took at least one hop counts as live this long after it started (a quick one, 6 minutes). */
export const LONG_LIVE_MS = (LONG.maxMinutes + 5) * 60_000;
export const QUICK_LIVE_MS = 6 * 60_000;

export const DEFAULT_LENGTH: RunLengthSetting = { length: "quick", capUsd: LONG.cap.default };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The saved setting (agents.run_length), checked: anything malformed is Quick; a cap outside the limits is clamped. */
export function readRunLength(raw: unknown): RunLengthSetting {
  const r = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const length: RunLength = r.length === "long" ? "long" : "quick";
  const c = Number(r.capUsd);
  const capUsd = Number.isFinite(c) ? round2(Math.min(LONG.cap.max, Math.max(LONG.cap.min, c))) : LONG.cap.default;
  return { length, capUsd };
}

/** What the owner typed, checked before it is saved: refused (with why) rather than clamped. */
export function checkRunLength(length: unknown, capUsd: unknown): RunLengthSetting | { problem: string } {
  if (length !== "quick" && length !== "long") return { problem: "Pick Quick or Long." };
  const c = Number(capUsd);
  if (length === "long" && (!Number.isFinite(c) || c < LONG.cap.min || c > LONG.cap.max)) return { problem: `Pick a cost cap from $${LONG.cap.min.toFixed(2)} to $${LONG.cap.max.toFixed(2)} a run.` };
  return { length, capUsd: length === "long" ? round2(c) : LONG.cap.default };
}

export interface Limits { maxSteps: number; maxCostUsd: number; maxMs: number; long: boolean }

/** A run's limits: the spec's own for Quick; Long's steps and time with the owner's cap. */
export function runLimits(spec: { maxSteps: number; maxCostUsd: number }, rl: RunLengthSetting): Limits {
  if (rl.length === "long") return { maxSteps: LONG.maxSteps, maxCostUsd: rl.capUsd, maxMs: LONG.maxMinutes * 60_000, long: true };
  return { maxSteps: spec.maxSteps, maxCostUsd: spec.maxCostUsd, maxMs: QUICK_MINUTES * 60_000, long: false };
}

/** Only these runs may be long: the agent doing its job (on a schedule, by hand or in a chain). A try or a chat stays Quick. */
export const mayRunLong = (trigger: string) => trigger === "cron" || trigger === "manual" || trigger === "chain";

/** What lets a run do or spend more than now, in plain words; [] when nothing does. Needs a confirm, like a looser spec. */
export function lengthLooser(now: RunLengthSetting, next: RunLengthSetting, spec: { maxSteps: number; maxCostUsd: number }): string[] {
  const a = runLimits(spec, now), b = runLimits(spec, next);
  const out: string[] = [];
  if (b.maxSteps > a.maxSteps) out.push(`steps per run go from ${a.maxSteps} to ${b.maxSteps}`);
  if (b.maxCostUsd > a.maxCostUsd) out.push(`cost per run goes from $${a.maxCostUsd.toFixed(2)} to $${b.maxCostUsd.toFixed(2)}`);
  if (b.maxMs > a.maxMs) out.push(`a run may take up to ${Math.round(b.maxMs / 60_000)} minutes`);
  return out;
}

/** One line for the Run length part. */
export function lengthWords(spec: { maxSteps: number; maxCostUsd: number }, rl: RunLengthSetting): string {
  const l = runLimits(spec, rl);
  return `${l.long ? "Long" : "Quick"} · up to ${l.maxSteps} steps, ${Math.round(l.maxMs / 60_000)} minutes and $${l.maxCostUsd.toFixed(2)} a run`;
}

// ---- Where a run is: what a hop decides before each model turn.

export type HopCheck = "go" | "hop" | "wrap" | "stop";

/**
 * Before each model turn of a long run: keep going, save the place and hop, or wrap up (time is up or the owner
 * pressed Stop: one more turn to call finish). A run already wrapping up never hops; past the wrap-up turn it stops.
 */
export function hopCheck(o: { now: number; hopStart: number; runStart: number; maxMs: number; stopAsked: boolean; wrapping: boolean; hops: number }): HopCheck {
  const over = o.now - o.runStart >= o.maxMs;
  if (o.wrapping) return over && o.now - o.runStart >= o.maxMs + HOP_MS ? "stop" : "go";
  if (o.stopAsked || over) return "wrap";
  if (o.now - o.hopStart >= HOP_MS) return o.hops >= MAX_HOPS ? "wrap" : "hop";
  return "go";
}

/** Why a long run is wrapping up, said to the model and on the run. */
export const wrapWords = (why: "stop" | "time" | "hops" | "size") =>
  why === "stop" ? "the owner pressed Stop"
  : why === "time" ? "the time limit"
  : why === "hops" ? "the most hops a run may take"
  : "the most a run may carry between hops";

export const WRAP_NOTE = "Time to wrap up. Call finish now with what you have, and say in left_off exactly where you stopped and what to do first next run.";

/** One run_continue job per hop of a run: kicking the same hop twice does nothing. */
export const continueKey = (runId: string, hop: number) => `run:${runId}:${hop}`;

/** A run_continue job's payload: the run and the agent, nothing else (plus the chain the run is a step of, if any). */
export function readContinuePayload(p: unknown): { runId: string; agentId: string; chain: Record<string, unknown> | null } | null {
  if (!p || typeof p !== "object" || Array.isArray(p)) return null;
  const { runId, agentId, chain } = p as Record<string, unknown>;
  if (typeof runId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(runId)) return null;
  if (typeof agentId !== "string" || !/^[a-z0-9_]{1,60}$/.test(agentId)) return null;
  if (chain !== undefined && chain !== null && (typeof chain !== "object" || Array.isArray(chain))) return null;
  return { runId, agentId, chain: (chain as Record<string, unknown> | undefined) ?? null };
}

/** A run that took a hop stays live longer than a quick one. */
export const liveFor = (hops: number | null | undefined) => ((hops ?? 0) > 0 ? LONG_LIVE_MS : QUICK_LIVE_MS);
export const isLiveRun = (r: { status: string; started_at: string; hops?: number | null }, now: number) =>
  r.status === "running" && now - Date.parse(r.started_at) < liveFor(r.hops);

// ---- The live card on Its work.

export interface LiveStep { tool: string | null; kind: string; ok: boolean; costUsd: number }
export interface LiveCard {
  runId: string;
  steps: number; maxSteps: number; stepPct: number;
  spent: number; cap: number; spentPct: number;
  minutes: number; maxMinutes: number; timePct: number;
  /** The last few things it did, newest last, in plain words. */
  lines: { label: string; done: boolean }[];
  stopping: boolean;
}

const pct = (a: number, b: number) => (b > 0 ? Math.max(0, Math.min(100, Math.round((a / b) * 100))) : 0);

/** The live card from the run row and its saved steps. Steps count tool calls, as the limit does. */
export function liveCard(o: { runId: string; startedAt: string; now: number; limits: { maxSteps: number; maxCostUsd: number; maxMs: number }; steps: readonly LiveStep[]; stopAt: string | null; label: (tool: string) => string }): LiveCard {
  const tools = o.steps.filter((s) => s.kind === "tool");
  const spent = round2(o.steps.reduce((m, s) => m + (Number.isFinite(s.costUsd) ? s.costUsd : 0), 0));
  const minutes = Math.max(0, Math.floor((o.now - Date.parse(o.startedAt)) / 60_000));
  const maxMinutes = Math.round(o.limits.maxMs / 60_000);
  const last = tools.slice(-4);
  return {
    runId: o.runId,
    steps: tools.length, maxSteps: o.limits.maxSteps, stepPct: pct(tools.length, o.limits.maxSteps),
    spent, cap: o.limits.maxCostUsd, spentPct: pct(spent, o.limits.maxCostUsd),
    minutes, maxMinutes, timePct: pct(minutes, maxMinutes),
    // the newest is what it is on now; the ones before are done
    lines: last.map((s, i) => ({ label: o.label(s.tool ?? "a step"), done: i < last.length - 1 })),
    stopping: !!o.stopAt,
  };
}

/** The limits a live long run was started with, read back from its saved place; null when it isn't one. */
export function limitsOf(raw: unknown): { maxSteps: number; maxCostUsd: number; maxMs: number } | null {
  const r = (raw && typeof raw === "object" ? raw : null) as Record<string, unknown> | null;
  if (!r) return null;
  const maxSteps = Number(r.maxSteps), maxCostUsd = Number(r.maxCostUsd), maxMs = Number(r.maxMs);
  if (![maxSteps, maxCostUsd, maxMs].every(Number.isFinite)) return null;
  return { maxSteps: Math.min(maxSteps, LONG.maxSteps), maxCostUsd: Math.min(maxCostUsd, LONG.cap.max), maxMs: Math.min(maxMs, LONG.maxMinutes * 60_000) };
}

/** A run's line in the list under Its work: "Long · 41 steps · $2.30 · 22 min". */
export function runLengthLine(m: { long?: number; tool_calls?: number } | null | undefined, costUsd: number, minutes: number | null): string | null {
  if (!m?.long) return null;
  return `Long · ${m.tool_calls ?? 0} steps · $${costUsd.toFixed(2)}${minutes != null ? ` · ${minutes} min` : ""}`;
}

/**
 * About what a month of long runs costs at this agent's pace: runs a month times its real average cost per long
 * run, or the cap when there is no history yet (never more than the cap per run).
 */
export function longMonth(o: { runsPerMonth: number; capUsd: number; avgLongUsd: number | null }): number {
  const per = o.avgLongUsd != null && o.avgLongUsd > 0 ? Math.min(o.avgLongUsd, o.capUsd) : o.capUsd;
  return Math.round(o.runsPerMonth * per);
}
