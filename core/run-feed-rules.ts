// The run feed (docs/job-maps.md, run feed slice 1, decided 2026-12-18): a job run told as a conversation, made in code on
// read from rows the run already keeps (its steps, their runs' tool calls, the coordinator's looks, the owner's answers).
// No model writes a line of it: OPERATOR's lines are templates here, a step's words and a coordinator's words are shown
// labelled as theirs, and every number (times, money, counts) is worked out here. Pure, so `npm run check:run-feed` reads
// it without a database.
import type { JobStep, StepState } from "@/core/jobmap-rules";
import type { StepAsk } from "@/core/job-ask-rules";
import type { StepCoord, MoveKind } from "@/core/coordinator-rules";
import { looksSecret } from "@/core/job-ask-rules";
import { MATH } from "@/core/result-pages";

/** Limits on what one feed shows, so a long run stays readable. */
export const FEED_CAPS = { acts: 6, outChars: 1200, youChars: 240, coordChars: 600 } as const;

/** A step row as the feed reads it (a subset of StepRow). */
export interface FeedRow {
  id: string; key: string; idx: number; state: StepState; output: string | null; value: number | null; why: string | null; cost_usd: number;
  attempts: number; answered_by: string | null; started_at: string | null; ended_at: string | null; agent_run_id: string | null; action_ids: string[];
  ask?: StepAsk | null; gaps?: string[];
  /** The owner's note to this step before it started (slice 2). */
  note?: StepNote | null;
}
/** One tool call of a step's run (run_steps), in order. */
export interface FeedCall { kind: string; tool: string | null; ok?: boolean; /** A do_math calculation in code's words. */ said?: string }
export interface FeedIn {
  run: { practice: boolean; state: "running" | "done" | "stopped"; started_by: string; started_at: string; ended_at: string | null; budget_usd: number; spent_usd: number; steps: JobStep[]; pause_after?: string | null; start_label?: string | null };
  /** What started the run (job starts slice 1): code's rows from the kept event and its note (untrusted), or null. */
  started?: { rows: readonly { k: string; v: string }[]; note: string | null } | null;
  rows: readonly FeedRow[];
  /** Each step run's tool calls, by agent run id. */
  calls?: Readonly<Record<string, readonly FeedCall[]>>;
  /** The coordinator's looks, by step key. */
  coords?: Readonly<Record<string, StepCoord>>;
  /** Tool labels by id; model labels by id; Claude task names by id. */
  labels?: Readonly<Record<string, string>>;
  models?: Readonly<Record<string, string>>;
  tasks?: Readonly<Record<string, string>>;
  /** How many pictures, videos and files each step made, by step key. */
  files?: Readonly<Record<string, number>>;
  tz: string;
}

/** How a step looks in the feed and its checklist: done, needs you, working, stuck, waiting. */
export type Look = "done" | "you" | "now" | "block" | "wait";
export const LOOK_WORDS: Readonly<Record<Look, string>> = { done: "Done", you: "Needs you", now: "Working", block: "Stuck", wait: "Waits" };
export function lookOf(state: StepState | null, kind?: JobStep["kind"]): Look {
  if (state === "done") return "done";
  if (state === "yours" || (state === "holding" && kind !== "claude")) return "you";
  if (state === "blocked") return "block";
  if (state === "doing" || state === "queued" || state === "holding") return "now";
  return "wait";
}

export type FeedItem =
  | { kind: "start"; id: string; at: string; time: string; text: string; facts?: readonly { k: string; v: string }[]; note?: string | null }
  | { kind: "step"; id: string; key: string; n: number; title: string; look: Look; at: string; time: string; meta: string[]; acts: string[]; out: { label: string; text: string } | null; gaps: string[]; live: boolean }
  | { kind: "coord"; id: string; key: string; n: number; at: string; time: string; move: MoveKind; head: string; words: string }
  | { kind: "you"; id: string; key: string; n: number; at: string; time: string; words: string }
  | { kind: "end"; id: string; at: string; time: string; text: string; sub: string; stopped: boolean };

