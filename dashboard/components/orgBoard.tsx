// The org chart on Company > Departments (docs/handoffs.md, slice 3; the approved mockup's chart board, in place of the
// floating canvas): the chief of staff in a Leadership box, curved wires down to a dashed box per department, each agent
// a card with its state, what it is on, its runs per day for 14 days (visx, dashboard/components/charts.tsx), its
// success share and spend. The wires carry how many hand-offs went along them in the last 7 days (or today); tap a
// count to see them. Read only: it calls no action. The numbers come from dashboard/org-board-rules.ts.
import Link from "next/link";
import type { Floor } from "@/dashboard/data";
import type { HandoffRow } from "@/core/handoffs";
import type { OrgView, SeatAgent, SeatView } from "@/dashboard/org";
import { deptHue, hireHref } from "@/dashboard/dept-rules";
import { rel } from "@/dashboard/format";
import { initialsOf } from "@/dashboard/dept-feed";
import { boardLines, busiest, chipOf, dayBars, deptLabel, deptSub, okTone, spentSince, successPct, type BarRun } from "@/dashboard/org-board-rules";
import { ColumnChart, SplitBar } from "./charts";
import { BoardRoot, FromChief, Join, LinePanel, RangeToggle, Wires } from "./orgBoardClient";

interface Ctx { f: Floor; spend: Record<string, number>; working: Record<string, string>; runs: BarRun[]; on: Record<string, { id: string; title: string }> }
/** "On: <project>" under a card's chip (docs/projects.md, slice 3). Plain text: the card itself is the agent's link. */
const OnProject = ({ id, c }: { id: string; c: Ctx }) => (c.on[id] ? <span className="obd-chip plain">On: {c.on[id].title}</span> : null);

const flat = (s: SeatView, parent: SeatView | null): { seat: SeatView; parent: SeatView | null }[] => [{ seat: s, parent }, ...s.kids.flatMap((k) => flat(k, s))];

function stateOf(a: SeatAgent, c: Ctx) {
  const waiting = c.f.approvalOwners.filter((o) => o.agent === a.id).length;
  return chipOf({ running: a.state === "running", on: a.state !== "paused" && a.state !== "missing", handTask: c.working[a.id] ?? null, waiting, label: a.look.label });
}

const DOT_WORD = { working: "Working now", waiting: "Waiting on you", idle: "Idle", off: "Off duty" } as const;

function Avatar({ a, size = 28 }: { a: SeatAgent; size?: number }) {
  return <span className="obd-av" style={{ width: size, height: size, background: a.hue ?? undefined }}>{initialsOf(a.name).slice(0, 1)}</span>;
}

function AgentCard({ a, c }: { a: SeatAgent; c: Ctx }) {
  const s = stateOf(a, c);
  const bars = dayBars(c.runs, a.id, c.f.tz, c.f.now);
  const ok = successPct(c.runs, a.id, c.f.now);
  const last = c.f.runs.find((r) => r.agent_id === a.id && r.status !== "skipped");
  const meta = [`$${(c.spend[a.id] ?? 0).toFixed(2)}`, s.dot === "working" ? "now" : last ? rel(last.started_at, c.f.now) : "never run"].join(" · ");
  return (
    <Link href={a.href} className={"obd-card" + (s.dot === "working" ? " live" : "")}>
      <span className="obd-who"><Avatar a={a} /><span className="obd-nm"><b>{a.name}</b><span>{a.role}</span></span><i className={`obd-dot ${s.dot}`} role="img" aria-label={DOT_WORD[s.dot]} /></span>
      <span className={`obd-chip ${s.tone}`}>{s.chip}</span>
      <OnProject id={a.id} c={c} />
      <ColumnChart mini height={22} className="obd-bars" label={`${a.name}: runs per day, last 14 days: ${bars.map((d) => `${d.day} ${d.ok} done${d.failed ? `, ${d.failed} didn’t finish` : ""}`).join("; ")}`} padding={0.18}
        view={{ cols: bars.map((d) => (d.ok + d.failed ? { key: d.day, day: d.day, parts: [{ v: d.ok, cls: "ok" }, { v: d.failed, cls: "bad" }], value: `${d.ok + d.failed}`, note: null } : { key: d.day, day: d.day, kind: "blank" as const, parts: [], value: "0", note: null })),
          hi: Math.max(0, ...bars.map((d) => d.ok + d.failed)), refs: [], refOff: null, avg: [], xTicks: [], money: false }} />
      <span className="obd-foot"><span className="obd-k">SUCCESS</span><b className={`tone-${okTone(ok)}`}>{ok == null ? "–" : `${ok}%`}</b><span className="obd-meta">{meta}</span></span>
    </Link>
  );
}

function OpenSeat({ s, href }: { s: SeatView; href: string | null }) {
  const body = <><b>Open seat</b><span>{s.title}</span><em>{s.proposals.length ? "A hire waits on you" : "Hire for this seat"}</em></>;
  return href ? <Link href={href} className="obd-open">{body}</Link> : <div className="obd-open">{body}</div>;
}

