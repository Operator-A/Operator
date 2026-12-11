// Projects start from a number (docs/projects.md, decided 2026-12-11, slice 1). The owner picks one of the business's
// numbers (a built-in measure or a connector number, the same list the goal form shows) and an aim: reach a target by a
// date, or push it up or bring it down by a date. Code writes the project's name, its Done when and the pace line from
// that pick, and works out each morning where the number stands against the pace. Pure and free of Node modules, so the
// New project page's client component and check:project-metric both use it. No model picks, reads or judges the number.
import { fmt, type MeasureShape, type Unit } from "./goal-rules";
import { daysBetween, shortDay, PROJECT_CAPS } from "./project-rules";

/** Reach a target, or move the number as far as it goes in one direction. */
export type Aim = "reach" | "up" | "down";

/** What a project keeps of its number (projects.metric), worked out in code when the project is made. */
export interface ProjectMetric {
  key: string; label: string; unit: Unit;
  /** Where it comes from, in words ("Shopify", "a server you added"), and the built-in server's id for its mark. */
  from: string; server: string | null;
  aim: Aim;
  /** Reach only: the line to get to. Null for up and down. */
  target: number | null;
  /** Where it stood the day the project started, read by code, and that day. */
  start: number; startDay: string;
  /** The number starts again each month (orders this month), so the date stays inside the month. */
  month: boolean;
}

/** The pick on the page: a number the goal form lists, with where it comes from. */
export interface MetricPick { key: string; label: string; unit: Unit; shape: MeasureShape; from: string; server: string | null }

/** The way a number usually should go when pushed: down for one that is held under a line (a cost), up otherwise. */
export const optimizeAim = (shape: MeasureShape): "up" | "down" => (shape === "ceiling" ? "down" : "up");
export const AIM_NAMES = { reach: "Hit a number", up: "Push it up", down: "Bring it down" } as const;
export const AIM_WHAT = { reach: "Reach a target by a date", up: "As far as it goes by a date", down: "As far as it goes by a date" } as const;

