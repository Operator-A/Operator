// A department's Overview tab (overview slices 1 and 2), built to the approved canvas: what needs you, the written
// report (each line with chips to the runs it came from, each opening a Rate popover, docs/learning.md), the Scoreboard (scoreboard slice 2), four tiles, runs per
// day, drafts this week, the agents and the chains. It only draws: every number arrives worked out (dashboard/overview-rules.ts),
// and every report line arrives already checked against its runs (core/report-rules.ts).
import Link from "next/link";
import { RunChip } from "@/dashboard/components/rateRow";
import { react, runGlance } from "@/dashboard/actions";
import type { Drafts, OvLine, OvReport, StepState, WeekCounts } from "@/dashboard/overview-rules";
import { STEP_WORD, money } from "@/dashboard/overview-rules";
import { ColHeadline, ColumnChart, LineChart, SplitBar, colPoints, linePoints } from "@/dashboard/components/charts";
import { ChartHover } from "@/dashboard/components/chartHover";
import type { ColHead, ColView, LineHead, LineView } from "@/core/chart-rules";
import { draftsHead, splitRows } from "@/core/chart-rules";

export interface OvNeed { kind: "approve" | "failed"; title: string; sub: string; href: string; btn: string }
export interface OvAgent { id: string; name: string; initial: string; hue: string; where: string; next: string; last: string; state: string; bad: boolean; href: string }
export interface OvChain { key: string; name: string; on: boolean; steps: { name: string; state: StepState }[]; when: string | null; href: string }
export interface OverviewData {
  name: string;
  report: OvReport;
  needs: OvNeed[];
  week: WeekCounts; waiting: number; waitingSub: string; claudeCount: number;
  runs: { view: ColView; head: ColHead };
  drafts: Drafts; draftsBefore: Drafts | null; trust: string | null;
  agents: OvAgent[]; agentsHref: string;
  chains: OvChain[]; chainsHref: string;
}

const KIND: Record<OvNeed["kind"], { word: string; cls: string }> = { approve: { word: "To approve", cls: "yel" }, failed: { word: "Failed run", cls: "red" } };

export function Overview({ d, goal, write, goalChart, banner, board }: { d: OverviewData; goal: React.ReactNode; write: React.ReactNode; goalChart?: React.ReactNode; banner?: React.ReactNode; board: React.ReactNode }) {
  return (
    <div className="dp-scroll">
      {banner}
      <div className="ov">
        <Needs d={d} />

        {/* the Scoreboard (scoreboard slice 2): every agent here, behind first, in place of AI spend by agent */}
        {board}

        <div className="ov-top">
          <Report r={d.report} write={write} />

          <div className="ov-tiles">
            <WeekTile d={d} />
            <WaitingTile d={d} />
            <SpendTile d={d} />
            {goal}
          </div>
        </div>

        <div className="ov-charts">
          <RunsChart d={d} />
          <DraftsChart d={d} />
        </div>

        <div className="ov-mid">
        {goalChart}
        <Agents d={d} />
        </div>

        <Chains d={d} />
      </div>
    </div>
  );
}

// Each widget of the Overview on its own (packs slice 2), so a pack's layout (dashboard/components/widgetGrid.tsx)
// can place them; the default Overview above places them as it always did.

/** What needs you: drafts waiting and failed runs. Nothing when nothing does. */
export function Needs({ d }: { d: OverviewData }) {
  if (!d.needs.length) return null;
  return (
    <section className="ov-needs" aria-label="Needs you">
      {d.needs.map((n, i) => (
        <div key={i} className="ov-need">
          <span className={`ov-kind ${KIND[n.kind].cls}`}>{KIND[n.kind].word}</span>
          <span className="ov-need-t"><b>{n.title}</b> {n.sub}</span>
          <Link href={n.href} scroll={false} className={`dp-btn${n.kind === "approve" ? " dark" : ""}`}>{n.btn}</Link>
        </div>
      ))}
    </section>
  );
}

export const WeekTile = ({ d }: { d: OverviewData }) => <div className="ov-card ov-tile"><span className="ov-tl">Runs, last 7 days</span><b>{d.week.runs}</b><span className="ov-ts">{d.week.finished} finished · {d.week.failed} failed</span></div>;
export const WaitingTile = ({ d }: { d: OverviewData }) => <div className="ov-card ov-tile"><span className="ov-tl">Waiting on you</span><b>{d.waiting}</b><span className="ov-ts">{d.waitingSub}</span></div>;
export const SpendTile = ({ d }: { d: OverviewData }) => <div className="ov-card ov-tile"><span className="ov-tl">AI spend, last 7 days</span><b>{money(d.week.costUsd)}</b><span className="ov-ts">{d.claudeCount ? `Agents in Claude use your Claude plan: $0` : "Every run’s model cost"}</span></div>;

