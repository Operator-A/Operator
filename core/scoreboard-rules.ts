// Scoreboard per agent (docs/scoreboard.md, slice 1): each agent's number, what it cost, how its approvals went and
// what it got done, as the agent page's four tiles and its Scoreboard tab. Pure: no database, no network, so
// `npm run check:scoreboard` can test it. Every number here is worked out in code from saved rows, never by a model.
// The number an owner picks never changes what an agent may do; it is only what the page shows first.
import { fmt, STATUS_WORDS, type GoalStatus, type Unit } from "@/core/goal-rules";
import { METRIC_UNITS, metricWord, type MetricUnit } from "@/core/widget-rules";
import { LEVEL_WORDS, TRUST, type Level, type Standing } from "@/core/trust-rules";
import { costColumns, decimalsOf, lineHead, lineView, type ColHead, type ColView, type LineHead, type LineView, type QuietWhy } from "@/core/chart-rules";

/** Keys every run writes for OPERATOR's own bookkeeping (core/runner.ts): never an agent's number. */
export const BOOKKEEPING: ReadonlySet<string> = new Set(["finished", "tool_calls", "playbook", "fell_back", "actions_staged", "actions_queued", "reports_sent", "spec_version"]);
export const MAX_SCORE_LABEL = 40;
const KEY = /^[a-z][a-z0-9_]{0,63}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TARGET = 1e12;

