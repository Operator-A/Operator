// The org chart on Company > Departments (docs/handoffs.md, slice 3, the approved mockup's chart board): the chief of
// staff in a Leadership box, a dashed box per department, and the lines work was handed along, each with its count for
// the last 7 days (or today). Pure: the counts, words, bars and where the lines go are worked out here, from the
// handoffs rows and the runs already read, so `npm run check:handoffs` tests them without a database.
import { NOT_WORK } from "@/core/scoreboard-rules";

export type Range = "week" | "today";
export const RANGE_WORD: Record<Range, string> = { week: "Last 7 days", today: "Today" };
export const LINE_DAYS = 7;
export const BAR_DAYS = 14;

/** A handoffs row as the chart reads it. */
export interface LineRow { id: string; from_agent: string; to_agent: string; to_run: string | null; task: string; state: string; result: string | null; cost_usd: number; created_at: string }
export interface LineItem { id: string; at: string; when: string; day: string; state: string; stateWord: string; task: string; result: string | null; costUsd: number; runHref: string | null }
export interface Line { key: string; from: string; to: string; title: string; items: LineItem[] }

export const lineKey = (from: string, to: string) => `${from}>${to}`;

export const STATE_WORD: Record<string, string> = {
  waiting_ok: "Waits for Go", queued: "Queued", working: "Working", done: "Done", failed: "Didn’t finish", stopped: "Stopped", refused: "Refused",
};
/** Live states: a hand-off still going counts as working now. */
export const goingNow = (state: string) => state === "queued" || state === "working";

