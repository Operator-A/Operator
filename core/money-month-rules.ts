// Money in and out by calendar month (tool calc_money_by_month), worked out in code from Mercury's settled
// transactions. Pure: no database, no network (`npm run check:money-by-month`).
// Money moving between the business's own accounts (internal and treasury transfers, like a tax savings
// sweep) is neither spend nor income, the same rule as Burn rate and runway (core/money.ts). Every total is
// added in cents. The current month is marked "so far".

export const MONEY_MONTH_LIMITS = { monthsMax: 12, categories: 8 } as const;

export interface MonthTxn { date: string; amount: number; kind?: string | null; category?: string | null }

export interface MonthTotals {
  /** "2026-11" */
  month: string;
  /** "Nov 1–30, 2026", or "Dec 1–25, 2026 (so far)" */
  label: string;
  soFar: boolean;
  moneyOutUsd: number;
  moneyInUsd: number;
  netUsd: number;
  transactions: number;
  /** Money out by category, largest first; merchant-side names, so untrusted labels. */
  outByCategory: { category: string; usd: number }[];
}

export const isTransfer = (kind?: string | null) => /internal|treasury/i.test(kind ?? "");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const cents = (usd: number) => Math.round(usd * 100);

/** The first day of the month `months - 1` months before today's: where the window starts. */
export function firstMonthStart(today: string, months: number): string {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)) - 1 - (months - 1);
  const d = new Date(Date.UTC(y, m, 1));
  return d.toISOString().slice(0, 10);
}

/** Totals for each calendar month from `months - 1` months ago through today, oldest first. `date` is the
 *  transaction's calendar day in the business's time zone (YYYY-MM-DD). */
export function moneyByMonth(txns: MonthTxn[], today: string, months: number): MonthTotals[] {
  const n = Math.max(1, Math.min(MONEY_MONTH_LIMITS.monthsMax, Math.floor(months)));
  const start = firstMonthStart(today, n);
  const out: MonthTotals[] = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)) - 1 + i, 1));
    const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, key = `${y}-${String(m).padStart(2, "0")}`;
    const soFar = key === today.slice(0, 7);
    const end = soFar ? Number(today.slice(8, 10)) : lastDay(y, m);
    const rows = txns.filter((t) => t.date.slice(0, 7) === key && t.date <= today && Number.isFinite(t.amount) && !isTransfer(t.kind));
    let outC = 0, inC = 0;
    const byCat = new Map<string, number>();
    for (const t of rows) {
      const c = cents(t.amount);
      if (c < 0) { outC -= c; const k = (t.category || "Uncategorized").slice(0, 60); byCat.set(k, (byCat.get(k) ?? 0) - c); }
      else inC += c;
    }
    out.push({
      month: key,
      label: `${MONTHS[m - 1]} 1–${end}, ${y}${soFar ? " (so far)" : ""}`,
      soFar,
      moneyOutUsd: outC / 100,
      moneyInUsd: inC / 100,
      netUsd: (inC - outC) / 100,
      transactions: rows.length,
      outByCategory: [...byCat].sort((a, b) => b[1] - a[1]).slice(0, MONEY_MONTH_LIMITS.categories).map(([category, c]) => ({ category, usd: c / 100 })),
    });
  }
  return out;
}

/** Named numbers for the run's recap and goals: this month's and last month's money out and in. */
export function monthNumbers(totals: MonthTotals[]): Record<string, number> {
  const numbers: Record<string, number> = {};
  const now = totals.at(-1), last = totals.at(-2);
  if (now) { numbers.money_out_this_month_usd = now.moneyOutUsd; numbers.money_in_this_month_usd = now.moneyInUsd; }
  if (last) { numbers.money_out_last_month_usd = last.moneyOutUsd; numbers.money_in_last_month_usd = last.moneyInUsd; }
  return numbers;
}