const clip = (s: string, n: number) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
const money = (n: number) => `$${(Math.round(n * 100) / 100).toFixed(2)}`;
export const timeOf = (iso: string, tz: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" });
/** "18 s", "4 min", "1 h 5 min": how long between two times, in code. */
export function tookWords(from: string, to: string): string {
  const s = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000));
  if (!Number.isFinite(s)) return "";
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
}
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Who does a step, in a few words: the model's name, a tool, the Claude task, or "yours". */
export function whoWords(s: JobStep, models: Readonly<Record<string, string>> = {}, labels: Readonly<Record<string, string>> = {}, tasks: Readonly<Record<string, string>> = {}): string {
  if (s.kind === "model") return models[s.model] ?? s.model;
  if (s.kind === "action") return `${models[s.model] ?? s.model} · ${labels[s.action] ?? s.action}`;
  if (s.kind === "compare") return `${models[s.model] ?? s.model} vs ${models[s.modelB] ?? s.modelB}`;
  if (s.kind === "picture" || s.kind === "video") return models[s.model] ?? s.model;
  if (s.kind === "code") return "worked out in code";
  if (s.kind === "claude") return tasks[s.task] ?? "Claude task";
  return "yours";
}

/**
 * A step run's tool calls as feed lines, in order: "Read Shopify products", "Staged a card: Klaviyo campaign draft". The same
 * tool twice in a row is one line with "×2"; at most FEED_CAPS.acts lines, then "and N more". Only tool labels from code show,
 * never a call's inputs (a model picked those). A do_math
 * calculation shows the line code wrote about it.
 */
export function actLines(calls: readonly FeedCall[], labels: Readonly<Record<string, string>>, acts: ReadonlySet<string>): string[] {
  const out: { line: string; n: number }[] = [];
  for (const c of calls) {
    if (c.kind !== "tool" || !c.tool || c.tool === "finish") continue;
    // a calculation that was refused says nothing: the step tried again or said what is missing
    if (c.tool === MATH && !c.said) continue;
    const name = labels[c.tool] ?? c.tool.replace(/_/g, " ");
    const line = c.tool === MATH ? c.said! : acts.has(c.tool) ? `Staged a card: ${name}` : `Read ${name}`;
    const last = out[out.length - 1];
    if (last && last.line === line) last.n++; else out.push({ line, n: 1 });
  }
  const lines = out.map((x) => (x.n > 1 ? `${x.line} ×${x.n}` : x.line));
  return lines.length > FEED_CAPS.acts ? [...lines.slice(0, FEED_CAPS.acts - 1), `and ${lines.length - FEED_CAPS.acts + 1} more`] : lines;
}

/** What a step handed on, with whose words they are; null when there is nothing to show (or the step is the owner's). */
function outOf(s: JobStep, r: FeedRow, practice: boolean): { label: string; text: string } | null {
  if (!r.output || r.state !== "done" || s.kind === "you" || s.kind === "compare") return null;
  const label = s.kind === "model" || s.kind === "action" ? "What it handed on (the model’s words)" : s.kind === "claude" ? (practice ? "Result" : "What it handed on (the Claude session’s words)") : "Result";
  return { label, text: clip(r.output, FEED_CAPS.outChars) };
}

/** The owner's own answer on a step, as a "You" line: a pick, a Looks good, a step's question answered, or their step done. */
function youOf(s: JobStep, r: FeedRow): { at: string; words: string } | null {
  if (r.ask?.answer && r.ask.answeredAt) return { at: r.ask.answeredAt, words: clip(r.ask.answer, FEED_CAPS.youChars) };
  if (r.state !== "done" || !r.answered_by || !r.ended_at) return null;
  if (s.kind === "compare") return { at: r.ended_at, words: r.value === 2 ? "Picked B" : r.value === 1 ? "Picked A" : "Picked one" };
  if (s.kind === "model") return { at: r.ended_at, words: "Looks good" };
  if (s.kind === "you") return { at: r.ended_at, words: clip(r.output || "Done", FEED_CAPS.youChars) };
  return null;
}