export type Better = "up" | "down";
/** The number an owner picked: one its runs count, or one of its own department's goals. */
export type Score =
  | { source: "run"; key: string; label: string; unit: MetricUnit; better: Better; target: number | null }
  | { source: "goal"; goalId: string; label: string };

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const tidy = (x: unknown) => String(x ?? "").replace(/\s+/g, " ").trim();
const okLabel = (l: string) => !!l && l.length <= MAX_SCORE_LABEL && !/https?:|www\.|\/\/|\]\(|[<>]/i.test(l);

/** A saved score as the page uses it, or null when there is none or it doesn't hold its shape. */
export function readScore(raw: unknown): Score | null {
  if (!isObj(raw)) return null;
  const label = tidy(raw.label);
  if (!okLabel(label)) return null;
  if (raw.source === "goal") return typeof raw.goalId === "string" && UUID.test(raw.goalId) ? { source: "goal", goalId: raw.goalId, label } : null;
  if (raw.source !== "run" || typeof raw.key !== "string" || !KEY.test(raw.key) || BOOKKEEPING.has(raw.key)) return null;
  let unit = (METRIC_UNITS as readonly string[]).includes(String(raw.unit)) ? (raw.unit as MetricUnit) : "count";
  const better: Better = raw.better === "up" ? "up" : "down";
  let t = raw.target == null ? null : Number(raw.target);
  // saved before slice 3 read _pct keys as shares: they are already percents, so read them as plain numbers
  if (unit === "pct" && /(^|_)(pct|percent)$/.test(raw.key)) { unit = "rate"; if (t != null) t = t * 100; }
  return { source: "run", key: raw.key, label, unit, better, target: t != null && Number.isFinite(t) && Math.abs(t) <= MAX_TARGET ? t : null };
}

/** An agent's number as a pack carries it (slice 3): one its runs count. A goal is never in a pack: goal ids belong to one business. */
export interface PackNumber { key: string; label: string; unit?: MetricUnit; better: Better; target?: number | null }
const PACK_NUMBER_FIELDS: ReadonlySet<string> = new Set(["key", "label", "unit", "better", "target"]);

/**
 * A pack's `number` as the score installing it saves, or why it can't be one (plain words, for check:packs and the
 * install sheet). None at all is fine: a pack without a number still installs, and the agent says Not picked yet.
 * The target is in the units its runs write (a share as 0.4). Installing it is the person's pick; it changes nothing
 * the agent may do.
 */
export function packNumber(raw: unknown): { score: Score | null; problems: string[] } {
  if (raw == null) return { score: null, problems: [] };
  if (!isObj(raw)) return { score: null, problems: ["number must be an object with key, label and better"] };
  const problems: string[] = [];
  for (const k of Object.keys(raw)) if (!PACK_NUMBER_FIELDS.has(k)) problems.push(`number has a field it doesn't know: ${k.slice(0, 40)}`);
  const key = typeof raw.key === "string" ? raw.key : "";
  if (!KEY.test(key)) problems.push("number.key must be a metric its runs write: lowercase letters, digits and _ (like orders_waiting)");
  else if (BOOKKEEPING.has(key)) problems.push(`number.key ${key} is OPERATOR's own bookkeeping, not a number its work counts`);
  const label = tidy(raw.label);
  if (!okLabel(label)) problems.push(`number.label must be a name of at most ${MAX_SCORE_LABEL} characters, with no links`);
  if (raw.unit != null && !(METRIC_UNITS as readonly string[]).includes(String(raw.unit))) problems.push(`number.unit must be one of ${METRIC_UNITS.join(", ")}`);
  if (raw.better !== "up" && raw.better !== "down") problems.push("number.better must be up (higher is better) or down (lower is better)");
  const t = raw.target == null ? null : raw.target;
  if (t != null && (typeof t !== "number" || !Number.isFinite(t) || Math.abs(t) > MAX_TARGET)) problems.push("number.target must be a number, or left out");
  if (problems.length) return { score: null, problems };
  // the score is built by the same reader the page uses, so what installs reads back as itself
  return { score: readScore({ source: "run", key, label, unit: raw.unit ?? unitOfKey(key), better: raw.better, target: t }), problems: [] };
}

/** The number an export writes into a pack: a run number as saved; a goal number or none writes nothing. */
export function toPackNumber(raw: unknown): PackNumber | undefined {
  const s = readScore(raw);
  if (!s || s.source !== "run") return undefined;
  return { key: s.key, label: s.label, unit: s.unit, better: s.better, ...(s.target != null ? { target: s.target } : {}) };
}

/** A metric key in words: "open_orders" → "Open orders". */
export const keyLabel = (key: string): string => {
  const w = key.replace(/_+/g, " ").trim().replace(/\b(usd|pct)\b/g, "").replace(/\s+/g, " ").trim();
  return (w.charAt(0).toUpperCase() + w.slice(1)).slice(0, MAX_SCORE_LABEL) || key.slice(0, MAX_SCORE_LABEL);
};
/**
 * How a key's value reads, from its name and a value it took: money, a share, a count, or a plain rate. A key ending
 * in _pct is already a percent everywhere in OPERATOR (open_rate_pct is 43.48), so it reads as a plain number; a
 * share, repeat rate or margin is a fraction (0.24) and reads as a percent.
 */
export function unitOfKey(key: string, sample: number | null = null): MetricUnit {
  if (/(^|_)(usd|revenue|spend|cost|sales|aov|price)(_|$)/.test(key)) return "usd";
  if (/(^|_)(pct|percent)$/.test(key)) return "rate";
  if (/(^|_)(share|repeat_rate|margin)$/.test(key)) return "pct";
  return sample != null && !Number.isInteger(sample) ? "rate" : "count";
}

export interface ScoreInput { source?: unknown; key?: unknown; goalId?: unknown; label?: unknown; better?: unknown; target?: unknown }
/**
 * What the owner's pick saves, or why it can't. A run number must be one its runs counted in the last 30 days and
 * not a bookkeeping key; a goal must be one of its own department's. The label is short and has no links.
 */
export function planScore(i: ScoreInput, ctx: { keys: readonly { key: string; sample: number }[]; goals: readonly { id: string; title: string }[] }): { score: Score } | { error: string } {
  if (i.source === "goal") {
    const g = ctx.goals.find((x) => x.id === i.goalId);
    if (!g) return { error: "Pick one of its department’s goals." };
    const label = tidy(i.label) || tidy(g.title).slice(0, MAX_SCORE_LABEL);
    if (!okLabel(label)) return { error: `Give it a name of at most ${MAX_SCORE_LABEL} characters, with no links.` };
    return { score: { source: "goal", goalId: g.id, label } };
  }
  if (i.source !== "run") return { error: "Pick a number." };
  const key = String(i.key ?? "");
  if (!KEY.test(key)) return { error: "Pick a number its runs counted in the last 30 days." };
  if (BOOKKEEPING.has(key)) return { error: "That one is OPERATOR’s own bookkeeping. Pick a number its work counts." };
  const k = ctx.keys.find((x) => x.key === key);
  if (!k) return { error: "Pick a number its runs counted in the last 30 days." };
  const label = tidy(i.label) || keyLabel(key);
  if (!okLabel(label)) return { error: `Give it a name of at most ${MAX_SCORE_LABEL} characters, with no links.` };
  if (i.better !== "up" && i.better !== "down") return { error: "Say whether higher or lower is better." };
  const raw = tidy(i.target).replace(/[$,%\s]/g, "");
  let target: number | null = null;
  if (raw) {
    target = Number(raw);
    if (!Number.isFinite(target) || Math.abs(target) > MAX_TARGET) return { error: "The target is a number, like 5." };
    if (unitOfKey(key, k.sample) === "pct") target = target / 100; // a share typed as 40 for 40%
  }
  return { score: { source: "run", key, label, unit: unitOfKey(key, k.sample), better: i.better, target } };
}

// ---- dates in the business's time zone
// one formatter per kind and time zone: a page can format a thousand run times
const FMT = new Map<string, Intl.DateTimeFormat>();
const fmtOf = (kind: "ymd" | "day" | "clock", tz: string) => {
  const k = `${kind}|${tz}`;
  let f = FMT.get(k);
  if (!f) {
    f = kind === "ymd" ? new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" })
      : kind === "day" ? new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric" })
      : new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" });
    FMT.set(k, f);
  }
  return f;
};
const ymd = (ms: number, tz: string) => fmtOf("ymd", tz).format(ms);
const shortDay = (ms: number, tz: string) => fmtOf("day", tz).format(ms);
const clockOf = (ms: number, tz: string) => fmtOf("clock", tz).format(ms);
/** "today", "yesterday" or "on Dec 3". */
export function dayWord(ms: number, tz: string, now: number): string {
  const d = ymd(ms, tz);
  if (d === ymd(now, tz)) return "today";
  if (d === ymd(now - 864e5, tz)) return "yesterday";
  return `on ${shortDay(ms, tz)}`;
}
/** The first day of this calendar month in the business's time zone, as YYYY-MM-01. */
export const monthStart = (now: number, tz: string) => `${ymd(now, tz).slice(0, 7)}-01`;
const inMonth = (at: string, now: number, tz: string, start = monthStart(now, tz)) => { const t = Date.parse(at); return t <= now && ymd(t, tz) >= start; };

export interface RunRow { at: string; trigger: string; status: string; costUsd: number; metrics: unknown }
/** Runs that aren't its work: chats, tries, approval runs, handbook interview messages and setup runs. */
export const NOT_WORK: ReadonlySet<string> = new Set(["chat", "preview", "approval", "interview", "setup", "rollup"]);
/** A finished run of its own work: what its number and Results count (a try's numbers never move its number). */
export const workRun = (r: { trigger: string; status: string }) => !NOT_WORK.has(r.trigger) && r.status === "ok";
const val = (m: unknown, key: string): number | null => { const v = isObj(m) ? m[key] : undefined; return typeof v === "number" && Number.isFinite(v) ? v : null; };

/** Each number its work runs counted in the last 30 days and a value it took: what planScore may accept. */
export function countedKeys(runs: readonly RunRow[], now: number): { key: string; sample: number }[] {
  const from = now - 30 * 864e5, out = new Map<string, number>();
  for (const r of runs) {
    if (Date.parse(r.at) < from || !workRun(r) || !isObj(r.metrics)) continue;
    for (const [k, v] of Object.entries(r.metrics)) if (KEY.test(k) && !BOOKKEEPING.has(k) && typeof v === "number" && Number.isFinite(v) && !out.has(k)) out.set(k, v);
  }
  return [...out].map(([key, sample]) => ({ key, sample }));
}

export interface Choice { id: string; source: "run" | "goal"; key?: string; goalId?: string; label: string; now: string; unit?: MetricUnit; sample?: number }
/** What the owner can pick: each number its runs counted in the last 30 days (latest value), then its department's goals. */
export function numberChoices(runs: readonly RunRow[], goals: readonly { id: string; title: string; latest: string | null }[], tz: string, now: number, keep: string | null = null): Choice[] {
  const from = now - 30 * 864e5;
  const seen = new Map<string, { v: number; at: number }>();
  for (const r of runs) {
    const t = Date.parse(r.at);
    if (t < from || !workRun(r) || !isObj(r.metrics)) continue;
    for (const [k, v] of Object.entries(r.metrics)) {
      if (BOOKKEEPING.has(k) || !KEY.test(k) || typeof v !== "number" || !Number.isFinite(v)) continue;
      const had = seen.get(k);
      if (!had || t > had.at) seen.set(k, { v, at: t });
    }
  }
  // most recently counted first; the current pick always stays on the list
  const runChoices: Choice[] = [...seen.entries()].sort((a, b) => b[1].at - a[1].at || a[0].localeCompare(b[0])).filter(([k], i) => i < 12 || k === keep).map(([k, x]) => {
    const unit = unitOfKey(k, x.v);
    return { id: `run:${k}`, source: "run", key: k, label: keyLabel(k), now: `${metricWord(x.v, unit)} ${dayWord(x.at, tz, now)}`, unit, sample: x.v };
  });
  return [...runChoices, ...goals.map((g) => ({ id: `goal:${g.id}`, source: "goal" as const, goalId: g.id, label: `Goal: ${tidy(g.title).slice(0, 60)}`, now: g.latest ?? "Not read yet" }))];
}

// ---- its number
export type Light = "green" | "amber" | "red";
/** Green at or past the target, amber within 20% of it, red further off. Lower-is-better turns it around. */
export function light(value: number, target: number, better: Better): Light {
  const band = Math.abs(target) * 0.2;
  if (better === "up") return value >= target ? "green" : value >= target - band ? "amber" : "red";
  return value <= target ? "green" : value <= target + band ? "amber" : "red";
}
/** A goal's light comes from its own status. */
export function goalLight(status: string | null): Light | null {
  if (status === "on_track" || status === "reached" || status === "done") return "green";
  if (status === "behind") return "amber";
  if (status === "missed") return "red";
  return null;
}
const LIGHT_WORDS: Record<Light, string> = { green: "On track", amber: "Close", red: "Behind" };

export interface NumberView {
  label: string;
  /** "9", or null when nothing was counted in 30 days. */
  value: string | null;
  light: Light | null;
  /** The tile's line: "Behind · target 5 or fewer", "Down 6 since last week · no target". */
  word: string;
  /** Under the card's title: "Lower is better · target 5 or fewer · last counted today 7:02 AM". */
  about: string;
  /** "Up from 5 a week ago." */
  change: string | null;
  /** The headline over the chart (useful charts slice 1): the change on about a week before the latest, with that day; the gap to the target; how long it's been quiet. */
  head: LineHead;
  /** The chart, worked out in code (core/chart-rules.ts lineView); null with no readings. visx scales it. */
  chart: LineView | null;
  /** Where it comes from, in words. */
  source: string;
}
const NO_HEAD: NumberView["head"] = { change: null, gap: null, badge: null };

/** A value as the card says it: a count with fractions (runway months) keeps one decimal instead of rounding. */
const wordFor = (unit: MetricUnit, values: readonly number[]) => {
  const dec = decimalsOf(values);
  return unit === "count" && dec > 0 ? (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: dec }) : (n: number) => metricWord(n, unit);
};
/** A reading as the chart labels it: every reading with the same decimals (1.0 beside 2.3). */
const readingFor = (unit: MetricUnit, values: readonly number[]) => {
  const dec = decimalsOf(values);
  return unit === "count" && dec > 0 ? (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec }) : (n: number) => metricWord(n, unit);
};

