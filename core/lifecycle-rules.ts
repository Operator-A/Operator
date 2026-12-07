// Hire, train and retire (docs/lifecycle.md, slice 1): each agent's stage and its training count. Pure: no database,
// no network, so `npm run check:lifecycle` tests it.
//
// New hire -> In training -> On its own (and Retired, slice 2). Decided 2026-12-07: only the owner's tap moves an
// agent up (Put on duty starts its training; Let it run on its own or Skip training ends it). OPERATOR only moves it
// down (a cap breach sends it back to training) or suggests. A stage never grants a tool or raises a level: while an
// agent is a new hire or in training its writes stay at Ask me, and the safety floor holds at every stage.
import { NOT_WORK, workRun } from "@/core/scoreboard-rules";
import type { Chain } from "@/core/flow-rules";

export type Stage = "new" | "training" | "own" | "retired";
export const STAGES: readonly Stage[] = ["new", "training", "own", "retired"];
/** Good runs in a row that finish training. The same for every agent and business. */
export const TRAINING_RUNS = 5;

export const isStage = (x: unknown): x is Stage => typeof x === "string" && (STAGES as readonly string[]).includes(x);
/** The stored stage, or null before the migration (the page then shows no stage and nothing is locked). */
export const readStage = (x: unknown): Stage | null => (isStage(x) ? x : null);

export const STAGE_WORDS: Record<Stage, string> = { new: "New hire", training: "In training", own: "On its own", retired: "Retired" };

/** Putting an agent on duty starts a new hire's training; any other stage stays as it is. */
export const onDutyStage = (s: Stage | null): Stage | null => (s === "new" ? "training" : s);
/** A cap breach sends an agent that runs on its own back to training (down only, never up). */
export const breachStage = (s: Stage | null): Stage | null => (s === "own" ? "training" : s);
/** Whether a write may be set to Allow: not while it is a new hire or in training (Skip training opens it). */
export const allowLocked = (s: Stage | null): boolean => s === "new" || s === "training";

/** Why Allow can't be picked now, in plain words. */
export const allowLockedWhy = (name: string, s: Stage | null): string => s === "new"
  ? `${name} is a new hire: put it on duty and let it finish training before anything goes out on Allow.`
  : `${name} is in training, so every action asks you first. Let it run on its own (or Skip training on its page) to open Allow.`;

export interface TrainRun { id: string; at: string; trigger: string; status: string }
export interface Streak {
  /** Good runs in a row, newest first, at most TRAINING_RUNS. */
  good: number;
  /** The newest finished work run since training began that has no rating yet: the one the page asks about. */
  ask: string | null;
  /** Each work run since training began, newest first, with how it counts. */
  runs: { id: string; at: string; verdict: "good" | "not" | "failed" | "turned_down" | null }[];
}

/**
 * Good runs in a row since training began (`since`, the stage's stage_at), counted from the newest run back. A work run
 * (not a chat, try, approval, interview or setup run) that failed, that the owner rated Not quite, or that had a draft
 * turned down ends the streak. An unrated finished run neither counts nor breaks it; a skipped or running one is left
 * out. Ratings are the owner's reactions on the run itself; drafts are its turned-down approvals.
 */
export function streak(runs: readonly TrainRun[], verdicts: Readonly<Record<string, string>>, turnedDown: ReadonlySet<string>, since: string): Streak {
  const from = Date.parse(since);
  const work = runs
    .filter((r) => !NOT_WORK.has(r.trigger) && (r.status === "ok" || r.status === "failed") && !(Date.parse(r.at) < from))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  let good = 0, broken = false, ask: string | null = null;
  const out: Streak["runs"] = [];
  for (const r of work) {
    const v = r.status === "failed" ? "failed" : turnedDown.has(r.id) ? "turned_down" : verdicts[r.id] === "good" ? "good" : verdicts[r.id] === "not" ? "not" : null;
    out.push({ id: r.id, at: r.at, verdict: v });
    if (v === null && r.status === "ok" && !ask) ask = r.id;
    if (broken) continue;
    if (v === "good") { good += 1; if (good >= TRAINING_RUNS) broken = true; }
    else if (v !== null) broken = true;
  }
  return { good: Math.min(good, TRAINING_RUNS), ask, runs: out };
}

