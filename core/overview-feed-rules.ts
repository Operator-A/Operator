// The Overview's Feed (docs/overview.md, Overview feed slice 2, decided 2026-12-21): one card per job run, newest first,
// grouped by day, made in code from the run's own rows and its Recap (core/recap-rules.ts). Pure: no database, no clock of
// its own. A headline from a step is the agent's words (the recap says so); the line, the chip, the button and every number
// on a card are code's. Practice runs show with their chip and never count as needing you.
import type { JobStep, StepState } from "./jobmap-rules";
import type { RecapCard, Tile } from "./recap-rules";
import type { ThenNow } from "./overview-rules";

/** At most this many runs, started in the last `days` days (or still running). */
export const FEED_CAPS = { days: 7, cards: 40, tiles: 3 } as const;

export type FeedState = "done" | "running" | "you" | "blocked" | "stopped";
export const FEED_CHIP: Readonly<Record<FeedState, string>> = { done: "Done", running: "Running", you: "Needs you", blocked: "Blocked", stopped: "Stopped" };

export interface FeedRunIn { id: string; job_id: string; practice: boolean; state: "running" | "done" | "stopped"; steps: readonly JobStep[]; spent_usd: number; started_at: string; ended_at: string | null }
export interface FeedStepIn { key: string; idx: number; state: StepState }
export interface FeedJobIn { id: string; title: string; department: string | null }

export interface FeedCard {
  runId: string; jobId: string; job: string; dept: string | null;
  /** The business's calendar day ("YYYY-MM-DD") and the time words shown ("8:06 AM", "now"). */
  day: string; time: string;
  state: FeedState; practice: boolean;
  head: string; line: string; tiles: Tile[];
  pic: { url: string; name: string } | null;
  act: { label: string; dark: boolean } | null;
  href: string;
  /** Suggested questions for Ask (core/run-ask-rules.ts askSuggestions), added by the page. */
  sugg?: string[];
}
export interface FeedDay { day: string; label: string; cards: FeedCard[] }

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * What a run needs from a person right now: a step blocked, a step waiting for an answer, or a card waiting in the Inbox
 * (a Claude task step holding is the session's to finish, not the owner's, decided 2026-12-14). Only a running run waits.
 */
export function waitsOn(run: Pick<FeedRunIn, "state" | "steps">, rows: readonly FeedStepIn[]): { state: FeedState; at: FeedStepIn | null; cards: number } {
  if (run.state !== "running") return { state: run.state === "done" ? "done" : "stopped", at: null, cards: 0 };
  const kind = (k: string) => run.steps.find((s) => s.key === k)?.kind;
  const sorted = [...rows].sort((a, b) => a.idx - b.idx);
  const holding = sorted.filter((r) => r.state === "holding" && kind(r.key) !== "claude");
  const blocked = sorted.find((r) => r.state === "blocked");
  if (blocked) return { state: "blocked", at: blocked, cards: holding.length };
  const yours = sorted.find((r) => r.state === "yours");
  if (yours || holding.length) return { state: "you", at: yours ?? holding[0], cards: holding.length };
  return { state: "running", at: sorted.find((r) => r.state === "doing" || r.state === "queued") ?? null, cards: 0 };
}

/** A run counts toward Needs you when it waits on a person and isn't a practice run. */
export const needsYou = (run: Pick<FeedRunIn, "state" | "steps" | "practice">, rows: readonly FeedStepIn[]) => {
  const s = waitsOn(run, rows).state;
  return !run.practice && (s === "you" || s === "blocked");
};