export function RunsChart({ d }: { d: OverviewData }) {
  const { view, head } = d.runs;
  return (
    <figure className="ov-card ov-fig">
      <figcaption><b>Runs per day</b><span>last 14 days</span></figcaption>
      <ColHeadline head={head} />
      <ColumnChart className="ov-runs" view={view} height={RUNS_H} label={`Runs per day for 14 days: ${d.week.runs} in the last 7 days, ${d.week.failed} failed`}
        hover={<ChartHover pts={colPoints(view, RUNS_H)} height={RUNS_H - 24} ring={false} />} />
      <div className="ov-legend"><span><i className="ok" />Finished</span><span><i className="bad" />Failed</span><span>Faded: the week before</span></div>
    </figure>
  );
}
const RUNS_H = 176;

export function DraftsChart({ d }: { d: OverviewData }) {
  const dr = d.drafts;
  const { rows } = splitRows([
    { key: "a", label: "as written", short: "as written", v: dr.asWritten, cls: "a" },
    { key: "e", label: "edited", short: "edited", v: dr.edited, cls: "e" },
    { key: "r", label: "rejected", short: "rejected", v: dr.rejected, cls: "r" },
    { key: "w", label: "waiting", short: "waiting", v: dr.waiting, cls: "w" },
  ], { word: String });
  const head = draftsHead(dr, d.draftsBefore);
  return (
    <figure className="ov-card ov-fig">
      <figcaption><b>Drafts</b><span>last 7 days</span></figcaption>
      {dr.total > 0 ? (
        <>
          <div className="ov-goalhead"><b>{head.big}</b><span className="s">{head.sub}</span></div>
          <SplitBar className="ov-split" height={36} cut={3} label={rows.map((r) => `${r.word} ${r.label}`).join(", ")}
            parts={rows.map((r) => ({ value: r.v, cls: r.cls, label: r.onBar }))} />
          <div className="ov-keys">{rows.map((r) => <span key={r.key}><i className={r.cls} /><b>{r.word}</b> {r.label}</span>)}</div>
          {head.change && <span className={`tc-chg sm${head.change.tone ? ` ${head.change.tone}` : ""}`}>{head.change.text}</span>}
        </>
      ) : <p className="ov-empty">No drafts from {d.name} in the last 7 days.</p>}
      {d.trust && <div className="ov-note">{d.trust}</div>}
    </figure>
  );
}

export function Agents({ d }: { d: OverviewData }) {
  return (
    <section className="ov-card ov-agents" aria-label="Agents">
      <div className="ov-sec-h"><b>Agents</b><span>latest result and next run</span><Link href={d.agentsHref} className="ov-more">All agents</Link></div>
      {d.agents.map((a) => (
        <Link key={a.id} href={a.href} scroll={false} className="ov-agent">
          <span className="ov-av" style={{ "--h": a.hue } as React.CSSProperties}>{a.initial}</span>
          <span className="ov-an"><b>{a.name}</b> · {a.where}</span>
          <span className="ov-next">{a.next}</span>
          <span className="ov-last">{a.last}</span>
          <span className={`ov-state${a.bad ? " bad" : ""}`}>{a.state}</span>
        </Link>
      ))}
      {!d.agents.length && <p className="ov-empty">No agents in {d.name} yet.</p>}
    </section>
  );
}

/** The chains and how each one's last run went. Nothing when the department has none. */
export function Chains({ d }: { d: OverviewData }) {
  if (!d.chains.length) return null;
  return (
    <section className="ov-card ov-chains" aria-label="Chains">
      <div className="ov-sec-h"><b>Chains</b><span>last run of each</span><Link href={d.chainsHref} className="ov-more">All chains</Link></div>
      {d.chains.map((c) => (
        <Link key={c.key} href={c.href} className="ov-chain">
          <b>{c.name}{c.on ? "" : " (off)"}</b>
          <span className="ov-steps">
            {c.steps.map((st, i) => (
              <span key={i} className="ov-stepw">{i > 0 && <span className="ov-arrow" aria-hidden="true">→</span>}<span className={`ov-step ${st.state}`}>{st.name} <small>{STEP_WORD[st.state]}</small></span></span>
            ))}
          </span>
          <span className="ov-when">{c.when ?? "Hasn’t run in 30 days"}</span>
        </Link>
      ))}
    </section>
  );
}