/** The owner's rating on each run (reactions on the run itself, not on one of its items), by run id. */
export function verdictsOf(rows: readonly { run_id?: unknown; verdict?: unknown }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows) if (typeof r.run_id === "string" && (r.verdict === "good" || r.verdict === "not")) out[r.run_id] = r.verdict;
  return out;
}

/** The runs that had a draft turned down, from approvals joined to their actions. */
export function turnedDownOf(rows: readonly { agent_actions?: { run_id?: string | null } | { run_id?: string | null }[] | null }[]): Set<string> {
  const out = new Set<string>();
  for (const r of rows) for (const a of [r.agent_actions ?? []].flat()) if (a && typeof a.run_id === "string") out.add(a.run_id);
  return out;
}

/** Training is done and the owner may let it run on its own. */
export const finished = (s: Stage | null, good: number): boolean => s === "training" && good >= TRAINING_RUNS;

export type LifeMove = "graduate" | "skip" | "back" | "retire" | "rehire";
/**
 * Whether a move is allowed from this stage, or why not. Graduate needs a finished streak; skip and back don't. Retire
 * (slice 2, owner only) works from any stage but Retired; rehire only from Retired, back to New hire and still off duty.
 */
export function planMove(move: LifeMove, s: Stage | null, good: number, name: string): { to: Stage } | { problem: string } {
  if (s === null) return { problem: "Stages aren’t set up yet: apply supabase/migrations/20270130090000_agent_stage.sql." };
  if (move === "rehire") return s === "retired" ? { to: "new" } : { problem: `${name} isn’t retired.` };
  if (s === "retired") return { problem: `${name} is already retired.` };
  if (move === "retire") return { to: "retired" };
  if (move === "back") return s === "own" ? { to: "training" } : { problem: s === "training" ? `${name} is already in training.` : `${name} hasn’t started training yet: put it on duty first.` };
  if (s === "own") return { problem: `${name} already runs on its own.` };
  if (s === "new") return { problem: `${name} is a new hire: put it on duty to start its training.` };
  if (move === "graduate" && good < TRAINING_RUNS) return { problem: `${name} has ${good} of ${TRAINING_RUNS} good runs in a row so far.` };
  return { to: "own" };
}

// ---- Retire and rehire (slice 2). Nothing is deleted: its runs, versions, memory and scoreboard history stay.

/** The owner's optional reason, kept on the audit row; only they see it. */
export const RETIRE_WHY_MAX = 200;
export const retireWhy = (x: unknown): string => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, RETIRE_WHY_MAX) : "");

/** The chains that are on and have a step this agent runs: retiring turns them off (decided 2026-12-07), never skips the step. */
export const chainsUsing = (chains: readonly Chain[], agentId: string): Chain[] => chains.filter((c) => c.on && c.steps.some((s) => s.agent === agentId));
/** The flow with those chains turned off; every other chain as it was. */
export const chainsOff = (chains: readonly Chain[], keys: readonly string[]): Chain[] => chains.map((c) => (keys.includes(c.key) ? { ...c, on: false } : c));

