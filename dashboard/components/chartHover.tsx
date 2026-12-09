"use client";
// The points of a line chart you can hover, focus or tap (useful charts slice 1, decided 2026-12-09), to the approved
// mockup: a line down to the point, a ring on it, and its day, value and gap to the target. On a phone (no hover) the
// reading sits in a row under the chart instead, the latest one until a point is tapped. Positions arrive worked out
// by the chart's own scales (charts.tsx linePoints, colPoints); this only keeps which point is picked. Column charts
// (useful charts slice 2) use it too, with no ring.
import { useState } from "react";

export interface HoverPt { left: number; top: number; day: string; value: string; note: string | null }

export function ChartHover({ pts, height, unit, ring = true }: { pts: HoverPt[]; height: number; unit?: string; ring?: boolean }) {
  const [at, setAt] = useState<number | null>(null);
  const p = at == null ? null : pts[at];
  const row = p ?? pts[pts.length - 1];
  return (
    <>
      {pts.map((q, i) => (
        <button key={i} type="button" className="tc-hit" style={{ left: `${q.left}%`, height }} aria-label={`${q.day}: ${q.value}${unit ? ` ${unit}` : ""}${q.note ? `, ${q.note}` : ""}`}
          aria-pressed={at === i} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onMouseLeave={() => setAt(null)} onBlur={() => setAt(null)} onClick={() => setAt(i)} />
      ))}
      {p && (
        <>
          <i className="tc-cross" style={{ left: `${p.left}%`, height }} aria-hidden="true" />
          {ring && <i className="tc-ring" style={{ left: `${p.left}%`, top: p.top }} aria-hidden="true" />}
          <div className={`tc-tip${p.left > 72 ? " flip" : ""}`} style={p.left > 72 ? { right: `calc(${100 - p.left}% + 14px)`, top: Math.max(0, p.top - 80) } : { left: `calc(${p.left}% + 14px)`, top: Math.max(0, p.top - 80) }} aria-hidden="true">
            <span>{p.day}</span><b>{p.value}{unit ? ` ${unit}` : ""}</b>{p.note && <span className="n">{p.note}</span>}
          </div>
        </>
      )}
      {row && (
        <div className="tc-read" aria-live="polite">
          <span><span className="d">{row.day}</span><b>{row.value}{unit ? ` ${unit}` : ""}</b></span>
          {row.note && <span className="n">{row.note}</span>}
        </div>
      )}
    </>
  );
}
