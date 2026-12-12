// Projects (docs/projects.md, slices 1 to 3), ported from the approved mockup's boards: the Projects list (desktop table,
// phone cards) with Active and Done chips, a waiting draft's strip and the New project panel (blank, a template or the draft); a project's page (header with the light, the mode
// switch with Go's confirm, owner, Done when, due and spend with its line; the owner agent's plan card with Go and Not
// now; Board and Log; the four columns with Start, Send back, Done and Reopen); and Today's Projects row. It only draws: every number arrives worked out (dashboard/projects.ts).
import Link from "next/link";
import type { ProjectLine, ProjectView, ProjectsView, TaskCard, Who } from "@/dashboard/projects";
import { SplitBar, Sparkline } from "@/dashboard/components/charts";
import { Mark } from "@/dashboard/components/mark";
import { ActionButton } from "@/dashboard/components/client";
import { SkelLine } from "@/dashboard/components/skeletons";
import { AddTask, BoardCols, BudgetMenu, ModeSwitch, SendBack } from "@/dashboard/components/projectsClient";
import { PlanCard } from "@/dashboard/components/planCard";
import { doneProjectTask, goProjectPlan, reopenProjectTask, skipProjectPlan, startProjectTask, takeProjectTask } from "@/dashboard/projectActions";
import { giveNeededTool } from "@/dashboard/actions";
import { DRAFT_HREF, NEW_PROJECT_HREF, PROJECTS_MISSING } from "@/core/project-rules";
import type { PlanView } from "@/dashboard/projects";

export const PROJECTS_HREF = "/projects";
export const projectHref = (id: string, tab?: "log") => `${PROJECTS_HREF}/${id}${tab ? "?tab=log" : ""}`;
const PLUS = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;
const CLOCK = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 8v4l3 2" /></svg>;

export const Av = ({ w, size }: { w: Who; size?: "s" | "m" | "l" }) => <span className={`pj-av t${w.tint}${size ? ` ${size}` : ""}`} aria-hidden="true">{w.init}</span>;
const Mode = ({ l }: { l: Pick<ProjectLine, "mode" | "modeWord" | "state"> }) => <span className={`pj-mode m-${l.state === "done" || l.state === "dropped" ? "done" : l.mode}`}>{l.modeWord}</span>;
const Bar = ({ share, label, warn }: { share: number; label: string; warn?: boolean }) => (
  <span className={`pj-bar${warn ? " warn" : ""}`}><SplitBar height={5} cut={0} label={label} parts={[{ value: Math.max(0, share), cls: "fill" }, { value: Math.max(0, 1 - share), cls: "rest" }]} /></span>
);
const doneShare = (l: Pick<ProjectLine, "done" | "total">) => (l.total ? l.done / l.total : 0);

// ---- The Projects page

