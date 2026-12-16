"use client";
// The "living brain" moment on setup's Your AI key step (approved mockup 2026-12-16, neural + circuitry on a grid):
// once the business's Claude key works, a chip lights up on a dot grid, circuit traces run out of its pins, half of
// them end in a via and half turn into a nerve with dendrites, the grid lights up from the chip and sparks run along
// the traces. Pure decoration: it reads nothing, saves nothing and is hidden from screen readers. With reduced motion
// every element shows its end state at once (globals.css, .kb).
import { useEffect, useRef, useState, type CSSProperties } from "react";

type Pt = { x: string; y: string };
type Scene = {
  traces: { d: string; delay: string }[];
  neurons: { d: string; w: number; op: number; color: string; delay: string }[];
  vias: (Pt & { color: string; delay: string })[];
  somas: (Pt & { r: number; color: string; delay: string })[];
  sparks: { d: string; delay: string; dur: string }[];
  cells: (Pt & { delay: string })[];
  gridPos: string;
};

/** Lays the scene out in code, from a fixed seed, so it is the same every time for the same size. */
export function brainScene(W: number, H: number, G: number, O: number): Scene {
  const cx = W / 2, cy = H / 2, h = O / 2;
  const LR = Math.max(2, Math.min(13, Math.floor((cx - h) / G) - 2)), TB = Math.max(2, Math.min(5, Math.floor((cy - h) / G) - 1));
  let seed = 11;
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  const f = (n: number) => n.toFixed(1), s = (n: number) => n.toFixed(2) + "s";
  const out: Scene = { traces: [], neurons: [], vias: [], somas: [], sparks: [], cells: [], gridPos: "" };
  const sides: [number, number, number][] = [[1, 0, LR], [-1, 0, LR], [0, 1, TB], [0, -1, TB]];
  sides.forEach(([nx, ny, max], si) => {
    const tx = -ny, ty = nx;
    [-1.5, -0.5, 0.5, 1.5].forEach((o, oi) => {
      const k = si * 4 + oi, neural = k % 2 === 1;
      let x = cx + nx * h + tx * o * G, y = cy + ny * h + ty * o * G;
      const pts: [number, number][] = [[x, y]];
      const a = 1 + Math.floor(rnd() * 2), sg = o < 0 ? -1 : 1, b = Math.abs(o) > 1 ? 1 + Math.floor(rnd() * 2) : 0;
      x += nx * a * G; y += ny * a * G; pts.push([x, y]);
      if (b) { x += (nx + tx * sg) * b * G; y += (ny + ty * sg) * b * G; pts.push([x, y]); }
      const c = 1 + Math.floor(rnd() * Math.max(1, max - a - b - (neural ? 2 : 0)));
      x += nx * c * G; y += ny * c * G; pts.push([x, y]);
      const d = "M" + pts.map((p) => f(p[0]) + " " + f(p[1])).join(" L");
      const delay = 0.95 + (k % 8) * 0.06 + rnd() * 0.15, color = k % 3 === 0 ? "#F26B4E" : "#7C8CF8";
      out.traces.push({ d, delay: s(delay) });
      if (k % 3 === 0) out.sparks.push({ d, delay: s(2.3 + rnd() * 1.8), dur: s(1.3 + rnd() * 1.2) });
      if (!neural) { out.vias.push({ x: f(x), y: f(y), color, delay: s(delay + 0.85) }); return; }
      const nd = delay + 0.8, L = 2.2 * G, bend = (rnd() - 0.5) * 1.6;
      const ex = x + nx * L + tx * bend * G, ey = y + ny * L + ty * bend * G;
      const mx = x + nx * L * 0.5 - tx * bend * G * 0.6, my = y + ny * L * 0.5 - ty * bend * G * 0.6;
      out.neurons.push({ d: `M${f(x)} ${f(y)} Q${f(mx)} ${f(my)} ${f(ex)} ${f(ey)}`, w: 1.6, op: 0.9, color: "url(#kb-g)", delay: s(nd) });
      out.somas.push({ x: f(ex), y: f(ey), r: 4, color: "#F26B4E", delay: s(nd + 0.9) });
      for (let j = 0; j < 2; j++) {
        const t = 0.55 + j * 0.2, u = 1 - t;
        const sx = u * u * x + 2 * u * t * mx + t * t * ex, sy = u * u * y + 2 * u * t * my + t * t * ey;
        const side = j ? 1 : -1, bx = sx + (nx * 0.6 + tx * side) * G * 0.9, by = sy + (ny * 0.6 + ty * side) * G * 0.9;
        out.neurons.push({ d: `M${f(sx)} ${f(sy)} Q${f(sx + nx * G * 0.5)} ${f(sy + ny * G * 0.5)} ${f(bx)} ${f(by)}`, w: 1, op: 0.55, color: "#C17BB0", delay: s(nd + 0.5) });
        out.somas.push({ x: f(bx), y: f(by), r: 2.2, color: "#AEB8FF", delay: s(nd + 1.1) });
      }
    });
  });
  for (let i = 0; i < 12; i++) {
    const gx = Math.floor(rnd() * (W / G)), gy = Math.floor(rnd() * (H / G));
    const px = cx + G / 2 + (gx - Math.floor(W / G / 2)) * G, py = cy + G / 2 + (gy - Math.floor(H / G / 2)) * G;
    if (Math.abs(px - cx) < h + G && Math.abs(py - cy) < h + G) continue;
    out.cells.push({ x: f(px), y: f(py), delay: s(2.6 + rnd() * 3) });
  }
  out.gridPos = `${f((cx + 20 + G / 2) % G)}px ${f((cy + 20 + G / 2) % G)}px`;
  return out;
}

