// Days of the week for schedules (a job's start, docs/job-maps.md; dashboard schedules), with no database access.
// Kept from the old crew flow rules when chains were removed (jobs slice 2, decided 2026-12-12).
/** Named days, or a set of weekdays ("on:135" is Monday, Wednesday and Friday; 0 is Sunday), from the agent sheet's day buttons. */
export type Days = "daily" | "weekdays" | "mondays" | `on:${string}`;
/** The named choices, in the order the dashboard offers them. Heads plan on Mondays. */
export const DAYS: readonly Days[] = ["daily", "weekdays", "mondays"];
/** The weekdays a choice runs on, 0 (Sunday) to 6, in order. */
export function daySet(d: Days): number[] {
  if (d === "daily") return [0, 1, 2, 3, 4, 5, 6];
  if (d === "weekdays") return [1, 2, 3, 4, 5];
  if (d === "mondays") return [1];
  return [...new Set(d.slice(3).split("").map(Number))].sort((a, b) => a - b);
}
const DAY_NAME = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
/** How a sentence says the days: "every day", "on weekdays", "on Mondays", "on Mondays, Wednesdays and Fridays". */
export function dayWords(d: Days): string {
  if (d === "daily") return "every day";
  if (d === "weekdays") return "on weekdays";
  const n = daySet(d).map((i) => DAY_NAME[i]);
  return `on ${n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n.at(-1)}` : n[0]}`;
}

const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
/** Whether a local date (YYYY-MM-DD) falls on the days; true when no days are given. */
export const onDay = (days: Days | undefined, date: string) => !days || daySet(days).includes(weekday(date));
