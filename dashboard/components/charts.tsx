// Every chart in the app, drawn with visx (decided 2026-12-07: charts come from a chart library, never by hand;
// docs/charts.md). visx's shapes have no hooks, so these render in server components and add no client JavaScript
// there, and colors stay CSS variables so light and dark both work. Scales, stacking and paths come from visx; the
// numbers they draw arrive worked out in code (the *-rules.ts files). Tooltips are SVG <title>s, as before.
import type { ReactNode } from "react";
import { Area, Bar, Line, LinePath } from "@visx/shape";
import { splitGaps, type LinePt, type LineView } from "@/core/chart-rules";
import { scaleBand, scaleLinear } from "@visx/scale";

/** One part of a column or split: its value and the CSS class that colors it (or a color of its own), and a tooltip. */
export interface Seg { value: number; cls?: string; fill?: string; tip?: string }
/**
 * One column: its parts, stacked from the bottom, or a kind with no value: "gap" (nothing saved that day, drawn as a
 * dashed outline), "track" (zero, a low gray stub) or "blank" (a day still to come, nothing drawn).
 */
export interface Column { key: string; segs?: Seg[]; kind?: "gap" | "track" | "blank"; tip?: string }

/** A part's height as a share of the chart: its share of the tallest column, at least `min` when it has any value. */
export function partPct(value: number, top: number, min: number): number {
  if (!(value > 0) || !(top > 0)) return 0;
  return Math.max(min, scaleLinear<number>({ domain: [0, top], range: [0, 100], clamp: true })(value));
}

/**
 * Columns side by side across the full width, each a stack of parts. Positions are percentages of the width (from a
 * visx band scale), so the chart fills any card without stretching its rounded tops.
 */
export function ColumnChart({ cols, height, label, className, padding = 0.25, radius = 4, min = 4, stackGap = 2, gapPct = 12, trackPct = 2, base = true, round = "top" }: {
  cols: Column[]; height: number; label: string; className?: string; padding?: number; radius?: number; min?: number;
  stackGap?: number; gapPct?: number; trackPct?: number; base?: boolean; round?: "top" | "all";
}) {
  const x = scaleBand<string>({ domain: cols.map((c) => c.key), range: [0, 100], paddingInner: padding });
  const top = Math.max(0, ...cols.map((c) => (c.segs ?? []).reduce((t, s) => t + Math.max(0, s.value), 0)));
  const w = x.bandwidth();
  const px = (pct: number, room = height) => Math.round((pct / 100) * room * 10) / 10;
  return (
    <svg className={`ch-cols${className ? ` ${className}` : ""}`} width="100%" height={height} role="img" aria-label={label}>
      {cols.map((c) => {
        const left = `${x(c.key) ?? 0}%`, width = `${w}%`;
        if (c.kind === "blank") return null;
        if (c.kind === "gap" || c.kind === "track") {
          const h = px(c.kind === "gap" ? gapPct : trackPct);
          return (
            <g key={c.key} className={`ch-col ${c.kind}`}>
              {c.tip && <title>{c.tip}</title>}
              <Bar x={left} y={height - h} width={width} height={h} rx={c.kind === "gap" ? 3 : 2} />
            </g>
          );
        }
        // stack the parts from the bottom; only the topmost part gets the rounded top
        const parts = (c.segs ?? []).filter((s) => s.value > 0);
        // the gaps between parts come out of the column's height, so the tallest still fits
        const room = height - stackGap * Math.max(0, parts.length - 1);
        let y = height;
        return (
          <g key={c.key} className="ch-col">
            {c.tip && <title>{c.tip}</title>}
            <Bar x={left} y={0} width={width} height={height} className="ch-hit" />
            {parts.map((s, i) => {
              const h = px(partPct(s.value, top, min), room);
              const gap = i > 0 ? stackGap : 0;
              y = Math.round((y - h - gap) * 10) / 10;
              const last = i === parts.length - 1;
              const r = Math.min(radius, h / 2);
              return (
                <g key={i} className={s.cls}>
                  <Bar x={left} y={y} width={width} height={h} rx={last || round === "all" ? r : 0} />
                  {last && round === "top" && r > 0 && <Bar x={left} y={y + h - r} width={width} height={r} />}
                </g>
              );
            })}
          </g>
        );
      })}
      {base && <Bar x={0} y={height - 1} width="100%" height={1} className="ch-base" />}
    </svg>
  );
}

/** A bar split into parts by share, side by side (approvals, drafts): visx scales each part to its share of the width. */
export function SplitBar({ parts, height, label, className, cut = 2 }: { parts: Seg[]; height: number; label: string; className?: string; cut?: number }) {
  const kept = parts.filter((p) => p.value > 0);
  const x = scaleLinear<number>({ domain: [0, kept.reduce((t, p) => t + p.value, 0) || 1], range: [0, 100] });
  const ends = kept.map((_, i) => kept.slice(0, i + 1).reduce((t, p) => t + p.value, 0));
  return (
    <svg className={`ch-split${className ? ` ${className}` : ""}`} width="100%" height={height} role="img" aria-label={label}>
      {kept.map((p, i) => {
        const left = i ? x(ends[i - 1]) : 0;
        return <Bar key={i} className={p.cls} style={p.fill ? { fill: p.fill } : undefined} x={`${left}%`} y={0} width={`${x(ends[i]) - left}%`} height={height}>{p.tip && <title>{p.tip}</title>}</Bar>;
      })}
      {/* a cut in the background's color between parts */}
      {cut > 0 && ends.slice(0, -1).map((e, i) => <Bar key={`c${i}`} className="ch-cut" x={`${x(e)}%`} y={0} width={cut} height={height} transform={`translate(${-cut / 2} 0)`} />)}
    </svg>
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