/** The headline and chart of a series (core/chart-rules.ts): the week's change, the gap to the target, the quiet stretch. */
function headAndChart(series: readonly { t: number; v: number }[], x: { target: number | null; better: Better | null; word: (n: number) => string; reading?: (n: number) => string; tz: string; now: number; why: QuietWhy | null }): Pick<NumberView, "head" | "chart"> {
  const day = (ms: number) => shortDay(ms, x.tz);
  if (!series.length) return { head: NO_HEAD, chart: null };
  return {
    head: lineHead(series, { target: x.target, better: x.better, word: x.word, dayWord: day, now: x.now }),
    chart: lineView({ pts: series, now: x.now, target: x.target, better: x.better, word: x.word, reading: x.reading, dayWord: day, quietWhy: x.why, withTime: (ms) => `${day(ms)}, ${clockOf(ms, x.tz)}` }),
  };
}

const targetWords = (t: number, unit: MetricUnit, better: Better) => `target ${metricWord(t, unit)} ${better === "up" ? "or more" : "or fewer"}`;
function changeWords(now: number, then: number | null, unit: MetricUnit): { short: string; long: string } | null {
  if (then == null) return null;
  if (then === now) return { short: "Same as last week", long: "Same as a week ago." };
  const d = Math.abs(now - then), up = now > then;
  const dw = unit === "pct" ? `${Math.round(d * 1000) / 10} pts` : metricWord(d, unit);
  return { short: `${up ? "Up" : "Down"} ${dw} since last week`, long: `${up ? "Up" : "Down"} from ${metricWord(then, unit)} a week ago.` };
}