/** What retiring does, read fresh when the confirm opens: the confirm lists it with real names. */
export interface RetireFacts {
  name: string;
  /** Its seat and who it reports to, or null when it sits in no seat. */
  seat: { title: string; dept: string; boss: string | null } | null;
  chains: string[];
  /** What its drafts waiting on an approver are about (their card titles), newest first. */
  drafts: string[];
  /** How many of its writes are on Allow. */
  allow: number;
  onDuty: boolean;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const listOf = (xs: readonly string[], max = 3) => (xs.length > max ? `${xs.slice(0, max).join(", ")} and ${xs.length - max} more` : xs.join(", "));

/** The confirm's lines, in the mockup's order. A line with nothing to say is left out, except what goes and what stays. */
export function retireLines(f: RetireFacts): { head: string; sub: string }[] {
  const out: { head: string; sub: string }[] = [{ head: f.onDuty ? "Goes off duty" : "Stays off duty", sub: "No more runs, $0 from now on." }];
  if (f.seat) out.push({ head: "Its seat opens", sub: `${f.seat.title}${f.seat.boss ? `, under ${f.seat.boss}` : ""} in ${f.seat.dept}.` });
  if (f.chains.length) out.push({ head: `${plural(f.chains.length, "chain")} ${f.chains.length === 1 ? "turns" : "turn"} off`, sub: `${listOf(f.chains)}.` });
  if (f.drafts.length) out.push({ head: `${plural(f.drafts.length, "draft")} ${f.drafts.length === 1 ? "is" : "are"} dropped`, sub: `${listOf(f.drafts)}.` });
  if (f.allow) out.push({ head: "Allow goes back", sub: f.allow === 1 ? "Its one action on Allow returns to Ask me." : `Its ${f.allow} actions on Allow return to Ask me.` });
  out.push({ head: "Kept", sub: "Its runs, versions, memory and scoreboard history." });
  return out;
}

/** A retired agent's line in its department's Retired list: when, and the owner's reason if they gave one. */
export const retiredLine = (date: string, why: string): string => `Retired ${date}${why ? ` · “${why}”` : ""}`;

/** The newest retirement of each agent from audit rows (newest first), only for agents still retired. */
export function retiredRows(rows: readonly { target?: unknown; at?: unknown; detail?: unknown }[], stillRetired: ReadonlySet<string>): { id: string; at: string; why: string }[] {
  const seen = new Set<string>();
  const out: { id: string; at: string; why: string }[] = [];
  for (const r of rows) {
    const id = typeof r.target === "string" ? r.target : "";
    if (!id || seen.has(id) || !stillRetired.has(id)) continue;
    seen.add(id);
    const why = (r.detail as { why?: unknown } | null)?.why;
    out.push({ id, at: String(r.at ?? ""), why: retireWhy(why) });
  }
  return out;
}

/** The line under each step of the stage strip. */
export function stepLines(s: Stage, good: number, at: string): { new: string; training: string; own: string } {
  return {
    new: s === "new" ? "Try it, then put it on duty" : "Put on duty",
    training: s === "new" ? `${TRAINING_RUNS} good runs in a row` : s === "training" ? `${good} of ${TRAINING_RUNS} good runs in a row` : "Done",
    own: s === "own" ? `Since ${at}` : finished(s, good) ? "Ready when you are" : "You decide when",
  };
}

// ---- The team view and OPERATOR's suggestions (slice 3). OPERATOR only suggests: it never retires, moves or turns
// anything off by itself, and every count here is worked out in code.

/** A stage as a chip on Scoreboard rows: "In training · 3 of 5", ready when training is done. Null before the migration. */
export function stageChip(s: Stage | null, good: number): { word: string; tone: "new" | "train" | "ready" | "own" } | null {
  if (s === "training") return { word: `In training · ${Math.min(good, TRAINING_RUNS)} of ${TRAINING_RUNS}`, tone: finished(s, good) ? "ready" : "train" };
  if (s === "new") return { word: "New hire", tone: "new" };
  if (s === "own") return { word: "On its own", tone: "own" };
  return null;
}

/** Keep on a retire suggestion snoozes it this long (decided 2026-12-07). */
export const RETIRE_SNOOZE_DAYS = 30;
const DAY = 864e5;

export interface HintInput {
  stage: Stage | null; onDuty: boolean; stageAt: string; snoozeUntil: string | null; now: number;
  runs: readonly { at: string; trigger: string; status: string }[];
  /** Its decided drafts, newest first: approved, edited or rejected. */
  decided: readonly { status: string }[];
  /** Its number was red at every reading for 30 days (core/scoreboard-rules.ts numberRed30). */
  numberRed: boolean;
}

/**
 * OPERATOR's retire suggestion, or null: no work run in 30 days while on duty; its number red every reading for 30 days;
 * 6 or more of its last 10 drafts turned down. Only for an agent that works (in training or on its own), never in its
 * first 30 days in that stage, never while Keep snoozes it. It only suggests; the owner decides.
 */
export function retireHint(x: HintInput): string | null {
  if (x.stage !== "own" && x.stage !== "training") return null;
  if (x.snoozeUntil && Date.parse(x.snoozeUntil) > x.now) return null;
  const settled = Number.isFinite(Date.parse(x.stageAt)) && x.now - Date.parse(x.stageAt) >= 30 * DAY;
  if (x.onDuty && settled && !x.runs.some((r) => workRun(r) && Date.parse(r.at) >= x.now - 30 * DAY)) return "No work in 30 days";
  if (x.numberRed) return "Its number has been red for 30 days";
  const last = x.decided.slice(0, 10);
  const down = last.filter((d) => d.status === "rejected").length;
  if (last.length === 10 && down >= 6) return `You turned down ${down} of its last 10 drafts`;
  return null;
}

/** One line in What needs you about the team: a run to rate, training finished, or a retire suggestion. */
export interface LifeNeed { kind: "rate" | "ready" | "retire"; agentId: string; tag: string; title: string; sub: string; act: string }
export interface LifeRow { id: string; name: string; chip: { word: string } | null; ask: { id: string; at: string } | null; ready: boolean; hint: string | null }

/**
 * The team's lines, in the mockup's order: finished training, then runs to rate (newest 3, then "and N more"), then retire
 * suggestions. `clock` turns a run's time into words ("7:02 AM").
 */
export function lifeNeeds(rows: readonly LifeRow[], clock: (at: string) => string, max = 3): { lines: LifeNeed[]; moreRate: number } {
  const ready = rows.filter((r) => r.ready).map((r): LifeNeed => ({ kind: "ready", agentId: r.id, tag: "Ready", title: `${r.name} finished training`, sub: `${TRAINING_RUNS} good runs in a row`, act: "Decide" }));
  const rate = rows.filter((r) => !r.ready && r.ask).sort((a, b) => b.ask!.at.localeCompare(a.ask!.at))
    .map((r): LifeNeed => ({ kind: "rate", agentId: r.id, tag: "Training", title: `Rate ${r.name}’s run from ${clock(r.ask!.at)}`, sub: r.chip?.word.replace(/^In training · /, "") + " good", act: "Rate" }));
  const retire = rows.filter((r) => r.hint).map((r): LifeNeed => ({ kind: "retire", agentId: r.id, tag: "Suggestion", title: `Retire ${r.name}? ${r.hint}`, sub: "OPERATOR never retires on its own", act: "Look" }));
  return { lines: [...ready, ...rate.slice(0, max), ...retire], moreRate: Math.max(0, rate.length - max) };
}

/** How an agent's stage reads to Claude (OPERATOR's MCP, slice 3; read only): the stage, and its count while in training. */
export function stageForClaude(s: Stage | null, good: number | null): { stage: string; training: string | null } | null {
  if (!s) return null;
  const word = { new: "new hire", training: "in training", own: "on its own", retired: "retired" }[s];
  return { stage: word, training: s === "training" ? `${Math.min(good ?? 0, TRAINING_RUNS)} of ${TRAINING_RUNS} good runs in a row${(good ?? 0) >= TRAINING_RUNS ? ": finished, the owner decides" : ""}` : null };
}
