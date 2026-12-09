// The new widgets of a department's widget grid (packs slice 2), as drawings only: a number tile, a daily chart and an
// agent number, to the approved mockup, the charts drawn with visx (charts.tsx). Every value arrives worked out (core/widget-rules.ts); the reads are in
// dashboard/components/widgetGrid.tsx, so these can be drawn and measured without a database.
import Link from "next/link";
import type { MetricView, SeriesView, TileView } from "@/core/widget-rules";
import { ColHeadline, ColumnChart, LineChart, Sparkline, colPoints, linePoints } from "@/dashboard/components/charts";
import { ChartHover } from "@/dashboard/components/chartHover";
import { splitGaps } from "@/core/chart-rules";

const Change = ({ word, up }: { word: string | null; up: boolean | null }) =>
  word ? <span className={up == null || word === "No change" ? undefined : up ? "ov-up" : "ov-down"}>{word}</span> : null;

/** A goal measure as a tile, with its change. */
export function MeasureTileView({ label, t }: { label: string; t: TileView }) {
  return (
    <div className="ov-card ov-tile">
      <span className="ov-tl">{label}</span>
      <b className={t.empty ? "sm" : undefined}>{t.value}</b>
      <span className="ov-ts"><Change word={t.changeWord} up={t.change == null ? null : t.change > 0} />{t.changeWord ? " " : ""}{t.sub}</span>
    </div>
  );
}

const SERIES_H = 176;
/**
 * A saved daily number over 14, 30 or 90 days (useful charts slice 2): a level you keep (cash) as a line fitted to its
 * readings, a number per day (revenue, orders) as columns with a 7-day average; each with its headline and hover.
 */
export function SeriesChartView({ title, days, s }: { title: string; days: number; s: SeriesView }) {
  return (
    <figure className="ov-card ov-fig">
      <figcaption><b>{title}</b><span>last {days} days, from saved daily numbers</span></figcaption>
      {!s.saved ? <p className="ov-empty">No daily numbers saved in the last {days} days. They’re saved each morning once a store is connected.</p>
        : s.kind === "line" ? (
          <>
            <div className="ov-goalhead">
              <b>{s.value}</b><span className="s">latest saved</span>
              {s.head.change && <span className={`tc-chg${s.head.change.tone ? ` ${s.head.change.tone}` : ""}`}>{s.head.change.text}</span>}
              {s.head.badge && <span className="ov-kind acc">{s.head.badge}</span>}
            </div>
            <LineChart className="ov-series" view={s.view} height={SERIES_H} label={`${title} for ${days} days: ${s.view.pts.map((p) => `${p.day} ${p.value}`).join(", ")}`}
              hover={<ChartHover pts={linePoints(s.view, SERIES_H)} height={SERIES_H - 24} />} />
            <div className="ov-legend"><span><i className="ln" />Saved each day</span>{splitGaps(s.view.pts).gaps.length > 0 && <span><i className="dot" />Dotted: not saved that day</span>}</div>
          </>
        ) : (
          <>
            <ColHeadline head={s.head} />
            <ColumnChart className="ov-series" view={s.view} height={SERIES_H} padding={0.25} label={`${title} for ${days} days: ${s.head.big} in all, ${s.saved} days saved`}
              hover={<ChartHover pts={colPoints(s.view, SERIES_H, 0.25)} height={SERIES_H - 24} ring={false} />} />
            <div className="ov-legend"><span><i className="ok" />That day</span>{s.view.avg.length > 1 && <span><i className="avg" />7-day average</span>}{s.saved < days && <span><i className="gap" />No reading</span>}</div>
          </>
        )}
    </figure>
  );
}

/** A number an agent's tools returned on its runs: the newest, its change since the run before, and its line. */
export function RunMetricView({ label, v, who, href }: { label: string; v: MetricView; who: string | null; href: string }) {
  const whose = `${who ?? "the agent"}’s`;

  return (
    <div className="ov-card ov-tile">
      <span className="ov-tl">{label}</span>
      <b className={v.value == null ? "sm" : undefined}>{v.value ?? "No reading yet"}</b>
      {v.line.length > 1 && (
        <Sparkline className={`ov-spark${v.up == null ? "" : v.up ? " up" : " down"}`} vals={v.line} label={`${label} over ${whose} last ${v.runs} runs, from ${Math.min(...v.line)} to ${Math.max(...v.line)}, now ${v.value}`} />
      )}
      <span className="ov-ts">
        {v.value == null
          ? who ? <>Shows once {whose} runs save it. <Link href={href}>Agents</Link></> : "The agent isn’t in this business."
          : <><Change word={v.changeWord} up={v.up} />{v.changeWord ? ` since ${whose} run before · ` : ""}From {whose} {v.runs === 1 ? "last run" : `last ${v.runs} runs`}</>}
      </span>
    </div>
  );
}

export const SkelTile = ({ label }: { label: string }) => <div className="ov-card ov-tile" aria-busy="true"><span className="ov-tl">{label}</span><span className="ov-skel big" /><span className="ov-skel" /></div>;
export const SkelChart = () => <div className="ov-card ov-fig" aria-busy="true"><span className="ov-skel" style={{ width: "40%" }} /><span className="ov-skel" style={{ height: 130 }} /></div>;
