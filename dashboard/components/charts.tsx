// Every chart in the app, drawn with visx (decided 2026-12-07: charts come from a chart library, never by hand;
// docs/charts.md). visx's shapes have no hooks, so these render in server components and add no client JavaScript
// there, and colors stay CSS variables so light and dark both work. Scales, stacking and paths come from visx; the
// numbers they draw arrive worked out in code (the *-rules.ts files). Line and column charts have a hover layer
// (chartHover.tsx); split bars still use SVG <title>s.
import type { ReactNode } from "react";
import { Area, Bar, Line, LinePath } from "@visx/shape";
import { splitGaps, type ColHead, type ColView, type LinePt, type LineView } from "@/core/chart-rules";
import { scaleBand, scaleLinear } from "@visx/scale";

/** One part of a column or split: its value and the CSS class that colors it (or a color of its own), and a tooltip. */
export interface Seg { value: number; cls?: string; fill?: string; tip?: string; label?: string | null }
/**
 * A count or an amount per day (useful charts slice 2, decided 2026-12-09), to the approved mockup: a value axis with
 * round gridlines, one column a day (parts stacked from the bottom, the week before faded, a day with nothing saved a
 * dashed stub, days to come a low stub), level lines (an average, a daily budget) labelled at the right, a 7-day average
 * through noisy days, and dates along the bottom. Everything arrives worked out in code (core/chart-rules.ts runsColumns,
 * flowColumns, costColumns); visx scales it. Columns sit at percentages of the width with heights in pixels, so they fill
 * any card without stretching their rounded tops; the lines are a second SVG that stretches (strokes keep their width),
 * and words are HTML placed by the same scales. `hover` adds the columns you can hover, focus or tap.
 */
