// A department's goals (docs/dept-reports.md, department reports slice 3, decided 2026-12-22). The owner sets them on the
// department's report: a title, one of the numbers the department's jobs save (picked from the newest report's numbers, by
// job and key), a target, and a date if it has one. Where each stands, its pace and what is left are worked out here, in code,
// from those saved numbers; a goal whose number no job saves any more says "not measured". Pure: no database. A goal never
// changes a cap, a job or what a step may do, and the gateway and integrations never read it (lint).
import { numberWords, type TileUnit } from "@/core/recap-rules";

export const GOAL_CAPS = { perDept: 6, title: 90, minTitle: 3, max: 1e9, slack: 0.05 } as const;

/** A number a report saw, kept on the report so goals can be measured and picked without reading the runs again. */
export interface SavedNumber { key: string; jobId: string; job: string; label: string; unit: TileUnit; now: number; first: number }
/** A number the owner can pick for a new goal: "<job id>|<key>", its label, its job and where it stands. */
export interface GoalPick { value: string; label: string; job: string; now: string }
/** A goal as its row holds it. */
export interface GoalRow { id: string; title: string; jobId: string | null; key: string | null; target: number | null; start: number | null; due: string | null; from: string }
export type GoalState = "done" | "on_pace" | "behind" | "no_date" | "not_measured";
export const GOAL_WORDS: Readonly<Record<GoalState, string>> = { done: "Reached", on_pace: "On pace", behind: "Behind", no_date: "No date", not_measured: "Not measured" };
/** A goal as the report shows it: every number and word worked out here. */
export interface GoalView { id: string; title: string; state: GoalState; now: string | null; target: string | null; pct: number; note: string; job: string | null; numbers: number[] }

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const DAY = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const pct = (x: number) => Math.max(0, Math.min(100, Math.round(x * 100)));

/** The owner's new goal from a form, checked against the numbers the department's report saw; a problem in words, or the goal. */
export function readGoal(raw: { title?: unknown; number?: unknown; target?: unknown; due?: unknown }, numbers: readonly SavedNumber[], count: number, today: string):
  { goal: { title: string; jobId: string; key: string; target: number; start: number; due: string | null } } | { problem: string } {
  if (count >= GOAL_CAPS.perDept) return { problem: `A department has at most ${GOAL_CAPS.perDept} goals. Drop one first.` };
  const title = typeof raw.title === "string" ? clean(raw.title) : "";
  if (title.length < GOAL_CAPS.minTitle || title.length > GOAL_CAPS.title) return { problem: `Give the goal a name of ${GOAL_CAPS.minTitle} to ${GOAL_CAPS.title} characters.` };
  if (/https?:|www\.|@|\+?\d[\d\s().-]{7,}\d/i.test(title)) return { problem: "A goal's name can't hold a link, an email address or a phone number." };
  // the number is picked by "<job id>|<key>" from what the report saw, never typed
  const pick = typeof raw.number === "string" ? raw.number : "";
  const n = numbers.find((x) => `${x.jobId}|${x.key}` === pick);
  if (!n) return { problem: "Pick one of the numbers this department's jobs save." };
  const target = typeof raw.target === "number" ? raw.target : typeof raw.target === "string" ? Number(raw.target.replace(/[$,\s]/g, "")) : NaN;
  if (!Number.isFinite(target) || target <= 0 || target > GOAL_CAPS.max) return { problem: "The target is a number above 0." };
  if (Math.abs(target - n.now) < 1e-9) return { problem: `${n.label} is already ${numberWords(n.now, n.unit)}. Pick another target.` };
  const due = typeof raw.due === "string" && raw.due ? raw.due : null;
  if (due && (!/^\d{4}-\d{2}-\d{2}$/.test(due) || !Number.isFinite(Date.parse(due)) || due <= today)) return { problem: "The date is a day after today, or none." };
  return { goal: { title, jobId: n.jobId, key: n.key, target, start: n.now, due } };
}

/**
 * Where a goal stands, in code: its number now (the newest report's latest reading of that job's number), how far from where it
 * started to the target (the bar), and, with a date, whether it is on pace: the share done against the share of time gone.
 */
export function goalView(g: GoalRow, numbers: readonly SavedNumber[], now: number): GoalView {
  const n = g.key ? numbers.find((x) => x.key === g.key && (!g.jobId || x.jobId === g.jobId)) ?? numbers.find((x) => x.key === g.key) : undefined;
  if (!n || g.target == null) {
    return { id: g.id, title: g.title, state: "not_measured", now: null, target: null, pct: 0, job: null, numbers: [],
      note: g.target == null ? "This goal has no target, so it can't be measured." : "No job in this department saves its number, so it can't be measured." };
  }
  const start = g.start ?? n.first, target = g.target, v = n.now;
  const span = target - start;
  const done = span === 0 ? 1 : (v - start) / span;
  const left = target - v;
  const tw = numberWords(target, n.unit), nw = numberWords(v, n.unit);
  const leftW = numberWords(Math.abs(left), n.unit);
  const base = { id: g.id, title: g.title, now: nw, target: tw, pct: pct(done), job: n.job, numbers: [v, target, Math.abs(left), start] };
  if ((span >= 0 && v >= target) || (span < 0 && v <= target)) return { ...base, state: "done", pct: 100, note: `Reached: ${nw}, target ${tw}.` };
  const toGo = `${leftW} ${span >= 0 ? "to go" : "to cut"}`;
  if (!g.due) return { ...base, state: "no_date", note: `${nw} of ${tw}, ${toGo}.` };
  const from = Date.parse(g.from), end = Date.parse(g.due);
  const gone = end > from ? Math.max(0, Math.min(1, (now - from) / (end - from))) : 1;
  const days = Math.max(0, Math.ceil((end - now) / 864e5));
  const by = `by ${DAY(g.due)}`;
  if (done + GOAL_CAPS.slack >= gone) return { ...base, state: "on_pace", note: `On pace: ${nw} of ${tw}, ${toGo} ${by}.` };
  return { ...base, state: "behind", numbers: [...base.numbers, days], note: `Behind: ${nw} of ${tw}, ${toGo} ${by}, ${days} ${days === 1 ? "day" : "days"} left.` };
}

/** The goals as plain lines for the report's prompt, fenced by the caller; their numbers are worked out above. */
export function goalLines(goals: readonly GoalView[]): string[] {
  return goals.map((g, i) => `g${i + 1} · ${clean(g.title).slice(0, GOAL_CAPS.title)} · ${GOAL_WORDS[g.state]} · ${g.note}`);
}

/** The words a not-measured goal puts in New job's box: a job that would save its number. */
export const measureSay = (dept: string, title: string) => `Add a ${dept} job that measures our goal "${clean(title).slice(0, GOAL_CAPS.title)}"`;
