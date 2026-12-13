// A department's Overview as a grid of widgets (docs/packs.md, packs slice 2, decided 2026-11-28). A department
// pack may say which widgets its department's Overview shows and in what rows; the widgets themselves are a fixed
// catalog in core, so a pack can only arrange what core already draws, from data OPERATOR already saved. A
// department with no layout keeps the default Overview, exactly as before. Pure: no database, no network, no model,
// so `npm run check:widgets` can test it.
import { MEASURES, fmt} from "@/core/goal-rules";

/** Core's widgets. A pack names them; it can't add one. */
export const WIDGETS = [
  "needs", "report", "week_tile", "waiting_tile", "spend_tile", "goal_tile", "runs_chart", "drafts", "scoreboard", "goal_chart", "agents", "chains",
  "measure_tile", "series_chart", "run_metric",
] as const;

/**
 * Old widget names a saved layout or a pack may still use, and the widget each one shows now. "AI spend by agent"
 * (`spend`) gave way to the Scoreboard (scoreboard slice 2, decided 2026-12-07); the alias goes after SPEND_ALIAS_UNTIL
 * and `check:widgets` fails from then on, so it isn't forgotten.
 */
export const ALIASES: Readonly<Record<string, WidgetKind>> = { spend: "scoreboard" };
export const SPEND_ALIAS_UNTIL = "2027-01-07";
export type WidgetKind = (typeof WIDGETS)[number];

/** What each widget is called on the page and in a pack's checks. */
export const WIDGET_LABEL: Record<WidgetKind, string> = {
  needs: "What needs you", report: "The written report", week_tile: "Runs, last 7 days", waiting_tile: "Waiting on you", spend_tile: "AI spend, last 7 days",
  goal_tile: "Goal", runs_chart: "Runs per day", drafts: "Drafts, last 7 days", scoreboard: "Scoreboard", goal_chart: "Goal over time", agents: "Agents",
  chains: "Chains", measure_tile: "Number tile", series_chart: "Daily chart", run_metric: "Agent number",
};

/** The widgets that take settings; every other widget shows once at most. */
const MANY: ReadonlySet<WidgetKind> = new Set(["measure_tile", "series_chart", "run_metric"]);
/** How many of the 3 columns a widget takes when the layout doesn't say. */
const SPAN: Partial<Record<WidgetKind, 1 | 2 | 3>> = { needs: 3, report: 2, scoreboard: 3, agents: 3, chains: 3 };
/** The fields each widget may hold beside `w` and `span`. */
const FIELDS: Record<WidgetKind, readonly string[]> = {
  needs: [], report: [], week_tile: [], waiting_tile: [], spend_tile: [], goal_tile: [], runs_chart: [], drafts: [], scoreboard: [], goal_chart: [], agents: [], chains: [],
  measure_tile: ["measure", "label"], series_chart: ["field", "days"], run_metric: ["agent", "key", "label", "unit"],
};

/** The saved daily numbers a daily chart can draw (kpi_snapshots columns). */
export const SERIES_FIELDS = ["revenue", "orders", "cash_usd"] as const;
export type SeriesField = (typeof SERIES_FIELDS)[number];
export const SERIES_DAYS = [14, 30, 90] as const;
export const SERIES_LABEL: Record<SeriesField, string> = { revenue: "Revenue per day", orders: "Orders per day", cash_usd: "Cash in the bank" };
/** How an agent's number reads: a count, dollars, a share (0.024 is 2.4%) or a plain rate. */
export const METRIC_UNITS = ["count", "usd", "pct", "rate"] as const;
export type MetricUnit = (typeof METRIC_UNITS)[number];
/** The measures a number tile can show: core's goal measures. */
export const TILE_MEASURES: readonly string[] = MEASURES.map((m) => m.key);

export const MAX_ROWS = 12;
export const MAX_WIDGETS = 24;
const AGENT_ID = /^[a-z][a-z0-9_]{1,59}$/;
const METRIC_KEY = /^[a-z][a-z0-9_]{0,63}$/;

export interface Widget {
  w: WidgetKind;
  span?: 1 | 2 | 3;
  measure?: string; label?: string;
  field?: SeriesField; days?: (typeof SERIES_DAYS)[number];
  agent?: string; key?: string; unit?: MetricUnit;
}
/** Rows of 1 to 3 widgets, top to bottom. On a phone every widget is full width, in the same order. */
export type Layout = Widget[][];

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const label = (x: unknown) => typeof x === "string" && !!x.trim() && x.length <= 40;

/** How many columns a widget takes. */
export const spanOf = (x: Widget): 1 | 2 | 3 => x.span ?? SPAN[x.w] ?? 1;

/**
 * What's wrong with a layout. `agents` is the department's agents, when known (a pack's own agents): an agent
 * number may only name one of them. An empty list of problems means the layout is safe to draw.
 */
