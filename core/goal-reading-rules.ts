// Goal readings (overview slice 4): once a day the scheduler saves where each goal stands, so a goal gets a line over
// time instead of only its latest reading. When the reading is due, which goals give a row, the job's payload, and the
// line the Overview draws. Pure: no database, no network, no model, so `npm run check:goal-readings` can test it.
import { localAt } from "./time";
import { todayIn } from "./report-rules";

/** The reading is taken after the morning's runs have had time to finish: from 9 AM in the business's time zone. */
export const READING_AT = "09:00";
export const READING_KIND = "goal_reading";
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Whether today's reading is due: from READING_AT on, and only when today's isn't saved yet. */
export function readingDue(now: number, tz: string, savedToday: boolean): boolean {
  return !savedToday && now >= localAt(todayIn(tz, now), READING_AT, tz);
}

export const readingPayload = (day: string) => ({ day });
export const readingDedupe = (day: string) => `${READING_KIND}:${day}`;
export function readReadingPayload(p: unknown): { day: string } | null {
  const o = p as { day?: unknown } | null;
  return o && typeof o.day === "string" && DAY_RE.test(o.day) ? { day: o.day } : null;
}

/** One goal's progress as code worked it out (core/goals.ts goalsNow). */
export interface GoalNowLite { goal: { id: string; state: string }; progress: { status: string; value: number | null; pct: number | null } }
export interface ReadingRow { goal_id: string; day: string; value: number; pct: number | null; status: string }

/**
 * The rows to save for a day: one per active goal whose measure gave a number. A paused goal, or one that couldn't be
 * read, saves nothing: a gap in the line is honest, a made-up 0 is not.
 */
export function readingRows(now: readonly GoalNowLite[], day: string): ReadingRow[] {
  const seen = new Set<string>();
  const out: ReadingRow[] = [];
  for (const n of now) {
    const v = n.progress.value;
    if (n.goal.state !== "active" || seen.has(n.goal.id) || v == null || !Number.isFinite(v) || Math.abs(v) > 1e12) continue;
    seen.add(n.goal.id);
    const pct = n.progress.pct == null || !Number.isFinite(n.progress.pct) ? null : Math.max(0, Math.min(100, n.progress.pct));
    out.push({ goal_id: n.goal.id, day, value: v, pct, status: n.progress.status.slice(0, 20) });
  }
  return out;
}