export function OrgBoard({ f, v, rows, asksBy, spend, on = {} }: { f: Floor; v: OrgView; rows: HandoffRow[]; asksBy: Record<string, number>; spend: Record<string, number>; on?: Record<string, { id: string; title: string }> }) {
  const names: Record<string, string> = {};
  for (const a of f.crew) names[a.id] = a.name;
  const lines = boardLines(rows, names, f.tz, f.now);
  const working: Record<string, string> = {};
  for (const r of rows) if (r.state === "working" && !working[r.to_agent]) working[r.to_agent] = r.task;
  const c: Ctx = { f, spend, working, runs: f.runs, on };
  const chief = v.company?.agent ?? null;
  const chiefName = chief?.name ?? "Avery";
  const heads = v.departments.map((d) => ({ id: d.head.agent?.id ?? null, name: d.head.agent?.name ?? null }));

  return (
    <BoardRoot lines={lines} first={busiest(lines)} tz={f.tz} now={f.now}>
      <div className="obd-top"><span className="obd-cap">Who handed work to whom</span><RangeToggle /></div>
      <div className="ob">
        <section className="obd-chart" aria-label="Org chart by department">
          <div className="obd-inner" style={{ "--cols": v.departments.length || 1 } as React.CSSProperties}>
            <div className="obd-lead">
              <span className="obd-lab">LEADERSHIP · {chief ? 1 : 0} AGENT{chief ? "" : "S"}</span>
              {chief ? <ChiefCard a={chief} c={c} asks={asksBy[chief.id] ?? 0} /> : <div className="obd-open"><b>No chief of staff yet</b><span>Seat an agent in the company seat on Edit, so it can hand work to the heads.</span></div>}
            </div>
            <Wires chief={chief?.id ?? null} heads={heads} />
            <div className="obd-depts">
              {v.departments.map((d, i) => {
                const seats = flat(d.head, null);
                const agents = seats.filter((x) => x.seat.agent).length;
                return (
                  <div key={d.id} className="obd-dept" style={{ "--hue": deptHue(i) } as React.CSSProperties}>
                    <span className="obd-lab"><Link href={`/dept/${d.id}`}>{deptLabel(d.name, agents)}</Link><FromChief chief={chief?.id ?? null} head={d.head.agent?.id ?? null} who={chiefName} /></span>
                    <span className="obd-dsub">{deptSub(d.head.agent?.name ?? (d.head.holder === "owner" ? "You" : null), d.spent, d.budget, chiefName)}</span>
                    {seats.map(({ seat, parent }) => (
                      <div key={seat.id} className="obd-seat">
                        {parent && <Join from={parent.agent?.id ?? null} to={seat.agent?.id ?? null} />}
                        {seat.agent ? <AgentCard a={seat.agent} c={c} />
                          : seat.holder === "owner" ? <div className="obd-open you"><b>You</b><span>{seat.title}</span></div>
                          : <OpenSeat s={seat} href={seat.proposals[0] ? `/proposals/${seat.proposals[0].id}` : hireHref(d.id, seat)} />}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
        <aside className="obd-side" aria-label="Hand-offs on this line">
          <LinePanel chief={chiefName} />
          <section className="obd-legend">
            <span><i className="lg-on" />Work handed along it</span>
            <span><i className="lg-off" />Reports to, no hand-offs</span>
            <span><i className="obd-dot working" />Working now · <i className="obd-dot waiting" />Waiting on you</span>
            <span>Bars: runs per day, last 14 days. Tap a number on a line to see its hand-offs; tap a card to open the agent.</span>
          </section>
        </aside>
      </div>
    </BoardRoot>
  );
}

function ChiefCard({ a, c, asks }: { a: SeatAgent; c: Ctx; asks: number }) {
  const s = stateOf(a, c);
  const ok = successPct(c.runs, a.id, c.f.now);
  const week = spentSince(c.runs, a.id, c.f.now);
  return (
    <Link href={a.href} className="obd-card obd-chief">
      <span className="obd-who"><Avatar a={a} size={34} /><span className="obd-nm"><b>{a.name}</b><span>Chief of staff</span></span><span className={`obd-st ${s.dot}`}>{DOT_WORD[s.dot]}<i className={`obd-dot ${s.dot}`} aria-hidden="true" /></span></span>
      <span className="obd-chips"><span className={`obd-chip ${s.tone}`}>{s.chip}</span><span className="obd-chip plain">{asks} ask{asks === 1 ? "" : "s"} this week</span><OnProject id={a.id} c={c} /></span>
      <span className="obd-foot"><span className="obd-k">SUCCESS</span>
        <SplitBar height={5} className="obd-ok" label={ok == null ? "No work runs in 14 days" : `${ok}% of work runs finished`} parts={ok == null ? [{ value: 1, cls: "none" }] : [{ value: ok, cls: "g" }, { value: 100 - ok, cls: "rest" }]} />
        <b className={`tone-${okTone(ok)}`}>{ok == null ? "–" : `${ok}%`}</b><span>${week.toFixed(2)} this week</span></span>
    </Link>
  );
}