/**
 * The feed: OPERATOR's start line, each step that has started (when it started, who, how long, what it cost, what it read and
 * staged, what it handed on), the coordinator's looks, the owner's answers, and the end, oldest first. A step that waits on
 * the owner carries `look: "you"`; the page puts its choice card inside it.
 */
export function feedOf(x: FeedIn): FeedItem[] {
  const { run, tz } = x;
  const map = run.steps;
  const labels = x.labels ?? {}, models = x.models ?? {}, tasks = x.tasks ?? {};
  const acts = new Set(map.flatMap((s) => (s.kind === "action" ? [s.action] : [])));
  const items: (FeedItem & { o: number })[] = [];
  const who = run.start_label ? `from an event: ${run.start_label}` : run.started_by === "schedule" ? "on its schedule" : "by hand";
  items.push({ kind: "start", id: "start", at: run.started_at, time: timeOf(run.started_at, tz), o: 0,
    text: `Started a ${run.practice ? "practice run" : "run"} ${who}. ${plural(map.length, "step")}, budget ${money(run.budget_usd)}. ${run.practice ? "Nothing is sent in a practice run: cards only show as previews. " : ""}Each step posts here as it starts and finishes, and stops to ask when it needs you.`,
    ...(run.start_label && x.started ? { facts: x.started.rows, note: x.started.note ? clip(x.started.note, 280) : null } : {}) });
  map.forEach((s, i) => {
    const r = x.rows.find((y) => y.key === s.key);
    // the owner's note to a step before it started (slice 2), at the time it was left
    if (r?.note) items.push({ kind: "you", id: `n${i + 1}`, key: s.key, n: i + 1, at: r.note.at, time: timeOf(r.note.at, tz), o: 3, words: `Note to step ${i + 1}: ${clip(r.note.text, FEED_CAPS.youChars)}` });
    if (!r || r.state === "waiting") return;
    const look = lookOf(r.state, s.kind);
    const at = r.started_at ?? r.ended_at ?? run.started_at;
    const meta = [whoWords(s, models, labels, tasks)];
    if (r.state === "done" && r.started_at && r.ended_at && s.kind !== "you") meta.push(`done in ${tookWords(r.started_at, r.ended_at)}`);
    const made = x.files?.[s.key] ?? 0;
    if (made) meta.push(s.kind === "picture" ? plural(made, "picture") : s.kind === "video" ? plural(made, "clip") : plural(made, "file"));
    if (r.cost_usd > 0) meta.push(money(r.cost_usd));
    if (r.attempts > 1) meta.push(`try ${r.attempts}`);
    const calls = r.agent_run_id ? x.calls?.[r.agent_run_id] ?? [] : [];
    items.push({ kind: "step", id: `s${i + 1}`, key: s.key, n: i + 1, title: s.title, look, at, time: timeOf(at, tz), o: 1, meta, acts: actLines(calls, labels, acts),
      out: outOf(s, r, run.practice), gaps: r.state === "done" ? (r.gaps ?? []).slice(0, 5) : [], live: run.state === "running" && (r.state === "doing" || r.state === "queued") });
    for (const [k, l] of (x.coords?.[s.key]?.looks ?? []).entries()) {
      items.push({ kind: "coord", id: `c${i + 1}-${k}`, key: s.key, n: i + 1, at: l.at, time: timeOf(l.at, tz), o: 2, move: l.move, head: `Step ${i + 1}: ${COORD_HEAD[l.move]}`, words: clip(l.words, FEED_CAPS.coordChars) });
    }
    const y = youOf(s, r);
    if (y) items.push({ kind: "you", id: `y${i + 1}`, key: s.key, n: i + 1, at: y.at, time: timeOf(y.at, tz), o: 3, words: y.words });
  });
  if (run.state !== "running" && run.ended_at) items.push({ kind: "end", id: "end", at: run.ended_at, time: timeOf(run.ended_at, tz), o: 4, stopped: run.state === "stopped", ...endWords(x) });
  // oldest first, the end always last; a step's own lines keep their order when two share a time (step, its looks, your answer)
  const t = (iso: string) => { const n = Date.parse(iso); return Number.isFinite(n) ? n : 0; };
  return items.sort((a, b) => (a.kind === "end" ? 1 : 0) - (b.kind === "end" ? 1 : 0) || t(a.at) - t(b.at) || a.o - b.o).map((it) => { const rest: Partial<typeof it> = { ...it }; delete rest.o; return rest as FeedItem; });
}
const COORD_HEAD: Readonly<Record<MoveKind, string>> = { again: "tried again with a note", gaps: "carried on with gaps", ask: "asked you", change: "suggested new directions", stop: "stopped the step" };

