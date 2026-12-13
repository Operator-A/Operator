// Numbers and how they are written (docs/company-mode.md). Pure: no database, no network. Goals were removed in jobs
// slice 2 (decided 2026-12-13); what's left is the vocabulary the business's own numbers use (core/goal-number-rules.ts,
// Settings' cost of goods) and the number tiles: a number is always counted in code, never by a model.

/** Core's measures. A business adds its own as goal numbers from its own tools (core/goal-number-rules.ts). */
export type CoreMeasureKey = "wholesale_won" | "revenue_month" | "orders_month" | "runway_months" | "email_list_size";
export type MeasureKey = CoreMeasureKey | (string & {});
/**
 * total: a count that grows, to reach by a date (pace from where it stood when the goal was set).
 * month: starts again each Chicago month, to reach by the month's end (the goal has no date).
 * floor: a level to stay at or above (a date is optional).
 * ceiling: a level to stay at or below, like open orders (goals from connector numbers slice 2; a date is optional).
 * A measure has a usual shape; the owner may pick another one it allows on the goal form (`shapesFor`).
 */
export type MeasureShape = "total" | "month" | "floor" | "ceiling";
export const SHAPES: readonly MeasureShape[] = ["total", "month", "floor", "ceiling"];
/** The directions a goal on this measure may take: a monthly count reaches by the month's end or stays above a level. */
export const shapesFor = (m: Pick<MeasureDef, "shape">): MeasureShape[] => (m.shape === "month" ? ["month", "floor"] : ["floor", "ceiling", "total"]);
export type Unit = "count" | "usd" | "days" | "months";

export interface MeasureDef {
  key: MeasureKey;
  label: string;
  /** "Measured in code: …" on the goal page. */
  how: string;
  unit: Unit;
  shape: MeasureShape;
  /** Word after "1 of 5", for a count. */
  noun?: string;
  /** Can code count it today? When not, `needs` says which read is missing. */
  available: boolean;
  needs?: string;
  /** Which department it usually belongs to, to sort the picker. */
  hint: string;
  /** The built-in server it reads, for its mark on the goal (connection icons slice 3); none for the leads list or a server you added. */
  source?: string;
  /** For a number from a server you added: the tool's label and the server's name, to group the picker. */
  tool?: string;
  server?: string;
}

const CORE_MEASURES: readonly MeasureDef[] = [
  { key: "wholesale_won", label: "Accounts won", how: "leads at stage Won in the leads list.", unit: "count", shape: "total", noun: "won", available: true, hint: "sales" },
  { key: "revenue_month", label: "Revenue this month", how: "every order this month in Shopify (all channels, cancelled orders left out), added up.", unit: "usd", shape: "month", available: true, hint: "finance", source: "shopify" },
  { key: "orders_month", label: "Orders this month", how: "orders this month in Shopify (all channels, cancelled orders left out).", unit: "count", shape: "month", noun: "orders", available: true, hint: "sales", source: "shopify" },
  { key: "runway_months", label: "Months of runway", how: "cash in Mercury divided by the net burn per 30 days over the last 90 days.", unit: "months", shape: "floor", available: true, hint: "finance", source: "mercury" },
  { key: "email_list_size", label: "Email list size", how: "profiles on the email list picked on Connections › Klaviyo, as Klaviyo counts them.", unit: "count", shape: "total", noun: "subscribers", available: true, hint: "marketing", source: "klaviyo" },
];
/** Core's measures, then each pack's. A pack never replaces a core measure. */
export const MEASURES: readonly MeasureDef[] = CORE_MEASURES;
/** A measure by key: core's, a pack's, or one of the business's own goal numbers (`extra`, core/goal-number-rules.ts). */
export const measureOf = (key: string | null | undefined, extra: readonly MeasureDef[] = []): MeasureDef | null => MEASURES.find((m) => m.key === key) ?? extra.find((m) => m.key === key) ?? null;

/** What code read for a number. `unbounded` is for runway when nothing is burning. */
export type Reading = { value: number; unbounded?: boolean; asOf?: string } | { error: string };

export function fmt(n: number, unit: Unit): string {
  const r = (x: number, d = 0, min = 0) => x.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: min });
  if (unit === "usd") return n < 100 ? `$${r(n, 2, 2)}` : `$${r(n)}`;
  if (unit === "days") return `${r(n)} day${n === 1 ? "" : "s"}`;
  if (unit === "months") return `${r(n, 1)} month${n === 1 ? "" : "s"}`;
  return r(n);
}
