// Every chart in the app, drawn with visx (decided 2026-12-07: charts come from a chart library, never by hand;
// docs/charts.md). visx's shapes have no hooks, so these render in server components and add no client JavaScript
// there, and colors stay CSS variables so light and dark both work. Scales, stacking and paths come from visx; the
// numbers they draw arrive worked out in code (the *-rules.ts files). Tooltips are SVG <title>s, as before.
import type { CSSProperties } from "react";
import { Bar, Line, LinePath } from "@visx/shape";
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

/** A line's value range: its lowest and highest, opened by one each way when they're equal so a flat line sits mid-box. */
export function spread(vals: readonly number[]): [number, number] {
  const lo = Math.min(...vals), hi = Math.max(...vals);
  return lo === hi ? [lo - 1, hi + 1] : [lo, hi];
}

/** A point on a line: where it sits along the x domain, its value, and an optional tooltip. */
export interface Pt { x: number; y: number; tip?: string }

/**
 * A line in a fixed box, scaled by visx: the points, an optional dashed target level, an optional shaded band on the
 * bad side of the target, and dots. With `stretch` the box fills the width (strokes keep their width).
 */
export function LineChart({ pts, w, h, xDomain, yDomain, yRange, xRange, target, band, targetWord, dots = "last", dotR = 5, ptR = 2.5, strokeWidth = 2, label, className, stretch, baseY, style }: {
  pts: Pt[]; w: number; h: number; xDomain: [number, number]; yDomain: [number, number]; yRange?: [number, number]; xRange?: [number, number];
  target?: number | null; band?: "above" | "below" | null; targetWord?: string | null; dots?: "all" | "last" | "none"; dotR?: number; ptR?: number; strokeWidth?: number;
  label: string; className?: string; stretch?: boolean; baseY?: number; style?: CSSProperties;
}) {
  const x = scaleLinear<number>({ domain: xDomain, range: xRange ?? [0, w], clamp: true });
  const y = scaleLinear<number>({ domain: yDomain, range: yRange ?? [h, 0] });
  const ty = target == null ? null : y(target);
  const last = pts[pts.length - 1];
  const nss = stretch ? "non-scaling-stroke" as const : undefined;
  return (
    <svg className={`ch-line${className ? ` ${className}` : ""}`} width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio={stretch ? "none" : undefined} style={style} role="img" aria-label={label}>
      {ty != null && band && <Bar x={0} y={band === "above" ? 0 : ty} width={w} height={band === "above" ? ty : h - ty} className="ch-band" />}
      {baseY != null && <Line from={{ x: 0, y: baseY }} to={{ x: w, y: baseY }} className="ch-base" shapeRendering="auto" vectorEffect={nss} />}
      {ty != null && <Line from={{ x: 0, y: ty }} to={{ x: w, y: ty }} className="ch-tgt" shapeRendering="auto" strokeWidth={1.5} strokeDasharray="5 5" vectorEffect={nss} />}
      {ty != null && targetWord && <text x={w - 4} y={Math.max(11, ty - 8)} textAnchor="end" fontSize="11" className="ch-tgt-t">{targetWord}</text>}
      <LinePath<Pt> data={pts} x={(p) => x(p.x)} y={(p) => y(p.y)} fill="none" className="ch-ln" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" vectorEffect={nss} />
      {dots === "all" && pts.map((p, i) => <circle key={i} cx={x(p.x)} cy={y(p.y)} r={p === last ? dotR : ptR} className={p === last ? "ch-now" : "ch-pt"}>{p.tip && <title>{p.tip}</title>}</circle>)}
      {dots === "last" && last && <circle cx={x(last.x)} cy={y(last.y)} r={dotR} className="ch-now">{last.tip && <title>{last.tip}</title>}</circle>}
    </svg>
  );
}
