"use client";
// The agent page's four tiles and its Scoreboard tab (docs/scoreboard.md, slice 1), as in the approved mockup: its
// number with its 30-day line (useful charts slice 1: headline, axis, gaps, quiet stretch, hover), then Cost, Approvals and Results, the charts drawn with visx (charts.tsx). Every number comes worked out from
// the server (core/scoreboard-rules.ts); this file only draws it and sends the owner's pick to setAgentNumber.
import { useState } from "react";
import type { ScoreboardData } from "@/dashboard/agentPage";
import { type Better, type Choice, type ScoreInput } from "@/core/scoreboard-rules";
import { GAP_DAYS, splitRows } from "@/core/chart-rules";
import { TRUST_WORDS } from "@/dashboard/agent-page-rules";
import { ColumnChart, LineChart, SplitBar, colPoints, linePoints } from "@/dashboard/components/charts";
import { ChartHover } from "@/dashboard/components/chartHover";

/** The number chart's height: the plot and its date row. */
const CHART_H = 236;
const COST_H = 132;

type Result = { ok: boolean; text: string };
const LIGHT_CLASS = { green: "g", amber: "a", red: "r" } as const;

/** The four tiles under the hero: each opens the Scoreboard at its card. */
export function ScoreTiles({ s, owner, onOpen }: { s: ScoreboardData; owner: boolean; onOpen: (id: string) => void }) {
  const n = s.number;
  return (
    <div className="asb-tiles">
      {n ? (
        <button type="button" className="asb-tile" onClick={() => onOpen("asb-number")}>
          <span className="t">Its number</span>
          <span className="v">{n.light && <i className={`asb-dot ${LIGHT_CLASS[n.light]}`} />}<b>{n.value ?? "None yet"}</b>{n.value && <span className="u">{n.label}</span>}</span>
          <span className={`s${n.light ? ` ${LIGHT_CLASS[n.light]}` : ""}`}>{n.word}</span>
        </button>
      ) : (
        <button type="button" className={`asb-tile${owner && s.choices.length ? " pick" : ""}`} onClick={() => onOpen("asb-number")}>
          <span className="t">Its number</span><b className="m">Not picked yet</b>
          <span className="s acc">{owner ? (s.choices.length ? "Pick its number" : "Nothing counted yet") : "The owner picks it"}</span>
        </button>
      )}
      <button type="button" className="asb-tile" onClick={() => onOpen("asb-cost")}>
        <span className="t">Cost this month</span><b className={s.cost.claude ? "m" : undefined}>{s.cost.value}</b><span className="s">{s.cost.sub}</span>
      </button>
      <button type="button" className="asb-tile" onClick={() => onOpen("asb-approvals")}>
        <span className="t">Approvals</span><b className={s.approvals.total ? undefined : "m"}>{s.approvals.value}</b><span className="s">{s.approvals.sub}</span>
      </button>
      <button type="button" className="asb-tile" onClick={() => onOpen("asb-results")}>
        <span className="t">Results</span><b>{s.results.value}</b><span className="s">{s.results.sub}</span>
      </button>
    </div>
  );
}

