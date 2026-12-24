// The Overview's Feed (docs/overview.md, Overview feed slice 2, decided 2026-12-21; clearer run cards slice 1, decided
// 2026-12-22): one card per job run, newest first, grouped by day, made in code from the run's own rows and its Recap
// (core/recap-rules.ts). Pure: no database, no clock of its own. Each card says what happened (its headline, to the reader),
// what the run did and didn't do (a few lines marked did / didn't / gap), and one next step. Every word of a card is
// code's, except a headline from the step the owner picked for the recap (the agent's words; the recap says so) and an ended
// run's short summary (clearer run cards slice 2: the Run summary agent's words, checked in code, core/run-summary-rules.ts).
// The chip, the button and every number are code's. Practice runs show with their chip and never count as needing you.
import type { JobStep, StepState } from "./jobmap-rules";
import type { RecapCard, Tile } from "./recap-rules";
import type { ThenNow } from "./overview-rules";

/** At most this many runs, started in the last `days` days (or still running); a card's lines and tiles. */
export const FEED_CAPS = { days: 7, cards: 40, tiles: 3, lines: 4, lineChars: 160 } as const;

export type FeedState = "done" | "running" | "you" | "blocked" | "stopped";
/** The chip's words by state; a done run with gaps and a stopped run say more (cardChip). */
export const FEED_CHIP: Readonly<Record<FeedState, string>> = { done: "Done", running: "Running", you: "Needs you", blocked: "Stuck", stopped: "Stopped" };

export interface FeedRunIn { id: string; job_id: string; practice: boolean; state: "running" | "done" | "stopped"; steps: readonly JobStep[]; spent_usd: number; started_at: string; ended_at: string | null }
/** A step row as the feed reads it: its state, and for the lines its why, the first words of its output and its gaps. */
export interface FeedStepIn { key: string; idx: number; state: StepState; why?: string | null; output?: string | null; gaps?: readonly string[] }
export interface FeedJobIn { id: string; title: string; department: string | null }

/** One line of a card: what the run did, didn't do, or what got in its way. */
export type LineMark = "did" | "not" | "gap";
export interface FeedLine { mark: LineMark; text: string }
/** A step on the card's step list (See each step). */
export interface FeedStepRow { n: number; title: string; state: string; tone: "done" | "stop" | "wait" | "you" | "fail" | "prac" | "doing" }

