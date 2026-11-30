// Days of stock left (docs/stock.md, task-first onboarding slice 4, decided 2026-11-30): for each item, how many
// days its stock lasts at the rate it sold over a window, worked out in code from Shopify's orders and stock. Pure, so
// check:stock can test it. A model never works out a number here; it reads the rows.

/** The window the sales rate is taken over, and the default "running low" line, in days. */
export const STOCK_WINDOW_DAYS = 30;
export const LOW_DAYS = { start: 14, min: 1, max: 60 } as const;
/** At most this many rows go back to an agent, lowest first. */
export const MAX_STOCK_ROWS = 50;

/** One item's stock now, summed over locations by Shopify. Only tracked items of active products count. */
export interface VariantStock { id: string; name: string; sku: string | null; available: number }
/** One order line: which item and how many. Cancelled orders are left out before this. */
export interface SoldLine { variant: string | null; quantity: number }

export interface StockRow {
  name: string; sku: string | null; available: number;
  /** Units sold in the window. */
  sold: number;
  /** Units a day, to two places. */
  per_day: number;
  /** Whole days the stock lasts at that rate: 0 when it's already out. */
  days_left: number;
}

/** Units sold per item id over the window, from the order lines. A line with no item or a bad quantity is skipped. */
export function soldByVariant(lines: readonly SoldLine[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of lines) {
    if (!l.variant || !Number.isFinite(l.quantity) || l.quantity <= 0) continue;
    out.set(l.variant, (out.get(l.variant) ?? 0) + Math.round(l.quantity));
  }
  return out;
}

/** The "running low" line from an agent's input: whole days within LOW_DAYS, or the start value. */
export function lowDays(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return LOW_DAYS.start;
  return Math.min(LOW_DAYS.max, Math.max(LOW_DAYS.min, Math.round(n)));
}

/**
 * The items that run out within `low` days at their window's sales rate, lowest first (then most sold), at most
 * MAX_STOCK_ROWS. An item that didn't sell in the window never runs out at that rate, so it isn't listed. Negative
 * stock (oversold) counts as none left.
 */
export function daysOfStock(stock: readonly VariantStock[], sold: ReadonlyMap<string, number>, o: { windowDays?: number; low?: number } = {}): { rows: StockRow[]; counted: number; selling: number } {
  const win = o.windowDays ?? STOCK_WINDOW_DAYS, low = o.low ?? LOW_DAYS.start;
  let selling = 0;
  const rows: StockRow[] = [];
  for (const v of stock) {
    const n = sold.get(v.id) ?? 0;
    if (n <= 0) continue;
    selling++;
    const available = Math.max(0, Math.round(v.available));
    const rate = n / win;
    const days = Math.floor(available / rate);
    if (days >= low) continue;
    rows.push({ name: v.name, sku: v.sku, available, sold: n, per_day: Math.round(rate * 100) / 100, days_left: days });
  }
  rows.sort((a, b) => a.days_left - b.days_left || b.sold - a.sold || a.name.localeCompare(b.name));
  return { rows: rows.slice(0, MAX_STOCK_ROWS), counted: stock.length, selling };
}