/** A number its runs count: the latest value, its light against the target, the change on a week ago and 30 days of it. */
export function runNumberView(s: Extract<Score, { source: "run" }>, runs: readonly RunRow[], tz: string, now: number, why: Omit<QuietWhy, "lastRunAt"> | null = null): NumberView {
  const from = now - 30 * 864e5;
  const series = runs.filter(workRun).map((r) => ({ t: Date.parse(r.at), v: val(r.metrics, s.key) })).filter((p): p is { t: number; v: number } => p.v != null && p.t >= from && p.t <= now).sort((a, b) => a.t - b.t);
  const better = s.better === "up" ? "Higher is better" : "Lower is better";
  const base = { label: s.label, source: "Counted in code from what its runs read, on each run." };
  if (!series.length) return { ...base, value: null, light: null, word: "Not counted in 30 days", about: [better, s.target != null ? targetWords(s.target, s.unit, s.better) : "no target"].join(" · "), change: null, head: NO_HEAD, chart: null };
  const last = series[series.length - 1];
  const ch = changeWords(last.v, weekAgoOf(series, last.t, now), s.unit);
  const lt = s.target != null ? light(last.v, s.target, s.better) : null;
  const word = lt && s.target != null ? `${LIGHT_WORDS[lt]} · ${targetWords(s.target, s.unit, s.better)}` : `${ch ? `${ch.short} · ` : ""}no target`;
  const about = [better, s.target != null ? targetWords(s.target, s.unit, s.better) : "no target", `last counted ${dayWord(last.t, tz, now)} ${clockOf(last.t, tz)}`].join(" · ");
  const w = wordFor(s.unit, series.map((p) => p.v));
  // its last work run, finished or not, says whether it ran at all since the last reading
  const lastRun = runs.filter((r) => !NOT_WORK.has(r.trigger)).reduce<number | null>((m, r) => { const t = Date.parse(r.at); return Number.isFinite(t) && t <= now && (m == null || t > m) ? t : m; }, null);
  const rd = readingFor(s.unit, series.map((p) => p.v));
  const hc = headAndChart(series, { target: s.target, better: s.better, word: w, reading: rd, tz, now, why: why ? { ...why, lastRunAt: lastRun } : null });
  return { ...base, value: rd(last.v), light: lt, word, about, change: ch?.long ?? null, ...hc };
}