/** Phone and desktop sizes, from the mockup's two artboards. */
const SIZE = { wide: { H: 360, G: 24, O: 120 }, phone: { H: 320, G: 20, O: 100 } };

export function BrainWire() {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.round(el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { H, G, O } = w && w < 560 ? SIZE.phone : SIZE.wide;
  const sc = w ? brainScene(w, H, G, O) : null;
  const vars = { height: H, "--kb-g": `${G}px`, "--kb-o": `${O}px`, "--kb-pos": sc?.gridPos ?? "0 0" } as CSSProperties;
  return (
    <div ref={box} className="kb" style={vars} aria-hidden="true">
      {sc && <>
        <div className="kb-grid" />
        <div className="kb-lit" />
        {sc.cells.map((c, i) => <i key={i} className="kb-cell" style={{ left: `${c.x}px`, top: `${c.y}px`, animationDelay: c.delay }} />)}
        <svg width={w} height={H} viewBox={`0 0 ${w} ${H}`} className="kb-svg">
          <defs><linearGradient id="kb-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#7C8CF8" /><stop offset="1" stopColor="#F26B4E" /></linearGradient></defs>
          {sc.traces.map((p, i) => <path key={i} className="kb-syn" d={p.d} fill="none" stroke="url(#kb-g)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" style={{ animationDelay: p.delay }} />)}
          {sc.neurons.map((p, i) => <path key={i} className="kb-neu" d={p.d} fill="none" stroke={p.color} strokeWidth={p.w} strokeLinecap="round" style={{ animationDelay: p.delay, opacity: p.op }} />)}
          {sc.vias.map((v, i) => <g key={i}>
            <circle className="kb-node" cx={v.x} cy={v.y} r="5.5" fill="#F4F4F8" stroke={v.color} strokeWidth="2" style={{ animationDelay: v.delay }} />
            <circle className="kb-node" cx={v.x} cy={v.y} r="2" fill={v.color} style={{ animationDelay: v.delay }} />
          </g>)}
          {sc.somas.map((v, i) => <circle key={i} className="kb-node" cx={v.x} cy={v.y} r={v.r} fill={v.color} style={{ animationDelay: v.delay, opacity: 0.85 }} />)}
        </svg>
        {sc.sparks.map((p, i) => <i key={i} className="kb-spark" style={{ offsetPath: `path('${p.d}')`, animationDelay: p.delay, animationDuration: p.dur }} />)}
        <i className="kb-ring" />
        <i className="kb-ring two" />
        <div className="kb-mid">
          <div className="kb-chip" style={{ "--kb-cw": `${Math.min(w, 560)}px` } as CSSProperties}>
            <div className="kb-die"><i className="kb-core" /></div>
          </div>
        </div>
      </>}
    </div>
  );
}
