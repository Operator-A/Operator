"use client";
// The org chart's moving parts (docs/handoffs.md, slice 3): which line is picked and the range (Last 7 days or Today).
// Tapping a count on a line opens its hand-offs in the side panel at once, with no trip to the server; the cards and
// bars around them are drawn on the server and passed in. Everything here comes from dashboard/org-board-rules.ts.
import Link from "next/link";
import { createContext, useContext, useState } from "react";
import { RANGE_WORD, WIRE_H, badgeLeftPct, inRange, lineKey, lineSub, wirePath, type Line, type Range } from "@/dashboard/org-board-rules";

interface Board { sel: string | null; pick: (k: string) => void; range: Range; setRange: (r: Range) => void; lines: Record<string, Line>; tz: string; now: number }
const Ctx = createContext<Board | null>(null);
const useBoard = () => useContext(Ctx) as Board;

export function BoardRoot({ lines, first, tz, now, children }: { lines: Record<string, Line>; first: string | null; tz: string; now: number; children: React.ReactNode }) {
  const [sel, pick] = useState<string | null>(first);
  const [range, setRange] = useState<Range>("week");
  return <Ctx.Provider value={{ sel, pick, range, setRange, lines, tz, now }}>{children}</Ctx.Provider>;
}

const count = (b: Board, key: string) => (b.lines[key] ? inRange(b.lines[key].items, b.range, b.tz, b.now).length : 0);

export function RangeToggle() {
  const b = useBoard();
  return (
    <span className="obd-range" role="group" aria-label="Range">
      {(["week", "today"] as const).map((r) => <button key={r} type="button" aria-pressed={b.range === r} onClick={() => b.setRange(r)}>{RANGE_WORD[r]}</button>)}
    </span>
  );
}

/** The wires from the chief down to each department's head, lit where work went along them, and their counts. */
export function Wires({ chief, heads }: { chief: string | null; heads: { id: string | null; name: string | null }[] }) {
  const b = useBoard();
  const n = heads.length;
  if (!n) return null;
  return (
    <div className="obd-wires" style={{ height: WIRE_H }}>
      <svg aria-hidden="true" viewBox={`0 0 ${n * 100} ${WIRE_H}`} preserveAspectRatio="none">
        {heads.map((h, i) => {
          const k = chief && h.id ? lineKey(chief, h.id) : null;
          const on = !!k && count(b, k) > 0;
          const lit = !!k && (b.sel === k || (!!b.sel && b.lines[b.sel]?.from === h.id));
          return <path key={i} d={wirePath(i, n)} className={"obd-wire" + (on ? " on" : "") + (lit ? " lit" : "")} vectorEffect="non-scaling-stroke" />;
        })}
      </svg>
      {heads.map((h, i) => {
        const k = chief && h.id ? lineKey(chief, h.id) : null;
        const c = k ? count(b, k) : 0;
        return k && c > 0 ? <CountButton key={i} k={k} n={c} label={`${b.lines[k].title.replace(" → ", " to ")}, ${c} hand-off${c === 1 ? "" : "s"}`} style={{ left: `${badgeLeftPct(i, n)}%` }} /> : null;
      })}
    </div>
  );
}

function CountButton({ k, n, label, style, className = "obd-count" }: { k: string; n: number; label: string; style?: React.CSSProperties; className?: string }) {
  const b = useBoard();
  return <button type="button" className={className + (b.sel === k ? " sel" : "")} style={style} aria-label={label} aria-pressed={b.sel === k} onClick={() => b.pick(k)}>{n}</button>;
}

/** The short line from a seat's boss down to it inside a department, with its count when work went along it. */
export function Join({ from, to }: { from: string | null; to: string | null }) {
  const b = useBoard();
  const k = from && to ? lineKey(from, to) : null;
  const c = k ? count(b, k) : 0;
  return (
    <span className={"obd-join" + (c ? " on" : "") + (k && b.sel === k ? " lit" : "")}>
      <i aria-hidden="true" />
      {k && c > 0 && <CountButton k={k} n={c} className="obd-count sm" label={`${b.lines[k].title.replace(" → ", " to ")}, ${c} hand-off${c === 1 ? "" : "s"}`} />}
    </span>
  );
}

/** On a phone the wires are hidden: the department's box says how many hand-offs came from the chief. */
export function FromChief({ chief, head, who }: { chief: string | null; head: string | null; who: string }) {
  const b = useBoard();
  const k = chief && head ? lineKey(chief, head) : null;
  const c = k ? count(b, k) : 0;
  return k && c > 0 ? <span className="obd-from">from {who} <CountButton k={k} n={c} className="obd-count sm" label={`From ${who}, ${c} hand-off${c === 1 ? "" : "s"}`} /></span> : null;
}

/** The side panel: the picked line's hand-offs in the range, newest first, each opening the run that did it. */
export function LinePanel({ chief }: { chief: string }) {
  const b = useBoard();
  const line = b.sel ? b.lines[b.sel] : null;
  const items = line ? inRange(line.items, b.range, b.tz, b.now) : [];
  return (
    <section className="obd-panel" aria-live="polite">
      <span className="obd-cap">Hand-offs · {RANGE_WORD[b.range].toLowerCase()}</span>
      {line ? <>
        <h2>{line.title}</h2>
        <span className="obd-sub">{lineSub(items)}</span>
        {items.map((i) => {
          const body = <>
            <span className="obd-it-top"><b>{i.when}</b><span className={`obd-state s-${i.state}`}>{i.stateWord}</span></span>
            <span className="obd-task">{i.task}</span>
            <span className="obd-res">{[i.result, i.costUsd > 0 ? `$${i.costUsd.toFixed(2)}` : null].filter(Boolean).join(" · ") || "No result yet"}</span>
          </>;
          return i.runHref ? <Link key={i.id} href={i.runHref} className="obd-it">{body}</Link> : <div key={i.id} className="obd-it">{body}</div>;
        })}
      </> : <>
        <h2>No hand-offs yet</h2>
        <span className="obd-sub">When you ask {chief} something and work goes to a head, its line lights up here with a count. Ask from the bar at the top of any page.</span>
      </>}
    </section>
  );
}