export function ColumnChart({ view: v, height = 176, label, className, padding = 0.3, hover, mini = false }: {
  view: ColView; height?: number; label: string; className?: string; padding?: number; hover?: ReactNode;
  /** A tiny chart inside a card (the org board): columns only, no axis, gridlines or dates. */
  mini?: boolean;
}) {
  const g = colGeom(v, height, padding, mini);
  const { h, y, x, w, ticks } = g;
  const r1 = (n: number) => Math.round(n * 100) / 100;
  const step = ticks.length > 1 ? Math.abs(ticks[1] - ticks[0]) : 1;
  const dec = step >= 1 ? 0 : v.money ? 2 : step >= 0.1 ? 1 : 2;
  const tickWord = (n: number) => `${v.money ? "$" : ""}${n.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
  const nss = "non-scaling-stroke" as const;
  const at = (i: number) => x(v.cols[i]?.key ?? "") ?? 0;
  return (
    <div className={`tc tcc${mini ? " mini" : ""}${className ? ` ${className}` : ""}`} style={{ height }}>
      {!mini && <div className="tc-yax" aria-hidden="true">{ticks.map((t) => <span key={t} style={{ top: r1(y(t)) }}>{tickWord(t)}</span>)}</div>}
      <div className="tc-plot" style={{ height: h }}>
        <svg width="100%" height={h} role="img" aria-label={label}>
          {!mini && ticks.map((t) => <Bar key={t} x={0} y={r1(y(t) - 0.5)} width="100%" height={1} className="tc-grid-b" />)}
          {v.cols.map((c) => {
            const left = `${r1(x(c.key) ?? 0)}%`, width = `${r1(w)}%`;
            if (c.kind === "blank") return <Bar key={c.key} className="tcc-stub" x={left} y={h - 2} width={width} height={2} rx={1} />;
            if (c.kind === "gap") return <Bar key={c.key} className="tcc-gap" x={left} y={h - 14} width={width} height={13.5} rx={2} />;
            // stack the parts from the bottom; only the topmost gets the rounded top, and a part with a value shows
            const parts = c.parts.filter((p) => p.v > 0);
            let base = h, sum = 0;
            return (
              <g key={c.key} className={`tcc-col${c.faded ? " faded" : ""}`}>
                {parts.map((p, i) => {
                  sum += p.v;
                  const top = Math.min(base - 2, y(sum));
                  const ph = r1(base - top), last = i === parts.length - 1, r = Math.min(3, ph / 2);
                  const el = (
                    <g key={i} className={p.cls}>
                      <Bar x={left} y={r1(top)} width={width} height={ph} rx={last ? r : 0} />
                      {last && r > 0 && <Bar x={left} y={r1(top + ph - r)} width={width} height={r} />}
                    </g>
                  );
                  base = top;
                  return el;
                })}
              </g>
            );
          })}
        </svg>
        {(v.refs.length > 0 || v.avg.length > 1) && (
          <svg className="tcc-lines" width="100%" height={h} viewBox={`0 0 100 ${h}`} preserveAspectRatio="none" aria-hidden="true">
            {v.refs.map((r) => <Line key={r.cls} from={{ x: r1(at(r.from)), y: r1(y(r.v)) }} to={{ x: 100, y: r1(y(r.v)) }} className={`tcc-ref ${r.cls}`} vectorEffect={nss} strokeDasharray="5 4" />)}
            {v.avg.length > 1 && <LinePath<{ i: number; v: number }> data={v.avg} x={(p) => at(p.i) + w / 2} y={(p) => y(p.v)} className="tcc-avg" vectorEffect={nss} strokeLinejoin="round" strokeLinecap="round" />}
          </svg>
        )}
        {v.refs.map((r) => <span key={r.cls} className={`tcc-ref-w ${r.cls}`} style={{ top: r1(y(r.v)) }}>{r.word}</span>)}
        {v.refOff && <span className="tc-off above">{v.refOff}</span>}
        {hover}
      </div>
      {!mini && <div className="tc-xax" aria-hidden="true">{v.xTicks.map((t, i) => (
        <span key={t.i} className={i === 0 ? "first" : i === v.xTicks.length - 1 && t.i === v.cols.length - 1 ? "last" : undefined}
          style={{ left: `${r1(i === 0 ? at(t.i) : i === v.xTicks.length - 1 && t.i === v.cols.length - 1 ? at(t.i) + w : at(t.i) + w / 2)}%` }}>{t.label}</span>
      ))}</div>}
    </div>
  );
}

/** The headline over a column chart: its number and what it counts, the change, failures, and one more fact. */
export function ColHeadline({ head }: { head: ColHead }) {
  return (
    <div className="ov-goalhead">
      <b>{head.big}</b>
      <span className="s">{head.sub}</span>
      {head.change && <span className={`tc-chg${head.change.tone ? ` ${head.change.tone}` : ""}`}>{head.change.text}</span>}
      {head.bad && <span className="tc-chg bad">{head.bad}</span>}
      {head.extra && <span className="s">{head.extra}</span>}
    </div>
  );
}

/** The scales a ColumnChart draws with, shared with its hover layer so both place a column in the same spot. */
function colGeom(v: ColView, height: number, padding: number, mini = false) {
  const h = mini ? height : height - 24; // the date row sits under the plot
  const ys = scaleLinear<number>({ domain: [0, v.hi > 0 ? v.hi : 1] }).nice(4);
  const ticks = ys.ticks(4);
  const top = ys.domain()[1];
  const y = scaleLinear<number>({ domain: [0, top], range: [h, mini ? 0 : 16] });
  const x = scaleBand<string>({ domain: v.cols.map((c) => c.key), range: [0, 100], paddingInner: padding, paddingOuter: padding / 2 });
  return { h, y, x, w: x.bandwidth(), ticks };
}

/** Where each column sits in a ColumnChart, for its hover layer (chartHover.tsx): its middle as a share, its top in px. */
export function colPoints(v: ColView, height = 176, padding = 0.3): { left: number; top: number; day: string; value: string; note: string | null }[] {
  const { h, y, x, w } = colGeom(v, height, padding);
  return v.cols.filter((c) => c.kind !== "blank").map((c) => {
    const sum = c.parts.reduce((t, p) => t + Math.max(0, p.v), 0);
    return { left: Math.round(((x(c.key) ?? 0) + w / 2) * 100) / 100, top: Math.round((c.kind === "gap" ? h - 14 : Math.min(h - 2, y(sum))) * 100) / 100, day: c.day, value: c.value, note: c.note };
  });
}

/**
 * A bar split into parts by share, side by side (approvals, drafts, a run's money, cost by agent): visx scales each part
 * to its share of the width. A part's `label` (its count, worked out in core/chart-rules.ts splitRows only where it fits)
 * sits on the bar as HTML, so it stays crisp; the key beside the bar carries every count and share.
 */
export function SplitBar({ parts, height, label, className, cut = 2 }: { parts: Seg[]; height: number; label: string; className?: string; cut?: number }) {
  const kept = parts.filter((p) => p.value > 0);
  const x = scaleLinear<number>({ domain: [0, kept.reduce((t, p) => t + p.value, 0) || 1], range: [0, 100] });
  const ends = kept.map((_, i) => kept.slice(0, i + 1).reduce((t, p) => t + p.value, 0));
  const svg = (
    <svg className={`ch-split${className ? ` ${className}` : ""}`} width="100%" height={height} role="img" aria-label={label}>
      {kept.map((p, i) => {
        const left = i ? x(ends[i - 1]) : 0;
        return <Bar key={i} className={p.cls} style={p.fill ? { fill: p.fill } : undefined} x={`${left}%`} y={0} width={`${x(ends[i]) - left}%`} height={height}>{p.tip && <title>{p.tip}</title>}</Bar>;
      })}
      {/* a cut in the background's color between parts */}
      {cut > 0 && ends.slice(0, -1).map((e, i) => <Bar key={`c${i}`} className="ch-cut" x={`${x(e)}%`} y={0} width={cut} height={height} transform={`translate(${-cut / 2} 0)`} />)}
    </svg>
  );
  if (!kept.some((p) => p.label)) return svg;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return (
    <div className="ch-split-w" style={{ height }}>
      {svg}
      {kept.map((p, i) => p.label && (
        <span key={i} className={`ch-split-l${i === 0 ? " first" : ""}${p.cls ? ` ${p.cls}` : ""}`} aria-hidden="true" style={{ left: `${r2(i ? x(ends[i - 1]) : 0)}%`, width: `${r2(x(ends[i]) - (i ? x(ends[i - 1]) : 0))}%` }}>{p.label}</span>
      ))}
    </div>
  );
}

/**
 * A number over time (useful charts slice 1, decided 2026-12-09), to the approved mockup: a value axis with round
 * gridlines, dates along the bottom, the line with an area under it, dotted across days with no reading, the latest
 * point labelled and colored by its gap to the target, the target drawn or named off the chart, and the quiet stretch
 * up to today shaded with why. Everything it shows arrives worked out in code (core/chart-rules.ts lineView); visx
 * scales it. The SVG stretches to the card (strokes keep their width) and words, dots and hover points are HTML placed
 * by the same scales, so text stays crisp at any width and it still draws on the server.
 * `showTarget` fits the target in when it is off the chart; `band` shades the short side of a drawn target; `hover` adds
 * the points you can hover, focus or tap.
 */
export function LineChart({ view: v, height = 230, label, className, showTarget = false, band = false, hover }: {
  view: LineView; height?: number; label: string; className?: string; showTarget?: boolean; band?: boolean; hover?: ReactNode;
}) {
  const h = height - 24; // the date row sits under the plot
  const fit = showTarget && v.all ? v.all : { lo: v.lo, hi: v.hi };
  const ys = scaleLinear<number>({ domain: [fit.lo, fit.hi] }).nice(4);
  const ticks = ys.ticks(4);
  const [lo, hi] = ys.domain();
  const y = scaleLinear<number>({ domain: [lo, hi], range: [h - 1, 22] });
  const x = scaleLinear<number>({ domain: [v.xFrom, v.xTo], range: [0, 100], clamp: true });
  const r1 = (n: number) => Math.round(n * 100) / 100;
  const { runs, gaps } = splitGaps(v.pts);
  const last = v.pts[v.pts.length - 1];
  const peak = v.pts.reduce<LinePt | null>((m, p) => (!m || p.v > m.v ? p : m), null);
  const drawTarget = v.target != null && (!v.targetOff || showTarget);
  const step = ticks.length > 1 ? Math.abs(ticks[1] - ticks[0]) : 1;
  const dec = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  const tickWord = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: dec, minimumFractionDigits: dec });
  const qx = v.quiet ? x(v.quiet.from) : null;
  const px = (t: number) => `${r1(x(t))}%`;
  const nss = "non-scaling-stroke" as const;
  return (
    <div className={`tc${className ? ` ${className}` : ""}`} style={{ height }}>
      <div className="tc-yax" aria-hidden="true">{ticks.map((t) => <span key={t} style={{ top: r1(y(t)) }}>{tickWord(t)}</span>)}</div>
      <div className="tc-plot" style={{ height: h }}>
        <svg width="100%" height={h} viewBox={`0 0 100 ${h}`} preserveAspectRatio="none" role="img" aria-label={label}>
          {ticks.map((t) => <Line key={t} from={{ x: 0, y: r1(y(t)) }} to={{ x: 100, y: r1(y(t)) }} className="tc-grid" vectorEffect={nss} />)}
          {qx != null && <Bar x={r1(qx)} y={0} width={r1(100 - qx)} height={h} className="tc-quiet" />}
          {qx != null && <Line from={{ x: r1(qx), y: 0 }} to={{ x: r1(qx), y: h }} className="tc-quiet-edge" vectorEffect={nss} strokeDasharray="3 4" />}
          {band && drawTarget && v.better && (v.better === "up"
            ? <Bar x={0} y={r1(y(v.target!))} width={100} height={r1(h - y(v.target!))} className="tc-band" />
            : <Bar x={0} y={0} width={100} height={r1(y(v.target!))} className="tc-band" />)}
          {drawTarget && <Line from={{ x: 0, y: r1(y(v.target!)) }} to={{ x: 100, y: r1(y(v.target!)) }} className="tc-tgt" vectorEffect={nss} strokeDasharray="6 5" />}
          {v.pts.length > 1 && <Area<LinePt> data={v.pts} x={(p) => x(p.t)} y0={h} y1={(p) => y(p.v)} className="tc-area" />}
          {gaps.map(([a, b], i) => <LinePath<LinePt> key={`g${i}`} data={[a, b]} x={(p) => x(p.t)} y={(p) => y(p.v)} className="tc-gap" vectorEffect={nss} strokeDasharray="2 6" strokeLinecap="round" />)}
          {runs.map((run, i) => <LinePath<LinePt> key={`r${i}`} data={run} x={(p) => x(p.t)} y={(p) => y(p.v)} className="tc-ln" vectorEffect={nss} strokeLinejoin="round" strokeLinecap="round" />)}
        </svg>
        {v.pts.map((p) => <i key={p.t} className={`tc-pt${p === last ? ` now${v.lastTone ? ` ${v.lastTone}` : ""}` : ""}`} style={{ left: px(p.t), top: r1(y(p.v)) }} />)}
        {last && <b className={`tc-lab now${v.lastTone ? ` ${v.lastTone}` : ""}`} style={{ left: px(last.t), top: r1(y(last.v)) }}>{last.value}</b>}
        {peak && last && peak !== last && peak.v > last.v && <b className="tc-lab" style={{ left: px(peak.t), top: r1(y(peak.v)) }}>{peak.value}</b>}
        {drawTarget && <span className="tc-tgt-w" style={{ top: r1(y(v.target!)) }}>{v.targetWord}</span>}
        {v.targetOff && !showTarget && <span className={`tc-off ${v.targetOff}`}>{v.targetWord} {v.targetOff === "above" ? "↑ above" : "↓ below"} this view</span>}
        {v.quiet && qx != null && qx < 82 && (
          <span className="tc-quiet-w" style={{ left: `${r1((qx + 100) / 2)}%` }}><b>{v.quiet.title}</b>{v.quiet.sub && <span>{v.quiet.sub}</span>}</span>
        )}
        {hover}
      </div>
      <div className="tc-xax" aria-hidden="true">{v.xTicks.map((t, i) => <span key={t.t} className={i === 0 ? "first" : undefined} style={{ left: px(t.t) }}>{t.label}</span>)}</div>
    </div>
  );
}

/** Where each point sits in a LineChart, for its hover layer (dashboard/components/chartHover.tsx): x as a share, y in px. */
export function linePoints(v: LineView, height = 230, showTarget = false): { left: number; top: number; day: string; value: string; note: string | null }[] {
  const h = height - 24;
  const fit = showTarget && v.all ? v.all : { lo: v.lo, hi: v.hi };
  const [lo, hi] = scaleLinear<number>({ domain: [fit.lo, fit.hi] }).nice(4).domain();
  const y = scaleLinear<number>({ domain: [lo, hi], range: [h - 1, 22] });
  const x = scaleLinear<number>({ domain: [v.xFrom, v.xTo], range: [0, 100], clamp: true });
  return v.pts.map((p) => ({ left: Math.round(x(p.t) * 100) / 100, top: Math.round(y(p.v) * 100) / 100, day: p.day, value: p.value, note: p.note }));
}

/**
 * A small line of an agent number over its last runs, beside its value: low and high marked, the latest dot. The SVG
 * stretches to the tile; the dot and words are HTML so they stay round and crisp.
 */
export function Sparkline({ vals, height = 52, label, className }: { vals: readonly number[]; height?: number; label: string; className?: string }) {
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const x = scaleLinear<number>({ domain: [0, Math.max(1, vals.length - 1)], range: [0, 100] });
  const y = scaleLinear<number>({ domain: lo === hi ? [lo - 1, hi + 1] : [lo, hi], range: [height - 16, 6] });
  const pts = vals.map((v, i) => ({ i, v }));
  const word = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  const last = pts[pts.length - 1];
  return (
    <div className={`tc-spark${className ? ` ${className}` : ""}`} style={{ height }}>
      <svg width="100%" height={height} viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" role="img" aria-label={label}>
        <Area<{ i: number; v: number }> data={pts} x={(p) => x(p.i)} y0={height - 14} y1={(p) => y(p.v)} className="tc-area" />
        <LinePath<{ i: number; v: number }> data={pts} x={(p) => x(p.i)} y={(p) => y(p.v)} className="tc-ln" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      {last && <i className="tc-pt now" style={{ left: `${Math.round(x(last.i) * 100) / 100}%`, top: Math.round(y(last.v) * 100) / 100 }} />}
      {lo !== hi && <span className="tc-lo">low {word(lo)}</span>}
      {lo !== hi && <span className="tc-hi">high {word(hi)}</span>}
    </div>
  );
}