export function layoutProblems(raw: unknown, agents?: readonly string[]): string[] {
  raw = unalias(raw);
  if (!Array.isArray(raw)) return ["overview: a list of rows"];
  const out: string[] = [];
  if (!raw.length || raw.length > MAX_ROWS) out.push(`overview: 1 to ${MAX_ROWS} rows`);
  const seen = new Set<string>();
  let count = 0;
  raw.forEach((row, i) => {
    const at = `overview row ${i + 1}`;
    if (!Array.isArray(row) || !row.length || row.length > 3) { out.push(`${at}: 1 to 3 widgets`); return; }
    let cols = 0;
    for (const x of row) {
      count++;
      if (!isObj(x) || !WIDGETS.includes(x.w as WidgetKind)) { out.push(`${at}: each widget is one of ${WIDGETS.join(", ")}`); continue; }
      const w = x.w as WidgetKind;
      for (const k of Object.keys(x)) if (k !== "w" && k !== "span" && !FIELDS[w].includes(k)) out.push(`${at}: ${w} has no field ${k}`);
      if (x.span !== undefined && x.span !== 1 && x.span !== 2 && x.span !== 3) out.push(`${at}: ${w} span is 1, 2 or 3`);
      cols += x.span === 2 || x.span === 3 ? x.span : x.span === undefined ? (SPAN[w] ?? 1) : 1;
      if (!MANY.has(w)) { if (seen.has(w)) out.push(`${at}: ${w} shows once`); seen.add(w); }
      if (w === "measure_tile") {
        if (typeof x.measure !== "string" || !TILE_MEASURES.includes(x.measure)) out.push(`${at}: measure_tile measure is one of ${TILE_MEASURES.join(", ")}`);
        if (x.label !== undefined && !label(x.label)) out.push(`${at}: measure_tile label is 1 to 40 characters`);
      }
      if (w === "series_chart") {
        if (!SERIES_FIELDS.includes(x.field as SeriesField)) out.push(`${at}: series_chart field is one of ${SERIES_FIELDS.join(", ")}`);
        if (x.days !== undefined && !SERIES_DAYS.includes(x.days as 14)) out.push(`${at}: series_chart days is 14, 30 or 90`);
      }
      if (w === "run_metric") {
        if (typeof x.agent !== "string" || !AGENT_ID.test(x.agent)) out.push(`${at}: run_metric agent is an agent id`);
        else if (agents && !agents.includes(x.agent)) out.push(`${at}: run_metric agent ${x.agent} isn't one of this department's agents`);
        if (typeof x.key !== "string" || !METRIC_KEY.test(x.key)) out.push(`${at}: run_metric key is a number's name like now_sessions`);
        if (!label(x.label)) out.push(`${at}: run_metric label is 1 to 40 characters`);
        if (x.unit !== undefined && !METRIC_UNITS.includes(x.unit as MetricUnit)) out.push(`${at}: run_metric unit is one of ${METRIC_UNITS.join(", ")}`);
      }
    }
    if (cols > 3) out.push(`${at}: the widgets take ${cols} of 3 columns`);
  });
  if (count > MAX_WIDGETS) out.push(`overview: at most ${MAX_WIDGETS} widgets`);
  return out;
}

/**
 * A layout with each old widget name swapped for the widget it shows now. The swapped widget keeps the place and width
 * it had (a third, when it named none), so its row still adds up to three columns.
 */
export function unalias(raw: unknown): unknown {
  if (!Array.isArray(raw)) return raw;
  // an old name whose widget is already on the page is dropped, not doubled (and a row it emptied goes with it)
  const has = new Set(raw.flatMap((row) => (Array.isArray(row) ? row : [])).filter(isObj).map((x) => x.w));
  const old = (x: unknown): x is { w: string; span?: unknown } => isObj(x) && typeof x.w === "string" && !!ALIASES[x.w];
  return raw.flatMap((row) => {
    if (!Array.isArray(row)) return [row];
    const kept = row.filter((x) => !(old(x) && has.has(ALIASES[x.w]))).map((x) => (old(x) ? { ...x, w: ALIASES[x.w], span: x.span ?? 1 } : x));
    return row.length && !kept.length ? [] : [kept];
  });
}

/** A saved layout, or null (the default Overview) when there's none or it doesn't pass its checks. */
export function readLayout(raw: unknown): Layout | null {
  if (raw == null || layoutProblems(raw).length) return null;
  return unalias(raw) as Layout;
}

/** What the page reads for the widgets a layout shows. Null (the default Overview) reads everything it always did. */
export type Need = "reports" | "cards" | "trust" | "chains" | "claude";

// ---- The new widgets' numbers, worked out in code.

export interface TileView { value: string; change: number | null; changeWord: string | null; sub: string; empty: boolean }


/** A metric as the tile says it. */
export function metricWord(v: number, unit: MetricUnit): string {
  if (unit === "pct") return `${Math.round(v * 1000) / 10}%`;
  if (unit === "usd") return fmt(v, "usd");
  if (unit === "rate") return (Math.round(v * 100) / 100).toLocaleString("en-US");
  return fmt(Math.round(v), "count");
}