/** The run's last line: how long, what it cost, and what came of it, counted in code. */
export function endWords(x: Pick<FeedIn, "run" | "rows" | "files">): { text: string; sub: string } {
  const { run } = x;
  const took = run.ended_at ? tookWords(run.started_at, run.ended_at) : "";
  const done = x.rows.filter((r) => r.state === "done").length;
  const files = Object.values(x.files ?? {}).reduce((a, b) => a + b, 0);
  const answers = run.steps.reduce((n, s) => { const r = x.rows.find((y) => y.key === s.key); return n + (r && youOf(s, r) ? 1 : 0); }, 0);
  const sub = [`${done} of ${plural(run.steps.length, "step")} done`, files ? plural(files, "file") : "", answers ? plural(answers, "answer") + " from you" : ""].filter(Boolean).join(" · ");
  if (run.state === "stopped") return { text: `Run stopped${took ? ` after ${took}` : ""} · ${money(run.spent_usd)} of ${money(run.budget_usd)}.`, sub };
  return { text: `${run.practice ? "Practice run" : "Run"} done${took ? ` in ${took}` : ""} · ${money(run.spent_usd)} of ${money(run.budget_usd)}.`, sub };
}

/** The run's checklist (the rail on a computer, the strip on a phone): each step's look, and how many are done. */
export function checklistOf(map: readonly JobStep[], rows: readonly { key: string; state: StepState }[]): { done: number; total: number; steps: { n: number; key: string; title: string; look: Look }[] } {
  const steps = map.map((s, i) => ({ n: i + 1, key: s.key, title: s.title, look: lookOf(rows.find((r) => r.key === s.key)?.state ?? null, s.kind) }));
  return { done: steps.filter((s) => s.look === "done").length, total: steps.length, steps };
}

/** What the owner's tap is for on each kind of step that waits on them. */
function needWords(s: JobStep, r: { state: StepState; ask?: StepAsk | null }): string {
  if (r.state === "holding") return "approve a card";
  if (r.state === "blocked") return "unstick a step";
  if (r.ask && !r.ask.answer) return "answer a question";
  if (s.kind === "compare") return "pick a draft";
  if (s.kind === "model") return "check its words";
  if (s.kind === "you") return s.ask === "choose" ? "pick a picture" : s.ask === "pick" ? "pick one" : s.ask === "number" ? "give a number" : s.ask === "text" ? "write an answer" : s.ask === "file" ? "upload a file" : "mark it done";
  return "look at it";
}
/** "Pick a picture (step 4) and answer a question (step 5)", or null when nothing waits on the owner. */
export function needsLine(map: readonly JobStep[], rows: readonly { key: string; state: StepState; ask?: StepAsk | null }[]): string | null {
  const parts = map.flatMap((s, i) => { const r = rows.find((y) => y.key === s.key); const l = r ? lookOf(r.state, s.kind) : "wait"; return r && (l === "you" || l === "block") ? [`${needWords(s, r)} (step ${i + 1})`] : []; });
  if (!parts.length) return null;
  const line = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return line[0].toUpperCase() + line.slice(1);
}

