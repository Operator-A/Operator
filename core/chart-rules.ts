// What a line chart shows besides its line (docs/charts.md, useful charts slice 1, decided 2026-12-09): the range it
// fits to, whether a target is drawn or only named, where readings are missing, the quiet stretch up to today, the
// headline change and the gap to the target. Pure: no database, no network, no model, so `npm run check:charts` tests
// it. The chart (dashboard/components/charts.tsx) only scales what these return.

export type Better = "up" | "down";
export interface Reading { t: number; v: number }

const DAY = 864e5;
/** Readings further apart than this are joined by a dotted line: the days between had none. */
export const GAP_DAYS = 2;
/** No reading for more than this many days and the stretch up to today is shaded as quiet. */
export const QUIET_DAYS = 2;

/**
 * The value range a line fits to. From the readings alone, opened a little each way; it starts at 0 when the readings
 * are all positive and 0 is close (within one span below the lowest), so a small number isn't read as a big swing.
 * The target is drawn only when fitting it in leaves the readings at least half the height (target within the
 * readings' range doubled); otherwise it is named off the chart ("above" or "below") and `all` is the range with it,
 * for Show the target.
 */
export function fitRange(values: readonly number[], target: number | null): { lo: number; hi: number; targetOff: "above" | "below" | null; all: { lo: number; hi: number } | null } {
  const vs = values.filter(Number.isFinite);
  if (!vs.length) return { lo: 0, hi: target != null && target > 0 ? target : 1, targetOff: null, all: null };
  let lo = Math.min(...vs), hi = Math.max(...vs);
  const flat = hi === lo;
  const span = flat ? Math.max(Math.abs(hi) * 0.2, 1) : hi - lo;
  if (flat) { lo -= span / 2; hi += span / 2; }
  if (lo >= 0 && Math.min(...vs) - span <= 0) lo = 0;
  else lo -= span * 0.1;
  hi += span * 0.1;
  if (target == null || !Number.isFinite(target)) return { lo, hi, targetOff: null, all: null };
  const withT = { lo: Math.min(lo, target), hi: Math.max(hi, target * (target > hi ? 1.05 : 1)) };
  if (withT.hi - withT.lo <= 2 * (hi - lo)) return { lo: withT.lo, hi: withT.hi, targetOff: null, all: null };
  return { lo, hi, targetOff: target > hi ? "above" : "below", all: withT };
}

/** The readings split where days are missing: solid runs of readings, and the pairs a dotted line joins across a gap. */
export function splitGaps<T extends Reading>(pts: readonly T[], gapDays = GAP_DAYS): { runs: T[][]; gaps: [T, T][] } {
  const runs: T[][] = [], gaps: [T, T][] = [];
  let cur: T[] = [];
  pts.forEach((p, i) => {
    const prev = pts[i - 1];
    if (prev && p.t - prev.t > gapDays * DAY) { runs.push(cur); gaps.push([prev, p]); cur = []; }
    cur.push(p);
  });
  if (cur.length) runs.push(cur);
  return { runs, gaps };
}

/** Why a number has gone quiet, from what code knows. */
export interface QuietWhy { orgOn: boolean | null; onDuty: boolean | null; lastRunAt: number | null; name: string | null }
/**
 * The quiet stretch: from the last reading up to now, when that is more than QUIET_DAYS days. Its words say how long
 * and, where code knows, why: the business is switched off, the agent is off duty, it hasn't run, or its runs since
 * didn't count the number.
 */
export function quiet(lastT: number | null, now: number, why: QuietWhy | null, dayWord: (ms: number) => string): { from: number; days: number; badge: string; title: string; sub: string | null } | null {
  if (lastT == null || now - lastT <= QUIET_DAYS * DAY) return null;
  const days = Math.floor((now - lastT) / DAY);
  const who = why?.name ?? "It";
  let sub: string | null = null;
  if (why) {
    if (why.orgOn === false) sub = "Your business is switched off";
    else if (why.onDuty === false) sub = `${who} is off duty`;
    else if (why.lastRunAt == null || why.lastRunAt <= lastT + 60_000) sub = `${who} hasn’t run since then`;
    else sub = `${who}’s runs since then didn’t count it`;
  }
  return { from: lastT, days, badge: `No reading for ${days} days`, title: `No readings since ${dayWord(lastT)}`, sub };
}

/**
 * The headline change: the latest reading against the one about a week before it (5 to 9 days earlier, the nearest
 * to 7), with that reading's day, so a chart that went quiet doesn't pretend the change is this week's.
 */
export function weekChange(pts: readonly Reading[]): { from: Reading; delta: number } | null {
  const last = pts[pts.length - 1];
  if (!last) return null;
  let best: Reading | null = null;
  for (const p of pts) {
    const back = (last.t - p.t) / DAY;
    if (back < 5 || back > 9) continue;
    if (!best || Math.abs(back - 7) < Math.abs((last.t - best.t) / DAY - 7)) best = p;
  }
  return best ? { from: best, delta: last.v - best.v } : null;
}

/** Whether a move is good or bad for this number: up is good when higher is better. */
export const moveTone = (delta: number, better: Better): "good" | "bad" | null => (delta === 0 ? null : (delta > 0) === (better === "up") ? "good" : "bad");