/** The owner's picker: the numbers its runs counted and its department's goals, which way is better, and a target. */
function Picker({ s, name, pick, busy, onSave, wide }: { s: ScoreboardData; name: string; pick: (i: ScoreInput | null) => void; busy: boolean; onSave: string; wide: boolean }) {
  const cur = s.picked;
  const curId = cur ? (cur.source === "run" ? `run:${cur.key}` : `goal:${cur.goalId}`) : s.choices[0]?.id ?? null;
  const [sel, setSel] = useState<string | null>(curId);
  // which way is better is asked, never guessed: Save waits until it is picked
  const [better, setBetter] = useState<Better | null>(cur?.source === "run" ? cur.better : null);
  const [target, setTarget] = useState(cur?.source === "run" && cur.target != null ? String(cur.unit === "pct" ? Math.round(cur.target * 1000) / 10 : cur.target) : "");
  const c: Choice | undefined = s.choices.find((x) => x.id === sel);
  const save = () => {
    if (!c) return;
    if (c.source === "run" && !better) return;
    pick(c.source === "goal" ? { source: "goal", goalId: c.goalId } : { source: "run", key: c.key, better, target });
  };
  return (
    <div className={wide ? "asb-pick wide" : "asb-pick"}>
      <div className={wide ? "asb-opts grid" : "asb-opts"}>
        {!wide && <span className="h">Numbers {name}’s runs count</span>}
        {s.choices.map((o) => (
          <button key={o.id} type="button" className={`asb-opt${o.id === sel ? " on" : ""}`} aria-pressed={o.id === sel} onClick={() => setSel(o.id)}>
            {wide ? <><b>{o.label}</b><span>{o.now}</span></> : <><span className="l">{o.label}</span><span className="n">{o.now}</span></>}
          </button>
        ))}
      </div>
      <div className="asb-side">
        {c?.source === "goal" ? (
          <span className="note">A goal’s light comes from the goal itself: on track, behind or missed. Change its target on the Goals tab.</span>
        ) : (
          <>
            <span className="h">Better when it’s</span>
            <div className="asb-seg">
              <button type="button" className={better === "down" ? "on" : undefined} aria-pressed={better === "down"} onClick={() => setBetter("down")}>Lower</button>
              <button type="button" className={better === "up" ? "on" : undefined} aria-pressed={better === "up"} onClick={() => setBetter("up")}>Higher</button>
            </div>
            <label htmlFor="asb-target" className="h">Target (optional)</label>
            <input id="asb-target" inputMode="decimal" placeholder={c?.unit === "pct" ? "Like 40 (for 40%)" : "Like 0"} value={target} onChange={(e) => setTarget(e.target.value)} />
          </>
        )}
        <button type="button" className="asb-save" disabled={busy || !c || (c.source === "run" && !better)} onClick={save}>{busy ? "Saving…" : onSave}</button>
        <span className="note">Counted in code on every run. Only you can change it, and it never changes what {name} may do.</span>
      </div>
    </div>
  );
}