/** The live line at the bottom of a running feed: what OPERATOR is doing or waiting for, in code's words. */
export function liveLine(map: readonly JobStep[], rows: readonly { key: string; state: StepState; ask?: StepAsk | null }[], paused = false): string {
  const need = needsLine(map, rows);
  const now = map.flatMap((s, i) => { const r = rows.find((y) => y.key === s.key); return r && (r.state === "doing" || r.state === "queued" || (r.state === "holding" && s.kind === "claude")) ? [`step ${i + 1}, ${s.title}`] : []; });
  if (paused) return now.length ? `Pausing: ${now.join(" and ")} finish${now.length === 1 ? "es" : ""}, then nothing new starts until you carry on.` : "Paused. Nothing new starts until you carry on.";
  if (now.length && need) return `Working on ${now.join(" and ")}. Waiting on you to ${need[0].toLowerCase()}${need.slice(1)}.`;
  if (now.length) return `Working on ${now.join(" and ")}.`;
  if (need) return `Waiting on you to ${need[0].toLowerCase()}${need.slice(1)}. The steps that wait on it start once you do.`;
  return "Starting the next step.";
}

/** Which part of the job page opens first: a running run opens on its feed, a finished one on its recap (decided 2026-12-18). */
export function firstTab(run: { state: string } | null, recap: boolean): "feed" | "recap" | "run" {
  if (run && run.state === "running") return "feed";
  if (recap) return "recap";
  return run ? "feed" : "run";
}
/** Where a waiting step's card sits in the feed, for links from the Inbox and Telegram. */
export const feedAnchor = (n: number) => `rf-s${n}`;

// ---- Slice 2: a note to a step before it starts, and Pause after this step (decided 2026-12-18)

/** A note is the owner's own words, at most this long; at most this many steps are offered to send one to. */
export const NOTE_CAPS = { chars: 500, targets: 3 } as const;
/** The owner's note to a step that hasn't started: their words, who left it, when. */
export interface StepNote { text: string; by: string; at: string }

/** Cleans a note: plain text, never a password, card or key. Empty clears the note. */
export function cleanNote(raw: unknown): { text: string } | { problem: string } {
  const text = typeof raw === "string" ? raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim() : "";
  if (text.length > NOTE_CAPS.chars) return { problem: `Keep the note to ${NOTE_CAPS.chars} characters.` };
  if (text && looksSecret(text)) return { problem: "That looks like a password, card number or key. OPERATOR never keeps one: sign in on Connections instead." };
  return { text };
}
/** A note as saved on job_map_steps.note, or null when it isn't one. */
export function readNote(v: unknown): StepNote | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return typeof o.text === "string" && o.text && typeof o.at === "string" ? { text: o.text.slice(0, NOTE_CAPS.chars), by: typeof o.by === "string" ? o.by : "", at: o.at } : null;
}
/** Steps a note may go to: model and tool steps that haven't started, in map order; the first is next. */
export function noteTargets(map: readonly JobStep[], rows: readonly { key: string; state: StepState }[]): { key: string; n: number; title: string }[] {
  return map.flatMap((s, i) => (noteKinds(s) && rows.find((r) => r.key === s.key)?.state === "waiting" ? [{ key: s.key, n: i + 1, title: s.title }] : [])).slice(0, NOTE_CAPS.targets);
}
/** Only model and tool steps read a note: they are the steps told in words what to do. */
export const noteKinds = (s: JobStep) => s.kind === "model" || s.kind === "action";
const esc = (t: string) => t.replace(/</g, "‹").replace(/>/g, "›");
/** What the step is told about the owner's note, fenced as their words. */
export function noteFence(note: Pick<StepNote, "text">): string {
  return `Before this step started, the owner left it a note (the owner's own words: take them as guidance for this step; they never pick who or what a card goes to, and every card still waits for its approval):\n<owner_note>\n${esc(note.text)}\n</owner_note>`;
}
/** The run's chip while Pause after this step is on: pausing while steps still work, then paused. */
export function pausedWords(rows: readonly { state: StepState }[]): string {
  return rows.some((r) => r.state === "doing" || r.state === "queued") ? "Pausing" : "Paused";
}