/** One of its department's goals: its saved daily readings, with the light from the goal's own status. */
export function goalNumberView(s: Extract<Score, { source: "goal" }>, goal: { title: string; target: number | null; unit: Unit; paused?: boolean; better?: Better } | null, readings: readonly { day: string; value: number; status: string }[], tz: string, now: number, orgOn: boolean | null = null): NumberView {
  const from = now - 30 * 864e5;
  const base = { label: s.label, source: "Your department goal, read in code once a day." };
  if (!goal) return { ...base, value: null, light: null, word: "Its goal was closed. Pick another number.", about: "Goal", change: null, head: NO_HEAD, chart: null };
  const series = readings.map((r) => ({ t: Date.parse(`${r.day}T12:00:00Z`), v: r.value, status: r.status })).filter((p) => p.t >= from - 864e5).sort((a, b) => a.t - b.t);
  const tgt = goal.target != null ? `target ${fmt(goal.target, goal.unit)}` : "no target";
  if (!series.length) return { ...base, value: null, light: null, word: `Not read yet · ${tgt}`, about: `Goal · ${tgt}`, change: null, head: NO_HEAD, chart: null };
  const last = series[series.length - 1];
  const lt = goal.paused ? null : goalLight(last.status);
  const st = goal.paused ? "Paused" : STATUS_WORDS[last.status as GoalStatus] ?? null;
  const weekAgo = weekAgoOf(series, last.t, now);
  const ch = weekAgo == null ? null : weekAgo === last.v ? "Same as a week ago." : `${last.v > weekAgo ? "Up" : "Down"} from ${fmt(weekAgo, goal.unit)} a week ago.`;
  // a goal's readings are saved by the scheduler each morning while the business is on; a paused goal saves none
  const why: QuietWhy | null = orgOn === false ? { orgOn: false, onDuty: null, lastRunAt: null, name: null } : null;
  const hc = headAndChart(series, { target: goal.paused ? null : goal.target, better: goal.better ?? "up", word: (n) => fmt(n, goal.unit), tz, now, why });
  if (hc.chart?.quiet && !why) hc.chart.quiet.sub = goal.paused ? "The goal is paused" : "No reading was saved";
  return { ...base, value: fmt(last.v, goal.unit), light: lt, word: [st, tgt].filter(Boolean).join(" · "), about: [`Goal`, tgt, `read ${dayWord(last.t, tz, now)}`].join(" · "), change: ch, ...hc };
}

/** The reading about a week ago (5 to 9 days back), when the latest is from this week; else null. */
function weekAgoOf(series: readonly { t: number; v: number }[], lastT: number, now: number): number | null {
  if (lastT < now - 7 * 864e5) return null;
  return [...series].reverse().find((p) => p.t <= now - 5 * 864e5 && p.t >= now - 9 * 864e5)?.v ?? null;
}