export function ProjectsPage({ v, show, owner }: { v: ProjectsView | null; show: "active" | "done"; owner: boolean }) {
  if (!v) return <div className="dp pj"><div className="pj-head"><h1>Projects</h1></div><div className="pj-empty">{PROJECTS_MISSING}</div></div>;
  const lines = v.lines.filter((l) => (show === "done" ? l.state === "done" || l.state === "dropped" : l.state === "active" || l.state === "paused"));
  const nDone = v.lines.length - v.active;
  const sum = [`${v.active} active`, v.atRisk ? `${v.atRisk} at risk` : "", v.offTrack ? `${v.offTrack} off track` : ""].filter(Boolean).join(" · ");
  return (
    <div className="dp pj">
      <div className="pj-head">
        <h1>Projects</h1>
        <span className="pj-hl">{sum}</span>
        <span className="pj-sp" />
        <nav className="pj-chips" aria-label="Show">
          <Link href={PROJECTS_HREF} className={show === "active" ? "on" : undefined} aria-current={show === "active" ? "true" : undefined}>Active <span>{v.active}</span></Link>
          <Link href={`${PROJECTS_HREF}?show=done`} className={show === "done" ? "on" : undefined} aria-current={show === "done" ? "true" : undefined}>Done <span>{nDone}</span></Link>
        </nav>
        {owner && <Link href={NEW_PROJECT_HREF} className="pj-new">{PLUS}<span className="wide-only">New project</span><span className="phone-only">New</span></Link>}
      </div>
      {owner && v.planning.map((p) => (
        <div key={p.id} className="pj-strip pj-draft">{PLUS}<span>Finish setting up <b>{p.title}</b> · since {p.since}. Nothing runs until you start it.</span><span className="pj-sp" /><Link href={p.href} className="pj-btn dark">Finish setting up</Link></div>
      ))}
      {owner && v.draft && (
        <div className="pj-strip pj-draft">{PLUS}<span>A project draft from {v.draft.from} waits: <b>{v.draft.title}</b>{v.draft.tasks ? ` · ${v.draft.tasks} task${v.draft.tasks === 1 ? "" : "s"}` : ""}. Nothing starts until you create it.</span><span className="pj-sp" /><Link href={DRAFT_HREF} className="pj-btn dark">Open the draft</Link></div>
      )}
      <section className="pj-table" aria-label="Projects">
        <div className="pj-tr pj-th"><span /><span>Project</span><span>Owner</span><span>Mode</span><span>Tasks</span><span>Due</span><span>Spent</span></div>
        {lines.map((l) => (
          <Link key={l.id} href={projectHref(l.id)} className="pj-tr">
            <span role="img" aria-label={l.lightWord} className={`pj-dot l-${l.light}`} />
            <span className="pj-name"><b>{l.title}</b><span className={`pj-why l-${l.light}`}>{l.why}</span></span>
            <span className="pj-who"><Av w={l.owner} />{l.owner.name}</span>
            <Mode l={l} />
            <span className="pj-num">{l.tasksWord}<Bar share={doneShare(l)} label={l.tasksWord} /></span>
            <span className={`pj-due${l.late ? " late" : ""}`}>{l.due}</span>
            <span className="pj-num">{l.spentWord}<Bar share={l.spendShare} warn={l.spendShare >= 0.8} label={`Spent ${l.spentWord}`} /></span>
          </Link>
        ))}
        {!lines.length && <div className="pj-empty">{show === "done" ? "No finished projects yet." : owner ? "No projects yet. Start one with New project." : "No projects yet."}</div>}
      </section>
      <section className="pj-cards" aria-label="Projects">
        {lines.map((l) => <ProjectTile key={l.id} l={l} />)}
        {!lines.length && <div className="pj-empty">{show === "done" ? "No finished projects yet." : "No projects yet."}</div>}
      </section>
    </div>
  );
}

/** A project as a card: the phone list and Today's row. */
function ProjectTile({ l, today }: { l: ProjectLine; today?: boolean }) {
  return (
    <Link href={projectHref(l.id)} className="pj-tile">
      <span className="pj-tile-top"><span role="img" aria-label={l.lightWord} className={`pj-dot sm l-${l.light}`} /><span className={`pj-lw l-${l.light}`}>{l.lightWord}</span><span className="pj-sp" /><Mode l={l} /></span>
      <b>{l.title}</b>
      {!today && <span className={`pj-why l-${l.light}`}>{l.why}</span>}
      <Bar share={doneShare(l)} label={l.tasksWord} />
      <span className="pj-meta">{l.tasksWord} · {l.owner.name} · {l.late ? `was due ${l.due}` : l.due === "None" ? "no due date" : l.due} · {l.spentWord}</span>
      {today && l.checks + Number(l.planWaits) > 0 && <span className="pj-wait">{l.checks + Number(l.planWaits)} wait{l.checks + Number(l.planWaits) === 1 ? "s" : ""} on you</span>}
    </Link>
  );
}

// ---- A project's page