const usd = (n: number) => (n > 0 && n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`);
const clock = (iso: string, tz: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz });
const dayOf = (iso: string, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso));

/** "Today", "Yesterday", a weekday within the week, else "Thu, Oct 29". */
export function dayLabel(day: string, today: string): string {
  const at = (d: string) => Date.parse(`${d}T12:00:00Z`);
  const back = Math.round((at(today) - at(day)) / 864e5);
  if (back <= 0) return "Today";
  if (back === 1) return "Yesterday";
  const d = new Date(at(day));
  if (back < 7) return d.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

/** One run's card. Every word but an ended run's headline (its recap's) is code's. */
export function feedCard(run: FeedRunIn, rows: readonly FeedStepIn[], job: FeedJobIn | undefined, recap: RecapCard | undefined, tz: string): FeedCard {
  const w = waitsOn(run, rows);
  const n = run.steps.length;
  const title = (r: FeedStepIn | null) => (r ? run.steps.find((s) => s.key === r.key)?.title ?? `step ${r.idx + 1}` : "");
  const done = rows.filter((r) => r.state === "done").length;
  const at = run.state === "running" ? run.started_at : run.ended_at ?? run.started_at;
  const head =
    w.state === "blocked" ? `Step ${w.at!.idx + 1} is stuck: ${title(w.at)}`
    : w.state === "you" ? (w.at?.state === "yours" ? `${title(w.at)} waits for you` : `${plural(w.cards, "card")} ${w.cards === 1 ? "waits" : "wait"} for your OK`)
    : w.state === "running" ? (w.at ? `Working on ${title(w.at)}` : "Starting the next step")
    : recap?.line || (w.state === "done" ? "Done" : "Stopped");
  const parts = [`${done} of ${plural(n, "step")} done`];
  if (w.cards) parts.push(`${plural(w.cards, "card")} in the Inbox`);
  if (run.spent_usd > 0) parts.push(`${usd(run.spent_usd)} spent`);
  if (run.practice) parts.push("practice run: nothing was sent");
  const act =
    w.state === "blocked" ? { label: "Fix it", dark: true }
    : w.state === "you" ? (w.at?.state === "yours" ? { label: "Answer", dark: true } : { label: `Review ${plural(w.cards, "card")}`, dark: true })
    : w.state === "running" ? { label: "Watch it", dark: false }
    : { label: "Open run", dark: false };
  const thumb = recap?.thumb;
  return {
    runId: run.id, jobId: run.job_id, job: job?.title ?? "A job", dept: job?.department ?? null,
    day: dayOf(at, tz), time: run.state === "running" ? "now" : clock(at, tz),
    state: w.state, practice: run.practice, head, line: parts.join(" · "),
    tiles: run.state === "running" ? [] : (recap?.tiles ?? []).filter((t) => t.label !== "Spent").slice(0, FEED_CAPS.tiles),
    pic: thumb?.kind === "picture" && thumb.url ? { url: thumb.url, name: thumb.name } : null,
    act, href: `/jobs/${run.job_id}?run=${run.id}`,
  };
}

/** The feed: newest first, at most FEED_CAPS.cards, grouped by the business's day. Runs of jobs no longer saved are left out. */
export function feedOf(p: { runs: readonly FeedRunIn[]; steps: ReadonlyMap<string, readonly FeedStepIn[]>; jobs: readonly FeedJobIn[]; recaps: Readonly<Record<string, RecapCard>>; tz: string; today: string }): FeedDay[] {
  const jobs = new Map(p.jobs.map((j) => [j.id, j]));
  const when = (r: FeedRunIn) => Date.parse(r.state === "running" ? r.started_at : r.ended_at ?? r.started_at) || 0;
  const runs = p.runs.filter((r) => jobs.has(r.job_id)).sort((a, b) => (b.state === "running" ? 1 : 0) - (a.state === "running" ? 1 : 0) || when(b) - when(a)).slice(0, FEED_CAPS.cards);
  const days: FeedDay[] = [];
  for (const r of runs) {
    const c = feedCard(r, p.steps.get(r.id) ?? [], jobs.get(r.job_id), p.recaps[r.id], p.tz);
    const day = r.state === "running" ? p.today : c.day;
    let g = days.find((d) => d.day === day);
    if (!g) days.push((g = { day, label: dayLabel(day, p.today), cards: [] }));
    g.cards.push(c);
  }
  return days.sort((a, b) => b.day.localeCompare(a.day));
}

/** The feed's filter chips: All, Needs you with its count, then each department the cards name. */
export function feedFilters(days: readonly FeedDay[]): { key: string; label: string; n: number }[] {
  const cards = days.flatMap((d) => d.cards);
  const you = cards.filter((c) => !c.practice && (c.state === "you" || c.state === "blocked")).length;
  const depts = [...new Set(cards.flatMap((c) => (c.dept ? [c.dept] : [])))].sort((a, b) => a.localeCompare(b));
  return [{ key: "all", label: "All", n: 0 }, { key: "you", label: "Needs you", n: you }, ...depts.map((d) => ({ key: `d:${d}`, label: d, n: 0 }))];
}
export const feedKeeps = (c: FeedCard, key: string) =>
  key === "all" || (key === "you" ? !c.practice && (c.state === "you" || c.state === "blocked") : key === `d:${c.dept}`);

export interface FeedWeek {
  runs: number; finished: number; waiting: number; stopped: number;
  /** one mark per real run, oldest first */
  marks: FeedState[];
  ai: { done: number; of: number; parts: { ai: number; check: number; you: number }; line: string };
  spend: { total: string; each: string | null };
}

/** "How the jobs did this week": real runs in the feed's days, AI's share of the saved steps, and AI spend. Numbers from code. */
export function feedWeek(p: { runs: readonly FeedRunIn[]; steps: ReadonlyMap<string, readonly FeedStepIn[]>; time: ThenNow | null }): FeedWeek {
  const real = p.runs.filter((r) => !r.practice).sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));
  const marks = real.map((r) => waitsOn(r, p.steps.get(r.id) ?? []).state);
  const spent = p.runs.reduce((s, r) => s + (r.spent_usd || 0), 0);
  const c = p.time?.now.counts ?? { ai: 0, check: 0, you: 0, code: 0 };
  return {
    runs: real.length, finished: marks.filter((m) => m === "done").length,
    waiting: marks.filter((m) => m === "you" || m === "blocked").length, stopped: marks.filter((m) => m === "stopped").length, marks,
    ai: { done: c.ai + c.check, of: c.ai + c.check + c.you + c.code, parts: { ai: c.ai, check: c.check, you: c.you + c.code }, line: p.time?.line ?? "" },
    spend: { total: usd(spent), each: p.runs.length ? `about ${spent / p.runs.length < 1 ? `${Math.round((spent / p.runs.length) * 100)}¢` : usd(spent / p.runs.length)} a run, on your own keys` : null },
  };
}