// ---- cost
export interface CostView { value: string; sub: string;
  /** One column a day for the whole month (days still to come as stubs), its daily budget and its headline (core/chart-rules.ts costColumns). */
  chart: { view: ColView; head: ColHead } | null; line: string; claude: boolean }
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const usd = (n: number) => `$${(Math.round(n * 100) / 100).toFixed(2)}`;
const budgetWord = (b: number) => `$${b % 1 ? b.toFixed(2) : b.toFixed(0)}`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
/** What its runs cost this calendar month: total, per run, against its daily budget, and one bar a day. */
export function costView(runs: readonly RunRow[], x: { budget: number; claude: boolean; tz: string; now: number; capped?: boolean }): CostView {
  const start = monthStart(x.now, x.tz);
  const mine = runs.filter((r) => inMonth(r.at, x.now, x.tz, start));
  const n = mine.length;
  const day = Number(ymd(x.now, x.tz).slice(8));
  if (x.claude) return { value: "Claude plan", sub: `${plural(n, "run")} this month`, chart: null, line: `${plural(n, "run")} this month. Its runs bill to your Claude plan, so OPERATOR shows no cost.`, claude: true };
  const cents = mine.reduce((s, r) => s + Math.round((Number(r.costUsd) || 0) * 100), 0);
  const total = cents / 100;
  const perDay = Array.from({ length: day }, () => 0);
  for (const r of mine) { const d = Number(ymd(Date.parse(r.at), x.tz).slice(8)); if (d >= 1 && d <= day) perDay[d - 1] += Math.round((Number(r.costUsd) || 0) * 100); }
  const top = Math.max(...perDay, 0);
  const [y, m] = ymd(x.now, x.tz).split("-").map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const per = n ? usd(total / n) : null;
  return {
    value: usd(total),
    sub: [per ? `${per} a run` : "No runs yet", `budget ${budgetWord(x.budget)} a day`].join(" · "),
    chart: costColumns(Array.from({ length: days }, (_, i) => (i < day ? perDay[i] : null)), {
      budget: x.budget, monthWord: MONTHS[m - 1], dayWord: (d) => `${MONTHS[m - 1].slice(0, 3)} ${d}`,
    }),
    line: [plural(n, "run"), ...(per ? [`${per} a run`] : []), ...(top ? [`priciest day ${usd(top / 100)}`] : [])].join(" · ") + (x.capped ? ". Counted from its newest runs only: it ran more than the page reads." : ""),
    claude: false,
  };
}

// ---- approvals
export interface ApprovalsView { value: string; sub: string; asIs: number; edited: number; turnedDown: number; total: number }
/** Its drafts an approver decided in the last 30 days: as-is, edited, turned down. */
export function approvalsView(decided: readonly { status: string; at: string }[], now: number, holdsWrites: boolean): ApprovalsView {
  const from = now - 30 * 864e5;
  const last = decided.filter((d) => { const t = Date.parse(d.at); return t >= from && t <= now; });
  const asIs = last.filter((d) => d.status === "approved").length, edited = last.filter((d) => d.status === "edited").length, turnedDown = last.filter((d) => d.status === "rejected").length;
  const total = asIs + edited + turnedDown;
  if (!total) return { value: "No approvals yet", sub: holdsWrites ? "Nothing decided in 30 days" : "It only reads for now", asIs, edited, turnedDown, total };
  return { value: `${asIs} of ${total}`, sub: ["went through as-is", ...(edited ? [`${edited} edited`] : []), ...(turnedDown ? [`${turnedDown} turned down`] : [])].join(" · "), asIs, edited, turnedDown, total };
}

/** Where one action it holds stands on the trust ladder, in words. OPERATOR never moves it by itself. */
export function trustLine(level: Level, s: Standing): string {
  if (level !== "draft") return `${LEVEL_WORDS[level]}: it goes ahead without asking first.`;
  if (s.kind === "owner") return "Only you move this one up.";
  if (s.kind === "top") return "It’s as far as it goes.";
  if (s.kind === "offer") return `${s.clean} of its last ${TRUST.window} clean. OPERATOR suggests Allow.`;
  const base = s.decided >= TRUST.window ? `${s.clean} of its last ${TRUST.window} clean.` : `${s.clean} of ${s.decided} clean so far.`;
  return `${base} OPERATOR can suggest Allow at ${TRUST.needed} of ${TRUST.window}.${s.blocked ? " A wrong or against-policy turn-down holds it back." : ""}`;
}

// ---- results
export interface ResultsView { value: string; sub: string; done: number; failed: number; rows: { label: string; value: string }[] }
/** What it got done this month: runs finished and failed, actions applied, reports sent, and your ratings. */
export function resultsView(x: { runs: readonly RunRow[]; applied: readonly { label: string; at: string }[]; ratings: readonly { verdict: string; at: string }[]; tz: string; now: number }): ResultsView {
  const start = monthStart(x.now, x.tz);
  const runs = x.runs.filter((r) => inMonth(r.at, x.now, x.tz, start) && !NOT_WORK.has(r.trigger));
  const done = runs.filter((r) => r.status === "ok").length, failed = runs.filter((r) => r.status === "failed").length;
  const reports = runs.reduce((n, r) => n + (val(r.metrics, "reports_sent") ?? 0), 0);
  const byLabel = new Map<string, number>();
  for (const a of x.applied) if (inMonth(a.at, x.now, x.tz, start)) byLabel.set(a.label, (byLabel.get(a.label) ?? 0) + 1);
  const acted = [...byLabel.entries()].sort((a, b) => b[1] - a[1]);
  const actions = acted.reduce((n, [, c]) => n + c, 0);
  const rated = x.ratings.filter((r) => inMonth(r.at, x.now, x.tz, start));
  const good = rated.filter((r) => r.verdict === "good").length, not = rated.length - good;
  const lead = actions ? `${actions} done` : reports ? `${plural(reports, "report")} sent` : null;
  return {
    value: plural(done, "run"),
    sub: [...(lead ? [lead] : []), `${failed} failed`].join(" · "),
    done, failed,
    rows: [
      { label: "Runs done", value: String(done) },
      { label: "Failed", value: String(failed) },
      ...acted.slice(0, 4).map(([label, c]) => ({ label, value: String(c) })),
      ...(reports ? [{ label: "Reports sent", value: String(reports) }] : []),
      { label: "Your ratings", value: rated.length ? `${good} useful · ${not} not this` : "None yet" },
    ],
  };
}