/**
 * The gap to the target in words, and whether it's met: "11 short of the target of 12", "1 over the target of 6",
 * "At the target of 5". `word` formats a value as the card does.
 */
export function gapWords(value: number, target: number, better: Better, word: (n: number) => string): { text: string; met: boolean } {
  const d = value - target;
  if (Math.abs(d) < 1e-9) return { text: `At the target of ${word(target)}`, met: true };
  const met = better === "up" ? d > 0 : d < 0;
  if (better === "up") return { text: `${word(Math.abs(d))} ${d < 0 ? "short of" : "over"} the target of ${word(target)}`, met };
  return { text: `${word(Math.abs(d))} ${d > 0 ? "over" : "under"} the target of ${word(target)}`, met };
}

/** How many decimals the readings need: none for whole numbers, one when any reading has a fraction. */
export const decimalsOf = (values: readonly number[]): 0 | 1 | 2 => {
  if (values.every((v) => Number.isInteger(v))) return 0;
  return values.every((v) => Math.abs(v) >= 1 || Math.round(v * 10) === v * 10) ? 1 : 2;
};

/** One point as the chart and its hover show it: when, its value, and words already formatted in code. */
export interface LinePt { t: number; v: number; day: string; value: string; note: string | null }
/**
 * Everything a line chart draws, worked out in code: its points, the time and value range, the target (drawn, or
 * named off the chart with the range that fits it in), the quiet stretch, the date ticks and the latest point's tone.
 */
export interface LineView {
  pts: LinePt[]; xFrom: number; xTo: number; lo: number; hi: number;
  target: number | null; targetWord: string | null; targetOff: "above" | "below" | null; all: { lo: number; hi: number } | null;
  quiet: { from: number; title: string; sub: string | null } | null;
  xTicks: { t: number; label: string }[]; decimals: 0 | 1 | 2; lastTone: "good" | "bad" | null; better: Better | null;
}

/**
 * A line's view over `days` days up to now. `word` formats a value as the card says it, `dayWord` a time as a short
 * day ("Nov 27"); each point's hover note is its gap to the target, when there is one.
 */
export function lineView(x: {
  pts: readonly Reading[]; now: number; days?: number; target: number | null; better: Better | null;
  word: (n: number) => string; dayWord: (ms: number) => string; quietWhy?: QuietWhy | null; withTime?: (ms: number) => string;
  /** How a reading is labelled, when it differs from `word` (every reading with the same decimals). */
  reading?: (n: number) => string;
}): LineView {
  const days = x.days ?? 30;
  const xFrom = x.now - days * DAY;
  const pts = x.pts.filter((p) => p.t >= xFrom && p.t <= x.now && Number.isFinite(p.v)).sort((a, b) => a.t - b.t);
  const range = fitRange(pts.map((p) => p.v), x.target);
  const last = pts[pts.length - 1];
  const q = quiet(last?.t ?? null, x.now, x.quietWhy ?? null, x.dayWord);
  const tone = (v: number) => (x.target == null || x.better == null ? null : gapWords(v, x.target, x.better, x.word).met || Math.abs(v - x.target) < 1e-9 ? "good" : "bad");
  return {
    pts: pts.map((p) => ({
      t: p.t, v: p.v, day: (x.withTime ?? x.dayWord)(p.t), value: (x.reading ?? x.word)(p.v),
      note: x.target != null && x.better != null ? gapWords(p.v, x.target, x.better, x.word).text : null,
    })),
    xFrom, xTo: x.now, lo: range.lo, hi: range.hi,
    target: x.target, targetWord: x.target != null ? `Target ${x.word(x.target)}` : null, targetOff: range.targetOff, all: range.all,
    quiet: q ? { from: q.from, title: q.title, sub: q.sub } : null,
    // a tick a week, from the first day of the window
    xTicks: Array.from({ length: Math.floor(days / 7) + 1 }, (_, i) => xFrom + i * 7 * DAY).filter((t) => t <= x.now).map((t) => ({ t, label: x.dayWord(t) })),
    decimals: decimalsOf(pts.map((p) => p.v)), lastTone: last ? tone(last.v) : null, better: x.better,
  };
}

/** The headline over a line chart: the week's change (with its day and whether it's good), the gap to the target, the quiet badge. */
export interface LineHead { change: { text: string; tone: "good" | "bad" | null } | null; gap: { text: string; met: boolean } | null; badge: string | null }
export function lineHead(pts: readonly Reading[], x: { target: number | null; better: Better | null; word: (n: number) => string; dayWord: (ms: number) => string; now: number }): LineHead {
  const last = pts[pts.length - 1];
  if (!last) return { change: null, gap: null, badge: null };
  const wc = weekChange(pts);
  const change = wc ? { text: wc.delta === 0 ? `Same as ${x.dayWord(wc.from.t)}` : `${wc.delta > 0 ? "↑" : "↓"} ${x.word(Math.abs(wc.delta))} from ${x.dayWord(wc.from.t)}`, tone: x.better ? moveTone(wc.delta, x.better) : null } : null;
  const gap = x.target != null && x.better ? gapWords(last.v, x.target, x.better, x.word) : null;
  return { change, gap, badge: quiet(last.t, x.now, null, x.dayWord)?.badge ?? null };
}