/** The goal tile: the department's first goal, measured in code, or a line saying there's none. */
export function GoalTile({ title, line, pct, href }: { title: string | null; line: string; pct: number | null; href: string }) {
  return (
    <Link href={href} className="ov-card ov-tile ov-goal">
      <span className="ov-tl">{title ? `Goal: ${title}` : "Goals"}</span>
      {pct != null ? <b>{Math.round(pct)}%</b> : <b className="sm">{title ? "Not measured yet" : "None yet"}</b>}
      {pct != null && <span className="ov-meter"><i style={{ width: `${Math.max(2, Math.min(100, pct))}%` }} /></span>}
      <span className="ov-ts">{line}</span>
    </Link>
  );
}

/**
 * A goal over time (overview slice 4; useful charts slice 1), to the approved mockup: its latest value with Met or
 * Behind, the gap to the target and the week's change, then one saved reading a day as a line with a value axis, the
 * target drawn with its short side shaded, missing days dotted and a quiet stretch named. Everything arrives worked out
 * in code (core/chart-rules.ts); visx scales it (dashboard/components/charts.tsx).
 */
export function GoalChart({ title, href, view, head, value, status, note }: { title: string; href: string; view: LineView; head: LineHead; value: string | null; status: { word: string; good: boolean } | null; note: string }) {
  const pts = view.pts;
  return (
    <figure className="ov-card ov-fig ov-goalfig">
      <figcaption><b>{title}</b><span>goal over time</span><Link href={href} className="ov-more">Goal</Link></figcaption>
      {value && (
        <div className="ov-goalhead">
          <b>{value}</b>
          {status && <span className={`ov-kind ${status.good ? "mint" : "bad"}`}>{status.word}</span>}
          {head.badge && <span className="ov-kind acc">{head.badge}</span>}
          <span className="s">{[head.gap?.text, head.change?.text].filter(Boolean).join(" · ")}</span>
        </div>
      )}
      {pts.length >= 2 ? (
        <LineChart className="ov-goalline" view={view} height={196} band label={`${title}: ${pts.map((p) => `${p.day} ${p.value}`).join(", ")}${view.targetWord ? `; ${view.targetWord}` : ""}`}
          hover={<ChartHover pts={linePoints(view, 196)} height={172} />} />
      ) : (
        <div className="ov-goalwait"><span className="ov-kind acc">Needs data</span></div>
      )}
      <div className="ov-foot">{note}</div>
    </figure>
  );
}

const Lines = ({ title, lines, todo }: { title: string; lines: OvLine[]; todo?: boolean }) => (
  <div className="ov-rsec">
    <h3>{title}</h3>
    {lines.map((l, i) => (
      // a div, not a p: a chip's popover holds blocks (the words box, a toast)
      <div key={i} className={`ov-line${todo ? " todo" : ""}`}>{l.text}{l.chips.map((c, j) => <RunChip key={j} label={c.label} runId={c.runId} failed={c.failed} glance={runGlance} rate={react} />)}</div>
    ))}
  </div>
);

/** The written report: Today or the last 7 days, each line with chips to its runs, what runs next, and Write it now. */
export function Report({ r, write }: { r: OvReport; write: React.ReactNode }) {
  return (
    <article className="ov-card ov-report">
      <div className="ov-report-h">
        <div><h2>{r.heading}</h2>{r.sub && <span className="ov-sub">{r.sub}</span>}</div>
        <nav className="ov-period" aria-label="Report period">
          <Link href={r.dayHref} scroll={false} aria-current={!r.week ? "true" : undefined}>Today</Link>
          <Link href={r.weekHref} scroll={false} aria-current={r.week ? "true" : undefined}>Last 7 days</Link>
        </nav>
      </div>
      {r.empty && <p className="ov-empty">{r.empty}</p>}
      {r.sections.map((x) => <Lines key={x.title} title={x.title} lines={x.lines} todo={x.todo} />)}
      {r.coming.length > 0 && (
        <div className="ov-rsec">
          <h3>Coming up</h3>
          {r.coming.map((c, i) => <p key={i} className="ov-line">{c.text}<Link href={c.href} className="ov-chip">Schedule</Link></p>)}
        </div>
      )}
      <div className="ov-rfoot">
        <span>{r.note}</span>
        {write}
        {r.allHref && <Link href={r.allHref}>{r.allLabel}</Link>}
      </div>
    </article>
  );
}