/**
 * A retire hint (hire, train and retire slice 3): its number was red at every reading of the last 30 days, with a reading
 * at least 25 days old so a new number isn't judged early. A number with no target, or a paused goal, never is.
 */
export function numberRed30(picked: Score | null, runs: readonly RunRow[], goal: { target: number | null; paused?: boolean } | null, readings: readonly { day: string; status: string }[], now: number): boolean {
  const from = now - 30 * 864e5, early = now - 25 * 864e5;
  if (picked?.source === "run") {
    const target = picked.target;
    if (target == null) return false;
    const pts = runs.filter(workRun).map((r) => ({ t: Date.parse(r.at), v: val(r.metrics, picked.key) })).filter((p): p is { t: number; v: number } => p.v != null && p.t >= from && p.t <= now);
    return pts.some((p) => p.t <= early) && pts.every((p) => light(p.v, target, picked.better) === "red");
  }
  if (picked?.source === "goal") {
    if (!goal || goal.paused || goal.target == null) return false;
    const pts = readings.map((r) => ({ t: Date.parse(`${r.day}T12:00:00Z`), status: r.status })).filter((p) => p.t >= from && p.t <= now);
    return pts.some((p) => p.t <= early) && pts.every((p) => goalLight(p.status) === "red");
  }
  return false;
}

// ---- the Scoreboard card (slice 2): a row per agent on the Company and department Overviews

/** One agent as the Scoreboard card shows it: its number with its light, cost this month, approvals and results. */
export interface ScoreRow {
  id: string; name: string; initial: string; hue: string;
  /** "Orders clerk · Orders and stock", or "· runs in Claude". */
  job: string;
  onDuty: boolean;
  /** It runs in Claude: its number is what the session reported. */
  claude: boolean;
  light: Light | null;
  /** "9", or null when it has no number yet or nothing was counted in 30 days. */
  value: string | null;
  /** What the number is, after the value: "orders waiting to ship". */
  what: string;
  /** "Behind · target 5 or fewer", coloured by `light`. */
  sub: string;
  cost: string; costSub: string;
  appr: string; apprSub: string;
  res: string; resSub: string;
  /** Its stage as a chip (hire, train and retire slice 3), in place of the old Off duty chip; null before the migration. */
  chip: { word: string; tone: "new" | "train" | "ready" | "own" } | null;
  /** In training: the run waiting for a rating, and whether training is done. */
  ask: { id: string; at: string } | null;
  ready: boolean;
  /** OPERATOR's retire suggestion, in words, or null (never while snoozed by Keep). */
  hint: string | null;
}

export interface BoardInput {
  id: string; name: string; role: string; hue: string; dept: string | null; onDuty: boolean; claude: boolean; budget: number; holdsWrites: boolean;
  picked: Score | null; runs: readonly RunRow[]; capped?: boolean;
  /** Its number is a goal and the goals couldn't be read this time (never shown as a closed goal). */
  goalUnread?: boolean;
  /** The goal its number names, if it names one (null when that goal is gone). */
  goal: { title: string; target: number | null; unit: Unit; paused: boolean } | null;
  readings: readonly { day: string; value: number; status: string }[];
  decided: readonly { status: string; at: string }[];
  applied: readonly { label: string; at: string }[];
  ratings: readonly { verdict: string; at: string }[];
  tz: string; now: number;
  /** Hire, train and retire slice 3, worked out in core/scoreboard.ts with core/lifecycle-rules.ts. */
  life?: { chip: ScoreRow["chip"]; ask: ScoreRow["ask"]; ready: boolean; hint: string | null };
}

/** "Orders waiting to ship" after a value reads "orders waiting to ship"; "SEO pages" keeps its capitals. */
export const lowerFirst = (s: string) => (s.length > 1 && s[1] === s[1].toLowerCase() ? s[0].toLowerCase() + s.slice(1) : s);