/** The number a project moves (decided 2026-12-11): now, where it started, the target, its status, the pace and its line. */
function NumberStrip({ n }: { n: NonNullable<ProjectView["number"]> }) {
  return (
    <div className="pj-numrow" aria-label={`${n.label}: ${n.line}`}>
      {n.mark ? <Mark m={n.mark} size="m" /> : <span aria-hidden="true" className="pj-nmk">#</span>}
      <span className="pj-nt"><span className="k">{n.label} · from {n.from}</span><span className="pj-nv"><b>{n.now}</b><span>{n.target ? `target ${n.target}` : n.aim.toLowerCase()} · started at {n.start}</span></span></span>
      <span className={`pj-nst t-${n.tone}`}>{n.status}{n.pct != null ? ` · ${n.pct}%` : ""}</span>
      <span className="pj-np">{n.pace}</span>
      {n.series.length > 1 && <Sparkline vals={n.series} height={38} className="pj-nline" label={`${n.label} each morning, now ${n.now}`} />}
    </div>
  );
}

export function ProjectPage({ v, tab, approver, owner, controls }: { v: ProjectView; tab: "board" | "log"; approver: boolean; owner: boolean; controls: boolean }) {
  const l = v.line;
  const id = l.id;
  const cols: { key: keyof ProjectView["board"]; name: string; hint: string }[] = [
    { key: "todo", name: "To do", hint: "" }, { key: "doing", name: "Doing", hint: "at most 3" },
    { key: "blocked", name: "Blocked", hint: v.board.blocked.length ? "needs you" : "" },
    { key: "check", name: "Check", hint: v.board.check.length ? "waits on you" : "" }, { key: "done", name: "Done", hint: "" },
  ];
  return (
    <div className="dp pj pj-one">
      <section className="pj-top" aria-label="Project">
        <div className="pj-top-row">
          <Link href={PROJECTS_HREF} className="pj-crumb">Projects ›</Link>
          <h1>{l.title}</h1>
          <span className="pj-lmeta"><span className={`pj-light l-${l.light}`}><i />{l.lightWord}</span><span className="pj-pmeta">· {l.owner.name} · {l.due === "None" ? "no due date" : l.due} · {l.spentWord}</span></span>
          <span className="pj-sp" />
          <ModeSwitch projectId={id} mode={l.mode} owner={l.owner.name} canChange={owner && v.live} controls={controls} facts={v.goFacts} />
        </div>
        <span className={`pj-why big l-${l.light}`}>{v.health.why}</span>
        {v.number && <NumberStrip n={v.number} />}
        <div className="pj-facts">
          <span className="pj-fact own"><Av w={l.owner} size="l" /><span><span className="k">Owner</span><b>{l.owner.name} · {v.ownerSeat}</b></span></span>
          <span className="pj-fact dw"><span className="k">Done when</span><span className="v">{v.doneWhen}</span></span>
          <span className="pj-fact"><span className="k">Due</span><b>{v.dueWord}</b></span>
          <span className="pj-fact sp">
            <span className="pj-spent"><span className="k">Spent</span><b>{l.spentWord}</b><Bar share={l.spendShare} warn={l.spendShare >= 0.8} label={`Spent ${l.spentWord}`} /></span>
            {v.series.length > 1 && <Sparkline vals={v.series} height={38} className="pj-line" label={`Spend so far, rising to $${l.spent.toFixed(2)}`} />}
          </span>
        </div>
      </section>

      <div className="pj-bar-row">
        <nav className="pj-chips" aria-label="View">
          <Link href={projectHref(id)} className={tab === "board" ? "on" : undefined} aria-current={tab === "board" ? "true" : undefined}>Board</Link>
          <Link href={projectHref(id, "log")} className={tab === "log" ? "on" : undefined} aria-current={tab === "log" ? "true" : undefined}>Log</Link>
        </nav>
        <span className="pj-sp" />
        {owner && v.live && <AddTask projectId={id} reach={v.reach} chains={v.chains} />}
        {owner && <BudgetMenu projectId={id} state={l.state} budget={l.budget} left={v.left} />}
      </div>

      {tab === "board" && v.plan && <ProjectPlan p={v.plan} approver={approver} controls={controls} />}
      {tab === "board" && !v.plan && <div className="pj-strip">{CLOCK}{v.strip}</div>}

      {tab === "board" ? (
        <BoardCols counts={cols.map((c) => ({ key: c.key, name: c.name, n: v.board[c.key].length }))}>
          {cols.map((c) => (
            <section key={c.key} className="pj-col" data-col={c.key} aria-label={c.name}>
              <div className="pj-col-h"><b>{c.name}</b><span className="n">{v.board[c.key].length}</span><span className="pj-sp" /><span className="hint">{c.hint}</span></div>
              {v.board[c.key].map((t) => <Card key={t.id} t={t} projectId={id} canAct={approver && v.live && l.state === "active"} owner={owner} controls={controls} />)}
            </section>
          ))}
        </BoardCols>
      ) : (
        <section className="pj-log" aria-label="Log">
          {v.log.map((x) => (
            <div key={x.id} className="pj-lr"><span className="w">{x.when}</span><b>{x.who}</b><span className="t">{x.what}{x.runId && <> <Link href={`/runs/${x.runId}`}>Run ›</Link></>}</span><span className="c">{x.cost}</span></div>
          ))}
          {!v.log.length && <div className="pj-empty">Nothing has happened yet.</div>}
        </section>
      )}
    </div>
  );
}

function Card({ t, projectId, canAct, owner, controls }: { t: TaskCard; projectId: string; canAct: boolean; owner: boolean; controls: boolean }) {
  const stuck = t.needs.length > 0;
  // Blocked (decided 2026-12-11): what holds it, unless the need strip below says so already
  const held = t.block && t.block.kind !== "tool" ? t.block : null;
  return (
    <div className={`pj-card s-${t.state}${stuck ? " stuck" : ""}${t.block ? " blocked" : ""}`} data-dim-card>
      <b className="pj-ct">{t.title}</b>
      {t.chain && <span className="pj-cdw pj-chain">Runs the {t.chain} chain</span>}
      {t.doneWhen && t.state !== "done" && <span className="pj-cdw">Done when: {t.doneWhen}</span>}
      {t.note && <span className="pj-cdw">Your note: {t.note}</span>}
      {t.result && <Result id={t.id} text={t.result} runId={t.runId} />}
      <span className="pj-cw"><Av w={t.who} size="s" /><span className="pj-cn">{t.who.name}</span>{t.chip && <span className={`pj-chip c-${t.chip.tone}`} title={t.chip.text}>{t.chip.text}</span>}</span>
      {held && <span className="pj-blk">{held.why}</span>}
      {stuck && <NeedStrip t={t} projectId={projectId} owner={owner && canAct} controls={controls} />}
      {held?.kind === "start" && !t.chain && <Link className="pj-btn" href={`/agents/${t.who.id}`}>Open {t.who.name}</Link>}
      {canAct && t.state === "todo" && !stuck && held?.kind !== "start" && <ActionButton className="pj-btn" busyLabel="Starting…" dim disabled={!controls} title={!controls ? "Real runs are off on this OPERATOR" : undefined} action={startProjectTask.bind(null, t.id, projectId)}>{held?.kind === "failed" ? "Try again" : "Start"}</ActionButton>}
      {canAct && stuck && (t.needs.some((n) => n.state === "none" || n.state === "locked")
        ? <ActionButton className="pj-btn" busyLabel="Moving…" dim action={takeProjectTask.bind(null, t.id, projectId)}>Do it myself</ActionButton>
        : <ActionButton className="pj-btn" busyLabel="Starting…" dim disabled={!controls || !t.runAgain} title={!controls ? "Real runs are off on this OPERATOR" : !t.runAgain ? "Give it what it needs first" : undefined} action={startProjectTask.bind(null, t.id, projectId)}>Run again</ActionButton>)}
      {canAct && t.reopen && <ActionButton className="pj-btn" busyLabel="Reopening…" dim action={reopenProjectTask.bind(null, t.id, projectId)}>Reopen</ActionButton>}
      {canAct && t.state === "check" && <span className="pj-two"><SendBack taskId={t.id} projectId={projectId} /><ActionButton className="pj-btn dark" busyLabel="Saving…" dim action={doneProjectTask.bind(null, t.id, projectId)}>Done</ActionButton></span>}
    </div>
  );
}

/** A result stays inside its card (decided 2026-12-11): a long one shows its first lines, with Show all to open it in place. */
const RESULT_FOLD = 280;
function Result({ id, text, runId }: { id: string; text: string; runId: string | null }) {
  const run = runId && <Link href={`/runs/${runId}`}>Run ›</Link>;
  if (text.length <= RESULT_FOLD) return <span className="pj-res">{text}{run && <> {run}</>}</span>;
  return (
    <span className="pj-res fold">
      <input type="checkbox" id={`pj-more-${id}`} className="pj-more-in" />
      <span className="pj-rt">{text}</span>
      <span className="pj-rl"><label htmlFor={`pj-more-${id}`} className="pj-more" />{run}</span>
    </span>
  );
}

/**
 * Needs a tool (docs/needs.md): one row per tool the last run named, the agent's own words marked as such, and what the
 * owner can do now. Give it is the owner's (a write tool asks a confirm and lands at Ask me); Connect opens the connection.
 */
function NeedStrip({ t, projectId, owner, controls }: { t: TaskCard; projectId: string; owner: boolean; controls: boolean }) {
  return (
    <div className="pj-need">
      {t.needs.map((n) => (
        <div key={n.tool} className="pj-nr">
          <span className="pj-nh"><Av w={t.who} size="s" /><b>{n.who} needs {n.label}</b></span>
          {n.why && <span className="pj-nw">“{n.why}” <i>({n.who}’s words)</i></span>}
          <span className="pj-na">
            {n.state === "give" && (owner
              ? <ActionButton className="pj-btn dark sm" busyLabel="Giving…" dim disabled={!controls && n.write} title={!controls && n.write ? "Real runs are off on this OPERATOR" : undefined}
                  confirm={n.write ? { title: `Give ${n.who} ${n.label}?`, body: `Each one comes to your Inbox as a card first. Change it any time on ${n.who}’s Can do.`, lines: [{ k: "Level", v: "Ask me" }, { k: "Sends", v: "Nothing until you approve" }], confirmLabel: "Give it", kind: "dark" } : undefined}
                  action={giveNeededTool.bind(null, t.id, n.tool, true)}>Give it</ActionButton>
              : <span className="pj-nm">The owner can give it</span>)}
            {n.state === "connect" && n.conn && <Link className="pj-btn dark sm" href={`/connections/${n.conn.id}?back=${encodeURIComponent(`/projects/${projectId}`)}`}>Connect {n.conn.name}</Link>}
            {n.state === "has" && <span className="pj-nok">✓ Given{n.write ? " at Ask me" : ""}</span>}
            {n.state === "cando" && <Link className="pj-nm" href={`/agents/${t.who.id}#part-ask`}>Ask you questions is on {n.who}’s Can do ›</Link>}
            {n.state === "locked" && <span className="pj-nm">Only some agents may hold this. That rule is in code.</span>}
            {n.state === "none" && <span className="pj-nm">No tool for this yet</span>}
          </span>
        </div>
      ))}
    </div>
  );
}

/** The owner agent's plan waiting for Go: the shared plan card in its wide look (project page and Inbox). */
export function ProjectPlan({ p, approver, controls }: { p: PlanView; approver: boolean; controls: boolean }) {
  return (
    <PlanCard look="wide" chip="Plan · Ask me" title={p.title} sub={`${p.when} · ${p.cap}`} subShort={p.cap}
      rows={p.rows.map((r) => ({ id: r.id, name: r.who.name, init: r.who.init, av: `t${r.who.tint}`, task: r.title, doneWhen: r.doneWhen }))}
      go={approver ? goProjectPlan.bind(null, p.id) : null} skip={approver ? skipProjectPlan.bind(null, p.id) : null} canDecide={approver} controls={controls}
      foot={p.dropped.length ? <span className="dp-note">Left out by code: {p.dropped.join("; ")}</span> : null} />
  );
}

// ---- Today's Projects row

export function TodayProjectsRow({ d }: { d: { lines: ProjectLine[]; active: number } | null }) {
  if (!d) return null;
  return (
    <section className="pj-today" aria-label="Projects">
      <div className="pj-today-h"><h2>Projects</h2><span>{d.active} active</span><span className="pj-sp" /><Link href={PROJECTS_HREF}>All projects ›</Link></div>
      <div className="pj-today-grid">{d.lines.map((l) => <ProjectTile key={l.id} l={l} today />)}</div>
    </section>
  );
}

export function TodayProjectsSkel() {
  return <section className="pj-today" aria-hidden="true"><div className="pj-today-grid">{[0, 1].map((i) => <div key={i} className="pj-tile"><SkelLine width="60%" /><SkelLine width="85%" /></div>)}</div></section>;
}
