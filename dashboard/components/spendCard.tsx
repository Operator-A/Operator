// The Spend card beside the Ops check (docs/ops.md, slice 2; mockup "OPERATOR Ops check", Main board): this month so far,
// the pace against last month, spend per day for 30 days (visx, through ColumnChart) and the top 3 agents this month.
// A server component: the numbers come worked out from core/ops-rules.ts spendOf; only the top 3 are picked here.
import { spendColumns } from "@/core/chart-rules";
import type { OpsSpend } from "@/core/ops-rules";
import { ColumnChart } from "./charts";

const usd = (cents: number) => `$${(Math.round(cents) / 100).toFixed(2)}`;
const usd0 = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-US")}`;
const shortDay = (k: string) => new Date(`${k}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function SpendCard({ spend: s, hot, names }: { spend: OpsSpend; hot: boolean; names: Record<string, string> }) {
  const pace = s.dayOfMonth ? (s.monthCents / s.dayOfMonth) * s.daysInMonth : 0;
  const top = Object.entries(s.byAgent).filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const view = spendColumns(s.days, { hot, dayWord: shortDay });
  return (
    <section className="ops-spend" aria-label="Spend">
      <div className="ops-sp-h"><h2>Spend</h2><span className="ops-at">Last 30 days</span></div>
      <div className="ops-sp-big"><b>{usd(s.monthCents)}</b><span>in {s.monthWord}</span></div>
      <span className={`ops-sp-pace${hot ? " hot" : ""}`}>On pace for {usd0(pace)}{s.lastMonthCents > 0 ? ` · ${s.lastMonthWord} was ${usd0(s.lastMonthCents)}` : ""}</span>
      <div className="ops-sp-chart">
        <ColumnChart view={view} height={120} label={`Spend per day, last 30 days, ${usd(s.days.reduce((t, d) => t + d.cents, 0))} in all`} padding={0.25} />
      </div>
      {top.length > 0 && (
        <div className="ops-sp-top">
          {top.map(([id, c]) => <span key={id}><b>{names[id] ?? id}</b><span>{usd(c)}</span></span>)}
        </div>
      )}
    </section>
  );
}