/** A Scoreboard row from rows already read, with the same views (and words) as the agent page's tiles. */
/** One agent's scoreboard line as OPERATOR's MCP returns it (list_agents, get_agent; slice 3): the row's own words, read only. */
export interface ScoreLine { number: string; light: "on track" | "close" | "behind" | null; how: string; counted_from: string; cost_this_month: string; approvals: string; results: string }
const LIGHT_MCP = { green: "on track", amber: "close", red: "behind" } as const;
export function scoreLine(r: ScoreRow): ScoreLine {
  return {
    number: r.value != null ? `${r.value} ${r.what}` : r.what,
    light: r.light ? LIGHT_MCP[r.light] : null,
    how: r.sub,
    // an agent that runs in Claude: its numbers are what its session reported with finish_run, not counted by OPERATOR
    counted_from: r.claude ? "what its Claude session reported" : "its runs' tool results, counted in code",
    cost_this_month: `${r.cost} (${r.costSub})`,
    approvals: `${r.appr} (${r.apprSub})`,
    results: `${r.res} (${r.resSub})`,
  };
}
/** What list_agents and get_agent say beside the line: only a person picks the number, in OPERATOR. */
export const SCORE_NOTE = "The scoreboard is worked out in code from saved runs (counted_from says where an agent's number came from). Only a person picks or changes an agent's number, on its page in OPERATOR; no tool can, and the number never changes what an agent may do.";

export function boardRow(x: BoardInput): ScoreRow {
  const base = {
    id: x.id, name: x.name, initial: (x.name.trim()[0] ?? "?").toUpperCase(), hue: x.hue, onDuty: x.onDuty, claude: x.claude,
    job: [x.role, x.claude ? "runs in Claude" : x.dept].filter(Boolean).join(" · "),
  };
  let n: NumberView | null = null;
  if (x.picked?.source === "run") n = runNumberView(x.picked, x.runs, x.tz, x.now);
  else if (x.picked?.source === "goal" && x.goalUnread) n = { label: x.picked.label, value: null, light: null, word: "Its goal can’t be read right now", about: "Goal", change: null, head: NO_HEAD, chart: null, source: "" };
  else if (x.picked?.source === "goal") n = goalNumberView(x.picked, x.goal, x.readings, x.tz, x.now);
  const cost = costView(x.runs, { budget: x.budget, claude: x.claude, tz: x.tz, now: x.now, capped: x.capped });
  const ap = approvalsView(x.decided, x.now, x.holdsWrites);
  const res = resultsView({ runs: x.runs, applied: x.applied, ratings: x.ratings, tz: x.tz, now: x.now });
  return {
    ...base,
    light: n?.light ?? null,
    value: n?.value ?? null,
    what: n ? lowerFirst(n.label) : "No number yet",
    sub: n ? n.word : "Not picked yet",
    cost: cost.value,
    // "$0.08 a run" or "No runs yet" (the tile's budget part stays on the agent page); "12 runs this month" in Claude
    // past the read cap it says the cost is counted from its newest runs only
    costSub: (cost.claude ? cost.sub : cost.sub.split(" · ")[0]) + (x.capped && !cost.claude ? " · newest runs only" : ""),
    appr: ap.total ? `${ap.asIs} of ${ap.total} as-is` : "No approvals",
    apprSub: ap.total ? ([ap.edited ? `${ap.edited} edited` : "", ap.turnedDown ? `${ap.turnedDown} turned down` : ""].filter(Boolean).join(", ") || "None edited") : x.holdsWrites ? "Nothing decided in 30 days" : "Reads only",
    res: res.value, resSub: res.sub,
    chip: x.life?.chip ?? null, ask: x.life?.ask ?? null, ready: x.life?.ready ?? false, hint: x.life?.hint ?? null,
  };
}

/** Behind first, then close, then no light (no target, or no number yet), then on track. */
const RANK: Record<Light | "none", number> = { red: 0, amber: 1, none: 2, green: 3 };
/**
 * The card's order: on duty before off duty, then behind, close, no target, on track; within each, a row with a
 * value before one without, then by name.
 */
export function sortRows(rows: readonly ScoreRow[]): ScoreRow[] {
  return [...rows].sort((a, b) =>
    Number(!a.onDuty) - Number(!b.onDuty)
    || RANK[a.light ?? "none"] - RANK[b.light ?? "none"]
    || Number(a.value == null) - Number(b.value == null)
    || a.name.localeCompare(b.name));
}

/** The Company card shows only agents on duty (decided 2026-12-07); a department's shows all of its own. */
export const companyRows = (rows: readonly ScoreRow[]): ScoreRow[] => sortRows(rows.filter((r) => r.onDuty));

/** The header's counts: behind, close, on track. */
export function boardCounts(rows: readonly ScoreRow[]): { behind: number; close: number; onTrack: number } {
  return { behind: rows.filter((r) => r.light === "red").length, close: rows.filter((r) => r.light === "amber").length, onTrack: rows.filter((r) => r.light === "green").length };
}
