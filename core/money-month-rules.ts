// Money out and in for each calendar month, part of what Charges hands every step (core/tools/catalog.ts), worked out in
// code from the same settled transactions it lists. Pure: no database, no network (`npm run check:charges-totals`).
// Money moving between the business's own accounts (internal and treasury transfers, like a tax savings sweep) is neither
// spend nor income, the same rule as Burn rate and runway (core/money.ts). Totals are added in cents.
import { localDate } from "./time";

export const MONTH_CATEGORIES = 8;

export interface MonthTxn { date: string; amount: number; kind?: string | null; category?: string | null }

export interface MonthTotals {
  /** "2026-11" */
  month: string;
  /** The first and last day counted: the whole month, or the part of it the window covers. */
  from: string;
  to: string;
  /** False when the window starts after the 1st or the month isn't over. */
  wholeMonth: boolean;
  moneyOutUsd: number;
  moneyInUsd: number;
  netUsd: number;
  transactions: number;
  /** Money out by category, largest first. */
  outByCategory: { category: string; usd: number }[];
}

export const isTransfer = (kind?: string | null) => /internal|treasury/i.test(kind ?? "");

/** A transaction's calendar day in the business's zone. Mercury gives a full time or only a day; a day stays as it is. */
export const txnDay = (at: string | null | undefined, tz: string) =>
  !at ? "" : /^\d{4}-\d{2}-\d{2}$/.test(at) ? at : localDate(tz, 0, new Date(at));

const cents = (usd: number) => Math.round(usd * 100);
const lastDayOf = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
const monthAfter = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString().slice(0, 7);

/** Totals for each calendar month touched by `start` to `today` (both YYYY-MM-DD, both counted), oldest first. */
export function moneyByMonth(txns: MonthTxn[], start: string, today: string): MonthTotals[] {
  const out: MonthTotals[] = [];
  for (let month = start.slice(0, 7); month <= today.slice(0, 7); month = monthAfter(month)) {
    const first = `${month}-01`, last = lastDayOf(month);
    const from = start > first ? start : first, to = today < last ? today : last;
    const rows = txns.filter((t) => t.date >= from && t.date <= to && !isTransfer(t.kind));
    let outC = 0, inC = 0;
    const byCat = new Map<string, number>();
    for (const t of rows) {
      const c = cents(t.amount);
      if (c < 0) { outC -= c; const k = t.category || "No category"; byCat.set(k, (byCat.get(k) ?? 0) - c); }
      else inC += c;
    }
    out.push({
      month, from, to, wholeMonth: from === first && to === last,
      moneyOutUsd: outC / 100, moneyInUsd: inC / 100, netUsd: (inC - outC) / 100, transactions: rows.length,
      outByCategory: [...byCat].sort((a, b) => b[1] - a[1]).slice(0, MONTH_CATEGORIES).map(([category, c]) => ({ category, usd: c / 100 })),
    });
  }
  return out;
}