const dayKey = (t: string | number, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
const clock = (t: string, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(t)).replace(/\s?[AP]M$/, "");
const weekday = (t: string, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(new Date(t));

/** "Today, 9:42", "Yesterday, 4:10" or "Sat, 4:10". */
export function whenWord(at: string, tz: string, now: number): string {
  const d = dayKey(at, tz);
  const day = d === dayKey(now, tz) ? "Today" : d === dayKey(now - 864e5, tz) ? "Yesterday" : weekday(at, tz);
  return `${day}, ${clock(at, tz)}`;
}

/**
 * Every line work went along in the window, one per caller and callee, newest hand-off first. A line names who is on
 * each end at the time of drawing (names), and a hand-off with no names left is still counted under its ids.
 */
export function boardLines(rows: readonly LineRow[], names: Readonly<Record<string, string>>, tz: string, now: number, days = LINE_DAYS): Record<string, Line> {
  const since = now - days * 864e5;
  const out: Record<string, Line> = {};
  const sorted = [...rows].filter((r) => Date.parse(r.created_at) >= since && r.state !== "refused").sort((a, b) => b.created_at.localeCompare(a.created_at));
  for (const r of sorted) {
    const key = lineKey(r.from_agent, r.to_agent);
    const line = out[key] ??= { key, from: r.from_agent, to: r.to_agent, title: `${names[r.from_agent] ?? r.from_agent} → ${names[r.to_agent] ?? r.to_agent}`, items: [] };
    line.items.push({
      id: r.id, at: r.created_at, when: whenWord(r.created_at, tz, now), day: dayKey(r.created_at, tz), state: r.state, stateWord: STATE_WORD[r.state] ?? r.state,
      task: r.task, result: r.result, costUsd: Number(r.cost_usd) || 0, runHref: r.to_run ? `/runs/${r.to_run}` : null,
    });
  }
  return out;
}

/** The hand-offs on a line inside the range: today is the business's own day. */
export const inRange = (items: readonly LineItem[], range: Range, tz: string, now: number): LineItem[] =>
  range === "week" ? [...items] : items.filter((i) => i.day === dayKey(now, tz));

const usd = (n: number) => `$${n.toFixed(2)}`;

/** "3 hand-offs · $0.31 · 1 working now", added up in code. */
export function lineSub(items: readonly LineItem[]): string {
  if (!items.length) return "No hand-offs in this range";
  const n = items.length, live = items.filter((i) => goingNow(i.state)).length;
  const cost = items.reduce((s, i) => s + i.costUsd, 0);
  return [`${n} hand-off${n === 1 ? "" : "s"}`, usd(cost), live ? `${live} working now` : null].filter(Boolean).join(" · ");
}

/** The line the side panel opens on: the one with the most hand-offs, then the newest. Null with none. */
export function busiest(lines: Readonly<Record<string, Line>>): string | null {
  const all = Object.values(lines);
  if (!all.length) return null;
  return all.sort((a, b) => b.items.length - a.items.length || b.items[0].at.localeCompare(a.items[0].at))[0].key;
}

/** A run as the bars read it (the floor's runs). */
export interface BarRun { agent_id: string; trigger: string; started_at: string; status: string; cost_usd?: number | null }
const counts = (r: BarRun) => !NOT_WORK.has(r.trigger) && (r.status === "ok" || r.status === "failed");

/** Runs per day for the last 14 days, oldest first: work runs only (not chats, tries or approvals), done and failed apart. */
export function dayBars(runs: readonly BarRun[], agentId: string, tz: string, now: number, days = BAR_DAYS): { day: string; ok: number; failed: number }[] {
  const keys = Array.from({ length: days }, (_, i) => dayKey(now - (days - 1 - i) * 864e5, tz));
  const at = new Map(keys.map((k, i) => [k, i]));
  const out = keys.map((day) => ({ day, ok: 0, failed: 0 }));
  for (const r of runs) {
    if (r.agent_id !== agentId || !counts(r)) continue;
    const i = at.get(dayKey(r.started_at, tz));
    if (i == null) continue;
    if (r.status === "ok") out[i].ok++; else out[i].failed++;
  }
  return out;
}

/** The share of its work runs in the last 14 days that finished, as a whole percent; null with none. */
export function successPct(runs: readonly BarRun[], agentId: string, now: number, days = BAR_DAYS): number | null {
  const since = now - days * 864e5;
  const mine = runs.filter((r) => r.agent_id === agentId && counts(r) && Date.parse(r.started_at) >= since);
  if (!mine.length) return null;
  return Math.round((mine.filter((r) => r.status === "ok").length / mine.length) * 100);
}

/** What one agent spent on its own runs in the window, added up in code. */
export function spentSince(runs: readonly BarRun[], agentId: string, now: number, days = LINE_DAYS): number {
  const since = now - days * 864e5;
  return runs.filter((r) => r.agent_id === agentId && Date.parse(r.started_at) >= since).reduce((s, r) => s + (Number(r.cost_usd) || 0), 0);
}

/** The light on a success figure: green at 95% and up, amber from 80%, red below. */
export const okTone = (pct: number | null) => (pct == null ? "none" : pct >= 95 ? "good" : pct >= 80 ? "warn" : "bad");

export type Dot = "working" | "waiting" | "idle" | "off";
/**
 * One agent's chip and dot: working on a hand-off (its task), working on its own, waiting on you (drafts or a plan), or
 * how it starts. A model's words in the task are cut, never trusted as a link.
 */
export function chipOf(p: { running: boolean; on: boolean; handTask: string | null; waiting: number; label: string }): { chip: string; tone: "work" | "wait" | "plain"; dot: Dot } {
  const cut = (t: string) => (t.length > 44 ? `${t.slice(0, 43).trimEnd()}…` : t);
  if (p.handTask) return { chip: `▶ ${cut(p.handTask)}`, tone: "work", dot: "working" };
  if (p.running) return { chip: "▶ Working now", tone: "work", dot: "working" };
  if (p.waiting > 0) return { chip: `${p.waiting} wait${p.waiting === 1 ? "s" : ""} on you`, tone: "wait", dot: "waiting" };
  return { chip: p.label, tone: "plain", dot: p.on ? "idle" : "off" };
}

/** "MARKETING · 3": a department's label, with how many agents sit in it. */
export const deptLabel = (name: string, agents: number) => `${name.toUpperCase()} · ${agents}`;

/** Under the label: its head and what it spent of its budget this month, or why the chief can't hand work there. */
export function deptSub(head: string | null, spent: number, budget: number | null, chief: string): string {
  if (!head) return `No head yet · ${chief} can’t hand work here`;
  return `Head ${head} · ${usd(spent)}${budget != null ? ` of ${usd(budget)}` : ""} this month`;
}

/**
 * The wires from the Leadership box down to each department, in a box n × 100 wide and 104 tall (the SVG stretches to
 * the width): from the chief's card's bottom middle, curving down to the top middle of column i.
 */
export const WIRE_H = 104;
export function wirePath(i: number, n: number): string {
  const from = (n * 100) / 2, to = i * 100 + 50;
  return `M${from} 0 C${from} 56 ${to} 48 ${to} ${WIRE_H}`;
}
/** Where a wire's count sits, as a share of the width: halfway along. */
export const badgeLeftPct = (i: number, n: number) => (n > 0 ? (((n * 100) / 2 + i * 100 + 50) / 2 / (n * 100)) * 100 : 50);