export interface FeedCard {
  runId: string; jobId: string; job: string; dept: string | null;
  /** The business's calendar day ("YYYY-MM-DD") and the time words shown ("8:06 AM", "now"). */
  day: string; time: string;
  state: FeedState; practice: boolean;
  /** The chip's words ("Done, 1 gap", "Stopped by you") and whether a done run left gaps (its own colour). */
  chip: string; gaps: number;
  /** Whether the card counts toward Needs you: it waits on a person, or a real run finished with gaps (decided 2026-12-22). */
  needs: boolean;
  head: string; lines: FeedLine[]; steps: FeedStepRow[]; tiles: Tile[];
  /** The headline and lines are the run's short summary (slice 2): the Run summary agent's words, checked in code. */
  summary: boolean;
  pic: { url: string; name: string } | null;
  /** Claude artifacts the run's Recap shows (Claude task artifacts slice 2): the chip's words and where it opens, else null. */
  made: { label: string; href: string } | null;
  /** The one next step: open the run (with a label), or start the job again (a stopped run, or a practice run for real). */
  act: { label: string; dark: boolean; start?: { practice: boolean } };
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

/** A step's words cut for a line: markdown marks off, one line, at most FEED_CAPS.lineChars. */
export function lineWords(text: string | null | undefined, max: number = FEED_CAPS.lineChars): string {
  const one = (text ?? "").replace(/\r?\n+/g, " ").replace(/[*_`#>]/g, "").replace(/\s+/g, " ").trim();
  if (one.length <= max) return one;
  const cut = one.slice(0, max - 1);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

/** What a done step left out: its gaps (jobs unblock slice 2), else an action step's "Nothing to propose: why" (as "had nothing to propose: why"). */
export function stepGaps(row: FeedStepIn): string[] {
  if (row.state !== "done") return [];
  if (row.gaps?.length) return row.gaps.map((g) => lineWords(g)).filter(Boolean);
  const m = /^nothing\s+to\s+propose\b[.:!-]?\s*(.+)$/i.exec((row.output ?? "").trim().split("\n")[0] ?? "");
  return m ? [lineWords(`had nothing to propose: ${m[1]}`)] : [];
}

/** Who stopped a run, for its chip and headline: the reader, someone else, or not known. */
export type StoppedBy = "you" | "other" | null;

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

/** One run's card: what happened (headline), what it did and didn't (lines), one next step, the steps, and code's tiles. */
export function feedCard(run: FeedRunIn, rows: readonly FeedStepIn[], job: FeedJobIn | undefined, recap: RecapCard | undefined, tz: string, stoppedBy: StoppedBy = null): FeedCard {
  const w = waitsOn(run, rows);
  const n = run.steps.length;
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const title = (r: FeedStepIn | null) => (r ? run.steps.find((s) => s.key === r.key)?.title ?? `step ${r.idx + 1}` : "");
  const doneSteps = run.steps.filter((s) => byKey.get(s.key)?.state === "done");
  const at = run.state === "running" ? run.started_at : run.ended_at ?? run.started_at;
  // where a stopped run stopped: its first step that didn't finish
  const stopAt = run.state === "stopped" ? run.steps.findIndex((s) => byKey.get(s.key)?.state !== "done") : -1;
  const stopTitle = stopAt >= 0 ? run.steps[stopAt].title : "";
  const gapLines = run.steps.flatMap((s) => { const r = byKey.get(s.key); return r ? stepGaps(r).map((g) => lineWords(g.startsWith("had ") ? `${s.title} ${g}` : `${s.title}: ${g}`)) : []; });
  const gaps = gapLines.length;
  const tool = (s: JobStep) => s.kind === "action";

  // an ended run's short summary (slice 2) writes the headline and lines, unless the owner picked the recap's headline step
  const sum = run.state !== "running" && !run.practice && !recap?.picked && recap?.summary?.length && recap.line ? recap.summary : null;

  // the headline: what happened, to the reader
  const head = sum ? recap!.line :
    w.state === "blocked" ? `Step ${w.at!.idx + 1} of ${n} is stuck: ${title(w.at)}`
    : w.state === "you" ? (w.at?.state === "yours" ? `Step ${w.at.idx + 1} of ${n}, ${title(w.at)}, waits for you` : `${plural(w.cards, "card")} ${w.cards === 1 ? "waits" : "wait"} for your OK`)
    : w.state === "running" ? (w.at ? `Working on step ${w.at.idx + 1} of ${n}, ${title(w.at)}` : "Starting the next step")
    : run.state === "stopped" ? (stopAt < 0 ? "Stopped after its last step" : `${stoppedBy === "you" ? "You stopped this" : "Stopped"} at step ${stopAt + 1} of ${n}, ${stopTitle}`)
    : recap?.picked && recap.line ? recap.line
    : run.practice ? `Practice run finished all ${plural(n, "step")}. Nothing was sent or saved.`
    : gaps ? `Finished all ${plural(n, "step")}, with ${plural(gaps, "gap")} to fill`
    : `Finished all ${plural(n, "step")}`;

  // the lines: what got in the way first, then what it didn't do, then what it did
  const lines: FeedLine[] = sum ? sum.map((l) => ({ mark: l.mark, text: lineWords(l.text) })) : [];
  if (!sum) {
  if (w.state === "blocked" && w.at?.why) lines.push({ mark: "gap", text: lineWords(w.at.why) });
  for (const g of gapLines) lines.push({ mark: "gap", text: g });
  if (run.state === "stopped" && stopAt >= 0) lines.push({ mark: "not", text: lineWords(`Didn't get to ${run.steps.slice(stopAt).map((s) => s.title).slice(0, 2).join(" or ")}${n - stopAt > 2 ? `, or ${plural(n - stopAt - 2, "more step")}` : ""}`) });
  if (run.practice && run.state !== "running" && run.steps.some((s) => tool(s) && byKey.get(s.key)?.state === "done")) lines.push({ mark: "not", text: "Practice run: the tool steps only made previews" });
  const room = FEED_CAPS.lines - lines.length;
  if (room > 0 && doneSteps.length) {
    const shown = doneSteps.length > room ? doneSteps.slice(0, room - 1) : doneSteps;
    for (const s of shown) lines.push({ mark: "did", text: lineWords(s.title) });
    if (doneSteps.length > shown.length) lines.push({ mark: "did", text: `And ${plural(doneSteps.length - shown.length, "more step")}` });
  }
  }

  const steps: FeedStepRow[] = run.steps.map((s, i) => {
    const r = byKey.get(s.key);
    const st = r?.state ?? "waiting";
    const [state, tone]: [string, FeedStepRow["tone"]] =
      st === "done" ? (run.practice && tool(s) ? ["Preview only", "prac"] : ["Done", "done"])
      : run.state === "stopped" ? (i === stopAt ? ["Stopped here", "stop"] : ["Not reached", "wait"])
      : st === "blocked" ? ["Stuck", "fail"]
      : st === "yours" || st === "holding" ? ["Waits on you", "you"]
      : st === "doing" || st === "queued" ? ["Working", "doing"]
      : ["Not reached", "wait"];
    return { n: i + 1, title: s.title, state, tone };
  });

  const act: FeedCard["act"] =
    w.state === "blocked" ? { label: "Fix it", dark: true }
    : w.state === "you" ? (w.at?.state === "yours" ? { label: "Answer", dark: true } : { label: `Review ${plural(w.cards, "card")}`, dark: true })
    : w.state === "running" ? { label: "Watch it", dark: false }
    : run.state === "stopped" ? { label: "Run again", dark: true, start: { practice: run.practice } }
    : run.practice ? { label: "Run it for real", dark: true, start: { practice: false } }
    : gaps ? { label: "See what's missing", dark: true }
    : { label: "Open run", dark: false };
  const chip = run.state === "stopped" ? (stoppedBy === "you" ? "Stopped by you" : "Stopped") : w.state === "done" && gaps && !run.practice ? `Done, ${plural(gaps, "gap")}` : FEED_CHIP[w.state];
  const thumb = recap?.thumb;
  return {
    runId: run.id, jobId: run.job_id, job: job?.title ?? "A job", dept: job?.department ?? null,
    day: dayOf(at, tz), time: run.state === "running" ? "now" : clock(at, tz),
    state: w.state, practice: run.practice, chip, gaps: run.practice ? 0 : gaps,
    needs: !run.practice && (w.state === "you" || w.state === "blocked" || (w.state === "done" && gaps > 0)),
    head, lines: lines.slice(0, FEED_CAPS.lines), steps, summary: !!sum,
    // numbers only when they are the point: the owner picked them, or they moved against the last run (decided 2026-12-22)
    tiles: run.state === "running" ? [] : (recap?.tiles ?? []).filter((t) => t.keep).slice(0, FEED_CAPS.tiles),
    pic: thumb?.kind === "picture" && thumb.url ? { url: thumb.url, name: thumb.name } : null,
    act, href: `/jobs/${run.job_id}?run=${run.id}`,
    made: run.state !== "running" && recap?.made?.n ? { label: `${plural(recap.made.n, "artifact")} from Claude`, href: `/jobs/${run.job_id}?run=${run.id}#rc-${recap.made.block.replace(":", "-")}` } : null,
  };
}

/** The feed: newest first, at most FEED_CAPS.cards, grouped by the business's day. Runs of jobs no longer saved are left out. */
export function feedOf(p: { runs: readonly FeedRunIn[]; steps: ReadonlyMap<string, readonly FeedStepIn[]>; jobs: readonly FeedJobIn[]; recaps: Readonly<Record<string, RecapCard>>; tz: string; today: string; stoppedBy?: Readonly<Record<string, StoppedBy>> }): FeedDay[] {
  const jobs = new Map(p.jobs.map((j) => [j.id, j]));
  const when = (r: FeedRunIn) => Date.parse(r.state === "running" ? r.started_at : r.ended_at ?? r.started_at) || 0;
  const runs = p.runs.filter((r) => jobs.has(r.job_id)).sort((a, b) => (b.state === "running" ? 1 : 0) - (a.state === "running" ? 1 : 0) || when(b) - when(a)).slice(0, FEED_CAPS.cards);
  const days: FeedDay[] = [];
  for (const r of runs) {
    const c = feedCard(r, p.steps.get(r.id) ?? [], jobs.get(r.job_id), p.recaps[r.id], p.tz, p.stoppedBy?.[r.id] ?? null);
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
  const you = cards.filter((c) => c.needs).length;
  const depts = [...new Set(cards.flatMap((c) => (c.dept ? [c.dept] : [])))].sort((a, b) => a.localeCompare(b));
  return [{ key: "all", label: "All", n: 0 }, { key: "you", label: "Needs you", n: you }, ...depts.map((d) => ({ key: `d:${d}`, label: d, n: 0 }))];
}
export const feedKeeps = (c: FeedCard, key: string) =>
  key === "all" || (key === "you" ? c.needs : key === `d:${c.dept}`);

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