/** The Scoreboard tab. */
export function AgentScoreboard({ s, name, onSeeRuns, act, busy, run }: {
  s: ScoreboardData; name: string; onSeeRuns: () => void;
  act: ((i: ScoreInput | null) => Promise<Result>) | null;
  busy: boolean; run: (fn: () => Promise<Result>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [fit, setFit] = useState(false);
  const n = s.number;
  const better = s.picked?.source === "run" ? (s.picked.better === "up" ? "higher is better" : "lower is better") : null;
  const pick = (i: ScoreInput | null) => act && run(async () => { const r = await act(i); if (r.ok) setOpen(false); return r; });
  const a = s.approvals;
  const apRows = splitRows([{ key: "g", label: "as-is", short: "as-is", v: a.asIs, cls: "g" }, { key: "a", label: "edited", v: a.edited, cls: "a" }, { key: "r", label: "turned down", v: a.turnedDown, cls: "r" }], { word: String }).rows;

  return (
    <div className="asb">
      {n ? (
        <section id="asb-number" className="asb-card asb-num" aria-label="Its number">
          <div className="asb-num-h">
            <div className="asb-num-t">
              <span className="asb-num-name"><b>{n.label}</b>{n.head.badge && <span className="asb-badge">{n.head.badge}</span>}</span>
              {n.value && (
                <span className="asb-num-big">
                  <b>{n.value}</b>
                  {n.head.change && <span className={`asb-move${n.head.change.tone ? ` ${n.head.change.tone}` : ""}`}>{n.head.change.text}</span>}
                  <span className="s">{n.head.gap ? `${n.head.gap.text}${better ? ` · ${better}` : ""}` : n.about}</span>
                </span>
              )}
            </div>
            <div className="asb-num-act">
              {n.chart?.targetOff && <button type="button" className="asb-chg" aria-pressed={fit} onClick={() => setFit((f) => !f)}>{fit ? "Fit to the line" : "Show the target"}</button>}
              {act && <button type="button" className="asb-chg" aria-expanded={open} onClick={() => setOpen((x) => !x)}>{open ? "Close" : "Change"}</button>}
            </div>
          </div>
          {open && act && <Picker s={s} name={name} pick={pick} busy={busy} onSave="Save" wide={false} />}
          {n.chart && n.chart.pts.length > 1 ? (
            <>
              <LineChart className="asb-chart" view={n.chart} height={CHART_H} showTarget={fit}
                label={`${n.label}, last 30 days: ${n.chart.pts.map((p) => `${p.day} ${p.value}`).join(", ")}${n.chart.targetWord ? `; ${n.chart.targetWord}` : ""}${n.chart.quiet ? `; ${n.chart.quiet.title}` : ""}`}
                hover={<ChartHover pts={linePoints(n.chart, CHART_H, fit)} height={CHART_H - 24} />} />
              <div className="asb-num-f">
                <span className="asb-legend">
                  <span><i className="ln" />Readings</span>
                  {n.chart.pts.some((p, i) => i > 0 && p.t - n.chart!.pts[i - 1].t > GAP_DAYS * 864e5) && <span><i className="gap" />Days with no reading</span>}
                  {n.chart.target != null && <span><i className="tgt" />Target</span>}
                </span>
                <span className="s">{n.source} · <button type="button" className="asb-lnk" onClick={onSeeRuns}>See its runs</button></span>
              </div>
            </>
          ) : <p className="asb-quiet">{n.value ? "One reading so far. The line draws once it has two." : "Nothing counted in the last 30 days."}</p>}
        </section>
      ) : (
        <section id="asb-number" className="asb-card asb-empty" aria-label="Pick its number">
          <span className="asb-empty-h"><b>What number should {name} move?</b>
            <span className="s">{s.choices.length ? `These are the numbers its runs counted in the last 30 days${s.choices.some((c) => c.source === "goal") ? ", and its department’s goals" : ""}. Pick one and it shows on the Scoreboard.` : `${name}’s runs haven’t counted a number in the last 30 days. Once they do, you can pick one here.`}</span>
          </span>
          {act && s.choices.length > 0 && <Picker s={s} name={name} pick={pick} busy={busy} onSave={`Make it ${name}’s number`} wide />}
          {!act && s.choices.length > 0 && <span className="s">The owner picks its number.</span>}
        </section>
      )}

      <div className="asb-three">
        <section id="asb-cost" className="asb-card" aria-label="Cost">
          <span className="asb-h"><b>Cost</b><span>this month</span></span>
          {s.cost.claude || !s.cost.chart ? (
            <p className="asb-quiet">{s.cost.line}</p>
          ) : (
            <>
              <span className="asb-big"><b>{s.cost.chart.head.big}</b> <span>{s.cost.chart.head.sub}</span></span>
              {s.cost.chart.head.extra && <span className="s">{s.cost.chart.head.extra}</span>}
              <ColumnChart className="asb-cost" view={s.cost.chart.view} height={COST_H} padding={0.3} label={`Cost per day this month. ${s.cost.chart.head.big} ${s.cost.chart.head.sub}. ${s.cost.line}`}
                hover={<ChartHover pts={colPoints(s.cost.chart.view, COST_H)} height={COST_H - 24} ring={false} />} />
              <span className="s">{s.cost.line}</span>
            </>
          )}
        </section>
        <section id="asb-approvals" className="asb-card" aria-label="Approvals">
          <span className="asb-h"><b>Approvals</b><span>last 30 days</span></span>
          {a.total ? (
            <>
              <span className="asb-big"><b>{a.asIs} of {a.total}</b> <span>went through as-is</span></span>
              <SplitBar className="asb-split" height={24} cut={3} label={`${a.asIs} as-is, ${a.edited} edited, ${a.turnedDown} turned down`}
                parts={apRows.map((r) => ({ value: r.v, cls: r.cls, label: r.onBar }))} />
              <span className="asb-keys">{apRows.map((r) => <span key={r.key}><b className={r.cls}>{r.word}</b> {r.label}</span>)}</span>
            </>
          ) : <p className="asb-quiet">{a.sub}.</p>}
          {s.trust.map((t) => (
            <div key={t.label} className="asb-trust"><span><b>{t.label}</b> · {TRUST_WORDS[t.level]}</span><span className="s">{t.line}</span></div>
          ))}
        </section>
        <section id="asb-results" className="asb-card" aria-label="Results">
          <span className="asb-h"><b>Results</b><span>this month</span></span>
          {s.results.rows.map((r) => <span key={r.label} className="asb-row"><span>{r.label}</span><b>{r.value}</b></span>)}
          <button type="button" className="asb-lnk" onClick={onSeeRuns}>See its runs</button>
        </section>
      </div>
    </div>
  );
}
