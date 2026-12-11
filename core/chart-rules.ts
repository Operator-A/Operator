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

// ---- column charts (useful charts slice 2, decided 2026-12-09): counts and money per day

/** One part of a column (stacked from the bottom) and the CSS class that colors it. */
export interface ColPart { v: number; cls: string }
/**
 * One day's column: its parts, or a kind with no value: "gap" (nothing saved that day, drawn as a dashed stub) or
 * "blank" (a day still to come, a low gray stub). `value` and `note` are what its hover says.
 */
export interface Col { key: string; day: string; parts: ColPart[]; kind?: "gap" | "blank"; faded?: boolean; today?: boolean; value: string; note: string | null }
/** A level line across the chart (an average, a daily budget), from column `from` to the end, labelled at the right. */
export interface ColRef { v: number; word: string; cls: string; from: number }
export interface ColView {
  cols: Col[];
  /** The top of the values drawn: the tallest column, a drawn line or the average, whichever is higher. */
  hi: number;
  refs: ColRef[];
  /** A line too far above the columns to draw without flattening them, named instead ("Budget $5.00 a day"). */
  refOff: string | null;
  /** A 7-day average, one point per column index from where it can be worked out. */
  avg: { i: number; v: number }[];
  xTicks: { i: number; label: string }[];
  money: boolean;
}
export interface ColHead { big: string; sub: string; change: { text: string; tone: "good" | "bad" | null } | null; extra: string | null; bad: string | null }

const usd0w = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const usd2w = (n: number) => `$${(Math.round(n * 100) / 100).toFixed(2)}`;
const total = (c: Col) => c.parts.reduce((t, p) => t + Math.max(0, p.v), 0);
/** Ticks at the first column, the middle one and the last ("Today" when the last column is today). */
const threeTicks = (cols: readonly Col[], lastWord = "Today") =>
  cols.length ? [{ i: 0, label: cols[0].day }, ...(cols.length > 2 ? [{ i: Math.floor((cols.length - 1) / 2), label: cols[Math.floor((cols.length - 1) / 2)].day }] : []), { i: cols.length - 1, label: lastWord }] : [];
/** A line is drawn when it sits within 2.5x the tallest column (or there are no columns yet); else it is named. */
export const REF_ROOM = 2.5;

/** The view's top from its columns, drawn lines and average. */
function topOf(cols: readonly Col[], refs: readonly ColRef[], avg: readonly { v: number }[]): number {
  return Math.max(0, ...cols.map(total), ...refs.map((r) => r.v), ...avg.map((a) => a.v));
}

/**
 * Runs per day (a department's Overview): finished and failed stacked, the week before faded, the last 7 days'
 * average as a line over them, and the headline: runs in the last 7 days, the change on the 7 before, failures.
 */
export function runsColumns(bars: readonly { key: string; finished: number; failed: number }[], dayWord: (key: string) => string): { view: ColView; head: ColHead } {
  const n = bars.length, wk = Math.min(7, n);
  const cols: Col[] = bars.map((b, i) => {
    const t = b.finished + b.failed;
    return {
      key: b.key, day: dayWord(b.key), faded: i < n - wk, today: i === n - 1,
      parts: [{ v: b.finished, cls: "ok" }, { v: b.failed, cls: "bad" }],
      value: `${t} run${t === 1 ? "" : "s"}`, note: t ? `${b.finished} finished${b.failed ? ` · ${b.failed} failed` : ""}` : null,
    };
  });
  const sum = (from: number, to: number) => bars.slice(from, to).reduce((s, b) => s + b.finished + b.failed, 0);
  const now = sum(n - wk, n), before = n >= 2 * wk ? sum(n - 2 * wk, n - wk) : null;
  const failed = bars.slice(n - wk).reduce((s, b) => s + b.failed, 0);
  const avg = now / Math.max(1, wk);
  const refs: ColRef[] = now > 0 ? [{ v: avg, word: `avg ${Math.round(avg * 10) / 10}/day`, cls: "avg", from: n - wk }] : [];
  const d = before == null ? null : now - before;
  return {
    view: { cols, hi: topOf(cols, refs, []), refs, refOff: null, avg: [], xTicks: threeTicks(cols), money: false },
    head: {
      big: String(now), sub: "runs in the last 7 days",
      change: d == null ? null : { text: d === 0 ? "Same as the week before" : `${d > 0 ? "↑" : "↓"} ${Math.abs(d)} vs the week before`, tone: d > 0 ? "good" : null },
      extra: null, bad: failed ? `${failed} failed` : null,
    },
  };
}

/**
 * A number per day that adds up (revenue, orders): one column a day, a dashed stub for a day with nothing saved
 * (never drawn as 0), a 7-day average line through the noise, and the headline: the total, its change on the same
 * number of days before (when at least half of those were saved), and the best day. `days` is oldest first and may
 * start with the days before the window, which feed the average and the change.
 */
