"use client";
// The job editor's Recap panel (run recaps slice 2, the approved mockup's Editor board): what a run's recap shows, made from
// the steps. Drag or move a block, switch one off, pick the headline step, and pick which numbers get a tile and a trend
// line. Saved with the map by the owner's Save map; it arranges what the steps make and grants nothing. The numbers listed
// are the ones code copied from tools on the job's last run, worked out on the server.
import { useState } from "react";
import { Select } from "@/dashboard/components/select";
import { LAYOUT_CAPS, TREND, arrange, headlineSteps, layoutBlocks, trendId, type RecapLayout, type RecapNumberPick } from "@/core/recap-layout-rules";
import type { JobStep } from "@/core/jobmap-rules";

/** A number the last run had: its key, its label and its value in words. */
export interface RecapNum { key: string; label: string; value: string }

const EMPTY: RecapLayout = { order: [], hidden: [], headline: null, numbers: null };

export function RecapPanel({ steps, layout, onChange, nums, lastRun }: {
  steps: readonly JobStep[]; layout: RecapLayout | null; onChange: (l: RecapLayout) => void; nums: readonly RecapNum[]; lastRun: string | null;
}) {
  const l = layout ?? EMPTY;
  // what code shows when the owner hasn't picked: the first numbers on tiles, the first with a trend
  const picks: RecapNumberPick[] = l.numbers ?? nums.slice(0, 4).map((n, i) => ({ key: n.key, trend: i === 0 }));
  const rows = arrange([
    ...picks.filter((p) => p.trend).map((p) => ({ id: trendId(p.key), name: `Trend: ${nums.find((n) => n.key === p.key)?.label ?? p.key}`, from: `over the last ${TREND.runs} runs, from ${TREND.min}` })),
    ...layoutBlocks(steps),
  ], { ...l, hidden: [] });
  const [drag, setDrag] = useState<string | null>(null);
  const set = (patch: Partial<RecapLayout>) => onChange({ ...l, ...patch });
  const reorder = (ids: string[]) => set({ order: ids });
  const move = (id: string, by: number) => {
    const ids = rows.map((r) => r.id);
    const i = ids.indexOf(id), j = i + by;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    reorder(ids);
  };
  const dropOn = (target: string) => {
    if (!drag || drag === target) return;
    const ids = rows.map((r) => r.id).filter((x) => x !== drag);
    ids.splice(ids.indexOf(target), 0, drag);
    reorder(ids);
    setDrag(null);
  };
  const flipHidden = (id: string) => set({ hidden: l.hidden.includes(id) ? l.hidden.filter((x) => x !== id) : [...l.hidden, id] });
  // a number chip goes off → tile → tile and trend → off, as in the mockup
  const flipNum = (key: string) => {
    const at = picks.find((p) => p.key === key);
    const trends = picks.filter((p) => p.trend).length;
    const next: RecapNumberPick[] = !at
      ? (picks.length >= LAYOUT_CAPS.numbers ? picks : [...picks, { key, trend: false }])
      : !at.trend && trends < LAYOUT_CAPS.trends ? picks.map((p) => (p.key === key ? { ...p, trend: true } : p))
      : picks.filter((p) => p.key !== key);
    set({ numbers: next });
  };
  const heads = headlineSteps(steps);
  const preview = picks.slice(0, 3).flatMap((p) => { const n = nums.find((x) => x.key === p.key); return n ? [n] : []; });
  return (
    <section className="jb-glass jb-box rc-panel" aria-label="Recap">
      <div>
        <h2>What a run’s recap shows</h2>
        <p className="jb-sub">Made from your steps. Drag to reorder, switch off what you don’t need. It only arranges what the steps make.</p>
      </div>
      {heads.length > 0 && (
        <div className="rc-pfield"><span>Headline comes from</span>
          <Select label="Headline comes from" value={l.headline ?? ""} onChange={(v) => set({ headline: v || null })}
            options={[{ value: "", label: "The last step that writes (first line)" }, ...heads.map((h) => ({ value: h.key, label: `${h.n} · ${h.title} (first line)` }))]} />
        </div>
      )}
      <ol className="rc-blocks" aria-label="Blocks, in order">
        <li className="rc-blk fixed"><span className="rc-grip" aria-hidden="true" /><span className="rc-bt"><b>Headline and number tiles</b><span>always first</span></span></li>
        {rows.map((r, i) => {
          const on = !l.hidden.includes(r.id);
          return (
            <li key={r.id} className={`rc-blk${on ? "" : " off"}${drag === r.id ? " drag" : ""}`} draggable onDragStart={() => setDrag(r.id)} onDragEnd={() => setDrag(null)} onDragOver={(e) => e.preventDefault()} onDrop={() => dropOn(r.id)}>
              <span className="rc-grip" aria-hidden="true">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" /><circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" /></svg>
              </span>
              <span className="rc-bt"><b>{r.name}</b><span>{r.from}</span></span>
              <button type="button" className="jc-x" onClick={() => move(r.id, -1)} disabled={i === 0} aria-label={`Move ${r.name} up`}>↑</button>
              <button type="button" className="jc-x" onClick={() => move(r.id, 1)} disabled={i === rows.length - 1} aria-label={`Move ${r.name} down`}>↓</button>
              <button type="button" role="switch" aria-checked={on} aria-label={`Show ${r.name}`} className={`rc-sw${on ? " on" : ""}`} onClick={() => flipHidden(r.id)}><span /></button>
            </li>
          );
        })}
        <li className="rc-blk fixed"><span className="rc-grip" aria-hidden="true" /><span className="rc-bt"><b>Steps strip</b><span>time and cost, always last</span></span></li>
      </ol>
      <div>
        <div className="rc-plab">Numbers on tiles</div>
        {nums.length ? (
          <>
            <div className="rc-nums">
              {nums.map((n) => {
                const p = picks.find((x) => x.key === n.key);
                return <button key={n.key} type="button" className={`rc-num${p ? " on" : ""}`} aria-pressed={!!p} onClick={() => flipNum(n.key)}>{n.label}{p?.trend ? " · trend" : ""}</button>;
              })}
            </div>
            <p className="jb-sub">Numbers code copied from your tools on the last run. Tap twice for a trend line (from {TREND.min} runs).</p>
          </>
        ) : <p className="jb-sub">After a run, the numbers code copies from your tools show here to pick from.</p>}
      </div>
      {preview.length > 0 && (
        <div className="rc-prev">
          <span className="jb-sub">Preview from the last run{lastRun ? ` (${lastRun})` : ""}</span>
          <div className="rc-prevtiles">{preview.map((n) => <div key={n.key} className="rc-tile"><span className="rc-tl">{n.label}</span><span className="rc-tv">{n.value}</span></div>)}</div>
        </div>
      )}
    </section>
  );
}