/** A number typed in a field ("$1,200", "300"), or null. */
export function cleanNumber(raw: unknown): number | null {
  const s = String(raw ?? "").replace(/[$,\s]/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const realDay = (s: string) => { if (!DATE.test(s)) return false; const t = Date.parse(`${s}T12:00:00Z`); return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s; };
/** The last day of `today`'s month. */
export const monthEnd = (today: string) => { const [y, m] = today.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
/** The date a pick starts with: the month's last day for a monthly number, two weeks out otherwise. */
export const startDue = (today: string, month: boolean) => (month ? monthEnd(today) : addDays(today, 14));
/** The target a Hit a number pick starts with: a fifth past where it stands, the right way. Null with no value. */
export function startTargetFor(unit: Unit, value: number | null, aim: "up" | "down"): number | null {
  if (value == null) return null;
  const round = (n: number) => (unit === "months" ? Math.round(n * 10) / 10 : unit === "usd" && Math.abs(n) < 100 ? Math.round(n * 100) / 100 : Math.round(n));
  return aim === "down" ? Math.max(0, round(value * 0.8)) : Math.max(round(value) + 1, round(value * 1.2));
}

/** Which way a project's number has to go: +1 up, -1 down. Reach goes from where it started toward the target. */
export const dirOf = (m: Pick<ProjectMetric, "aim" | "target" | "start">): 1 | -1 => (m.aim === "reach" ? ((m.target ?? m.start) >= m.start ? 1 : -1) : m.aim === "up" ? 1 : -1);

const cut = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** The project's name, written by code: "Orders this month to 300 by Dec 20", "Push revenue this month up by Dec 20". */
export function metricTitle(m: Pick<ProjectMetric, "label" | "unit" | "aim" | "target" | "start">, due: string): string {
  const by = ` by ${shortDay(due)}`;
  if (m.aim === "reach" && m.target != null) return cut(`${m.label} to ${fmt(m.target, m.unit)}${dirOf(m) < 0 ? " or less" : ""}${by}`, PROJECT_CAPS.titleChars);
  return cut(`${m.aim === "down" ? "Bring" : "Push"} ${lower(m.label)} ${m.aim === "down" ? "down" : "up"}${by}`, PROJECT_CAPS.titleChars);
}

/** The project's Done when, written by code from the pick, so the owner never has to put the finish line in words. */
export function metricDoneWhen(m: ProjectMetric, due: string): string {
  const read = `, as code reads it from ${m.from}`;
  if (m.aim === "reach" && m.target != null) return cut(`${m.label} is at ${fmt(m.target, m.unit)} or ${dirOf(m) < 0 ? "less" : "more"} by ${shortDay(due)}${read}.`, PROJECT_CAPS.doneWhenChars);
  return cut(`${m.label} as ${m.aim === "down" ? "low" : "high"} as it goes by ${shortDay(due)}, from ${fmt(m.start, m.unit)} on ${shortDay(m.startDay)}${read}.`, PROJECT_CAPS.doneWhenChars);
}

const perDay = (n: number, unit: Unit) => fmt(unit === "count" ? Math.ceil(n) : Math.round(n * 100) / 100, unit);
/** What a monthly number has made each day so far this month: "about 19 a day lately". */
export const lateRate = (value: number, dayOfMonth: number, unit: Unit) => fmt(unit === "count" ? Math.round(value / dayOfMonth) : Math.round((value / dayOfMonth) * 100) / 100, unit);

/** "88 more in 9 days, about 10 a day. Lately it’s been 7 a day." The pace a pick asks for, in code. */
export function metricPace(m: Pick<ProjectMetric, "unit" | "aim" | "target" | "start" | "month">, today: string, due: string): string {
  const days = Math.max(1, daysBetween(today, due));
  // a monthly number counts from the 1st, so its rate so far is what it has made each day of this month
  const day = Number(today.slice(8, 10));
  const lately = m.month && day > 1 && m.start > 0 ? ` Lately it’s been ${lateRate(m.start, day, m.unit)} a day.` : "";
  if (m.aim === "reach" && m.target != null) {
    const left = Math.abs(m.target - m.start);
    if (left === 0) return "It’s already there.";
    return `${fmt(m.unit === "count" ? left : Math.round(left * 100) / 100, m.unit)} ${dirOf(m) < 0 ? "lower" : "more"} in ${days} day${days === 1 ? "" : "s"}, about ${perDay(left / days, m.unit)} a day.${lately}`;
  }
  return `Measured as the ${m.aim === "down" ? "drop" : "rise"} from ${fmt(m.start, m.unit)}.${lately}`;
}

export interface MetricInput { key: unknown; aim: unknown; target: unknown }
/**
 * Checks the number step: a number from the list, an aim, a target that moves it (reach only), a date not past (inside the
 * month for a monthly number) and a value code read just now. Returns what the project keeps.
 */
export function checkMetric(input: MetricInput, pick: MetricPick | null, start: number | null, today: string, due: unknown): { ok: ProjectMetric } | { refuse: string } {
  if (!pick || String(input.key ?? "") !== pick.key) return { refuse: "Pick a number from the list." };
  const opt = optimizeAim(pick.shape);
  const aim: Aim | null = input.aim === "reach" ? "reach" : input.aim === "up" || input.aim === "down" ? opt : null;
  if (!aim) return { refuse: "Pick Hit a number or " + AIM_NAMES[opt] + "." };
  const d = String(due ?? "").trim();
  if (!d) return { refuse: "Pick the date to get there by." };
  if (!realDay(d)) return { refuse: "That date isn’t a day." };
  if (d < today) return { refuse: "That date has already passed." };
  const month = pick.shape === "month";
  if (month && d.slice(0, 7) !== today.slice(0, 7)) return { refuse: `${pick.label} starts again each month, so pick a day in this month.` };
  if (start == null || !Number.isFinite(start)) return { refuse: `Code couldn’t read ${lower(pick.label)} just now, so the project has nothing to start from. Try again, or describe the finish line in words.` };
  let target: number | null = null;
  if (aim === "reach") {
    target = cleanNumber(input.target);
    if (target == null || target < 0) return { refuse: "Type the number to reach." };
    if (target === start) return { refuse: `${pick.label} is already ${fmt(start, pick.unit)}. Pick a target that moves it.` };
  }
  return { ok: { key: pick.key, label: pick.label, unit: pick.unit, from: pick.from, server: pick.server, aim, target, start, startDay: today, month } };
}

/** A stored metric (projects.metric), or null when it isn't one. */
export function readMetric(raw: unknown): ProjectMetric | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const aim = r.aim === "reach" || r.aim === "up" || r.aim === "down" ? r.aim : null;
  const unit = r.unit === "count" || r.unit === "usd" || r.unit === "days" || r.unit === "months" ? r.unit : null;
  const start = num(r.start), target = num(r.target);
  if (typeof r.key !== "string" || !r.key || !aim || !unit || start == null || typeof r.startDay !== "string" || !realDay(r.startDay) || (aim === "reach" && target == null)) return null;
  return { key: r.key.slice(0, 80), label: String(r.label ?? r.key).slice(0, 80), unit, from: String(r.from ?? "your tools").slice(0, 60), server: typeof r.server === "string" ? r.server.slice(0, 40) : null, aim, target: aim === "reach" ? target : null, start, startDay: r.startDay, month: r.month === true };
}

export type MetricStatus = "reached" | "on" | "behind" | "missed" | "ended" | "unread";
export interface MetricState {
  status: MetricStatus;
  /** "212 of 300", "$14,820, up $1,200 since Dec 11". */
  line: string;
  /** Share of the way to a target, 0..100; null for up and down. */
  pct: number | null;
  /** "Behind: 40% of the way with 60% of the time used." for the light; null when the number doesn't change it. */
  why: string | null;
}

/**
 * Where a project's number stands today, from the value code read. Reach: reached once it gets to the target, missed when
 * the date passes first, behind when it is 20+ points short of the time used, once a quarter of the time is gone (the same
 * bar as the tasks). Up and down: behind when it has gone the wrong way after a quarter of the time; ended after the date.
 */
export function metricState(m: ProjectMetric, value: number | null, today: string, due: string | null): MetricState {
  if (value == null || !Number.isFinite(value)) return { status: "unread", line: "Not read yet. Code reads it each morning.", pct: null, why: null };
  const dir = dirOf(m), u = m.unit, v = fmt(value, u);
  const end = due ?? m.startDay;
  const span = Math.max(1, daysBetween(m.startDay, end));
  const timeShare = Math.max(0, Math.min(1, daysBetween(m.startDay, today) / span));
  const moved = value - m.start;
  const since = moved === 0 ? `no change since ${shortDay(m.startDay)}` : `${moved > 0 ? "up" : "down"} ${fmt(Math.abs(Math.round(moved * 100) / 100), u)} since ${shortDay(m.startDay)}`;
  if (m.aim === "reach" && m.target != null) {
    const t = fmt(m.target, u), gap = Math.abs(m.target - m.start);
    const share = gap > 0 ? Math.max(0, Math.min(1, (moved * dir) / gap)) : 1;
    const pct = Math.round(share * 100);
    const line = `${v} of ${t}`;
    if ((value - m.target) * dir >= 0) return { status: "reached", line, pct: 100, why: `Reached: ${m.label.toLowerCase()} is ${v}, the target was ${t}.` };
    if (due && today > due) return { status: "missed", line, pct, why: `Missed: ${m.label.toLowerCase()} is ${v}, short of ${t} on ${shortDay(due)}.` };
    if (timeShare >= 0.25 && share < timeShare - 0.2) return { status: "behind", line, pct, why: `Behind: ${line}, ${pct}% of the way with ${Math.round(timeShare * 100)}% of the time used.` };
    return { status: "on", line, pct, why: null };
  }
  const line = `${v}, ${since}`;
  if (due && today > due) return { status: "ended", line, pct: null, why: null };
  if (timeShare >= 0.25 && moved * dir < 0) return { status: "behind", line, pct: null, why: `Behind: ${m.label.toLowerCase()} went ${dir > 0 ? "down" : "up"} (${line}).` };
  return { status: "on", line, pct: null, why: null };
}

/** What the number does to the project's light: missed is Off track, behind is At risk, reached says so; else nothing. */
export function numberLight(s: MetricState): { light: "off" | "risk" | "on"; why: string } | null {
  if (!s.why) return null;
  return s.status === "missed" ? { light: "off", why: s.why } : s.status === "behind" ? { light: "risk", why: s.why } : s.status === "reached" ? { light: "on", why: s.why } : null;
}

/** How many steps Start project starts at Ask me: the first ones, up to the Doing cap. Watch starts none. */
export const startsAtOnce = (mode: "watch" | "ask", steps: number) => (mode === "ask" ? Math.min(PROJECT_CAPS.doing, steps) : 0);

/** The Start step's "how it will run" lines, in order, from the mode and the plan. */
export function flowLines(mode: "watch" | "ask", owner: string, steps: number): { when: string; what: string }[] {
  const n = startsAtOnce(mode, steps);
  const now = mode === "watch" || n === 0 ? "All steps wait in To do." : n === steps ? `${steps === 1 ? "Step 1 starts" : `Steps 1 to ${n} start`}.` : `Steps 1 to ${n} start, ${PROJECT_CAPS.doing} at a time. The rest wait in To do.`;
  return [
    { when: "Now", what: now },
    { when: "8 AM daily", what: mode === "ask" ? `Code reads the number. ${owner} sees it and plans next steps; you tap Go.` : "Code reads the number and moves the light." },
    { when: "Each step", what: mode === "ask" ? "Lands in Check. You tap Done or Send back." : "You tap Start; it lands in Check for Done or Send back." },
    { when: "Anything sent", what: "Is its own approval card, at that agent’s Can do level." },
  ];
}