export function flowColumns(days: readonly { key: string; v: number | null }[], x: { window: number; money: boolean; noun: string; dayWord: (key: string) => string }): { view: ColView; head: ColHead } {
  const word = x.money ? usd0w : (n: number) => Math.round(n).toLocaleString("en-US");
  const shown = days.slice(-x.window), lead = days.length - shown.length;
  const prior = lead >= x.window ? days.slice(lead - x.window, lead) : null;
  const cols: Col[] = shown.map((d, i) => d.v == null
    ? { key: d.key, day: x.dayWord(d.key), kind: "gap", parts: [], today: i === shown.length - 1, value: "No reading", note: "Nothing was saved that day" }
    : { key: d.key, day: x.dayWord(d.key), parts: [{ v: d.v, cls: "ok" }], today: i === shown.length - 1, value: word(d.v), note: null });
  // the average of the saved days among the last 7 up to each day, once at least 3 of them were saved
  const avg: { i: number; v: number }[] = [];
  shown.forEach((_, i) => {
    const at = lead + i, win = days.slice(Math.max(0, at - 6), at + 1).map((d) => d.v).filter((v): v is number => v != null);
    if (win.length >= 3) avg.push({ i, v: win.reduce((s, v) => s + v, 0) / win.length });
  });
  const saved = shown.filter((d) => d.v != null) as { key: string; v: number }[];
  const sum = saved.reduce((s, d) => s + d.v, 0);
  const priorSaved = prior?.filter((d) => d.v != null) as { key: string; v: number }[] | undefined;
  const priorSum = priorSaved?.reduce((s, d) => s + d.v, 0) ?? 0;
  const pct = priorSaved && priorSaved.length * 2 >= x.window && priorSum > 0 ? Math.round(((sum - priorSum) / priorSum) * 100) : null;
  const best = saved.reduce<{ key: string; v: number } | null>((m, d) => (!m || d.v > m.v ? d : m), null);
  return {
    view: { cols, hi: topOf(cols, [], avg), refs: [], refOff: null, avg, xTicks: threeTicks(cols), money: x.money },
    head: {
      big: word(sum), sub: `${x.noun} in ${x.window} days`,
      change: pct == null ? null : { text: pct === 0 ? `Same as the ${x.window} before` : `${pct > 0 ? "↑" : "↓"} ${Math.abs(pct)}% vs the ${x.window} before`, tone: pct > 0 ? "good" : pct < 0 ? "bad" : null },
      extra: best && best.v > 0 ? `best day ${word(best.v)}, ${x.dayWord(best.key)}` : null, bad: null,
    },
  };
}

/**
 * An agent's cost per day this month (the Scoreboard): days so far as columns (today brighter), days to come as low
 * stubs, its daily budget as a line when it fits, and the headline: spent so far, on pace for the month, the budget.
 * `cents` holds one entry a day of the month, null for days still to come.
 */
export function costColumns(cents: readonly (number | null)[], x: { budget: number; monthWord: string; dayWord: (day: number) => string }): { view: ColView; head: ColHead } {
  const day = cents.filter((c) => c != null).length, days = cents.length;
  const cols: Col[] = cents.map((c, i) => c == null
    ? { key: String(i + 1), day: x.dayWord(i + 1), kind: "blank", parts: [], value: "Still to come", note: null }
    : { key: String(i + 1), day: x.dayWord(i + 1), parts: [{ v: c / 100, cls: i === day - 1 ? "now" : "ok" }], today: i === day - 1, value: usd2w(c / 100), note: i === day - 1 ? "Today so far" : null });
  const spent = cents.reduce<number>((s, c) => s + (c ?? 0), 0) / 100;
  const top = Math.max(0, ...cols.map(total));
  const fits = x.budget > 0 && (top === 0 || x.budget <= top * REF_ROOM);
  const refs: ColRef[] = fits ? [{ v: x.budget, word: `${usd2w(x.budget)} daily budget`, cls: "budget", from: 0 }] : [];
  const pace = day ? (spent / day) * days : 0;
  return {
    view: { cols, hi: topOf(cols, refs, []), refs, refOff: !fits && x.budget > 0 ? `Budget ${usd2w(x.budget)} a day ↑` : null, avg: [], xTicks: cols.length ? [{ i: 0, label: cols[0].day }, ...(day > 1 && day < days ? [{ i: day - 1, label: "Today" }] : []), { i: days - 1, label: cols[days - 1].day }] : [], money: true },
    head: { big: usd2w(spent), sub: `so far in ${x.monthWord}`, change: null, extra: [day ? `on pace for ${usd2w(pace)}` : null, x.budget > 0 ? `budget ${usd2w(x.budget)} a day` : null].filter(Boolean).join(" · ") || null, bad: null },
  };
}

// ---- split bars (useful charts slice 3, decided 2026-12-09): parts of a whole, with their counts in view

/** One part of a split bar and its key row: its count or amount in words, its share (whole percents that add to 100) and the label on the bar, when it fits. */
export interface SplitRow { key: string; label: string; v: number; cls?: string; fill?: string; word: string; pct: number; onBar: string | null }
/** A part this wide or more carries its count on the bar; this wide or more, its count and short name. */
export const LABEL_SHARE = 0.07, NAME_SHARE = 0.3;

/** Whole percents that add to exactly 100 (largest remainder), or all 0 for an empty whole. */
export function sharesOf(values: readonly number[]): number[] {
  const total = values.reduce((s, v) => s + Math.max(0, v), 0);
  if (!(total > 0)) return values.map(() => 0);
  const raw = values.map((v) => (Math.max(0, v) / total) * 100);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((s, v) => s + v, 0);
  raw.map((r, i) => ({ i, rem: r - Math.floor(r) })).sort((a, b) => b.rem - a.rem).forEach(({ i }) => { if (left > 0 && raw[i] > 0) { out[i]++; left--; } });
  return out;
}

/**
 * The rows of a split bar: each part's words, share and label on the bar. `sort` puts the biggest first; `top` keeps
 * that many and adds the rest up under `other` ("Everyone else").
 */
export function splitRows(parts: readonly { key: string; label: string; short?: string; v: number; cls?: string; fill?: string }[], x: { word: (n: number) => string; sort?: boolean; top?: number; other?: string; otherFill?: string }): { rows: SplitRow[]; total: number } {
  let ps = parts.map((p) => ({ ...p, v: Math.max(0, Number(p.v) || 0) }));
  if (x.sort) ps = [...ps].sort((a, b) => b.v - a.v);
  if (x.top != null && ps.length > x.top + 1) {
    const rest = ps.slice(x.top);
    ps = [...ps.slice(0, x.top), { key: "_other", label: x.other ?? "Everyone else", v: rest.reduce((s, p) => s + p.v, 0), fill: x.otherFill, cls: x.otherFill ? undefined : "other" }];
  }
  const total = ps.reduce((s, p) => s + p.v, 0);
  const pct = sharesOf(ps.map((p) => p.v));
  return {
    total,
    rows: ps.map((p, i) => {
      const share = total > 0 ? p.v / total : 0;
      const w = x.word(p.v);
      return { key: p.key, label: p.label, v: p.v, cls: p.cls, fill: p.fill, word: w, pct: pct[i], onBar: share >= NAME_SHARE && p.short ? `${w} ${p.short}` : share >= LABEL_SHARE ? w : null };
    }),
  };
}

/** The headline over a department's drafts: the share approved as written, and the change on the week before in points. */
export function draftsHead(d: { asWritten: number; total: number }, before: { asWritten: number; total: number } | null): { big: string; sub: string; change: { text: string; tone: "good" | "bad" | null } | null } {
  const pct = d.total ? Math.round((d.asWritten / d.total) * 100) : 0;
  const was = before && before.total ? Math.round((before.asWritten / before.total) * 100) : null;
  const pts = was == null ? null : pct - was;
  return {
    big: `${pct}%`, sub: `approved as written · ${d.total} draft${d.total === 1 ? "" : "s"}`,
    change: pts == null ? null : { text: `Last week ${was}% as written${pts === 0 ? ", the same" : `. ${pts > 0 ? "↑" : "↓"} ${Math.abs(pts)} point${Math.abs(pts) === 1 ? "" : "s"}`}`, tone: pts > 0 ? "good" : pts < 0 ? "bad" : null },
  };
}

// ---- the Ops check's Spend card (docs/ops.md, slice 2, decided 2026-12-11)

/**
 * Spend per day over the last 30 days, oldest first: grey columns, the last 7 in amber while spend runs ahead of last
 * month (`hot`), and the 30-day daily average as a line. Cents in, worked out in code.
 */
export function spendColumns(days: readonly { day: string; cents: number }[], x: { hot: boolean; dayWord: (day: string) => string }): ColView {
  const n = days.length;
  const cols: Col[] = days.map((d, i) => ({ key: d.day, day: x.dayWord(d.day), parts: [{ v: d.cents / 100, cls: x.hot && i >= n - 7 ? "hot" : "ok" }], today: i === n - 1, value: usd2w(d.cents / 100), note: i === n - 1 ? "Today so far" : null }));
  const avg = n ? days.reduce((t, d) => t + d.cents, 0) / n / 100 : 0;
  const refs: ColRef[] = avg > 0 ? [{ v: avg, word: `${usd2w(avg)} a day`, cls: "avg", from: 0 }] : [];
  return { cols, hi: topOf(cols, refs, []), refs, refOff: null, avg: [], xTicks: n ? [{ i: 0, label: cols[0].day }, { i: n - 1, label: cols[n - 1].day }] : [], money: true };
}
