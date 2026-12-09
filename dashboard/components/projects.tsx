// Projects (docs/projects.md, slice 1), ported from the approved mockup's boards: the Projects list (desktop table,
// phone cards) with Active and Done chips and the New project panel; a project's page (header with the light, mode,
// owner, Done when, due and spend with its line; Board and Log; the four columns with Start, Send back and Done); and
// Today's Projects row. It only draws: every number arrives worked out (dashboard/projects.ts).
import Link from "next/link";
import type { ProjectLine, ProjectView, ProjectsView, TaskCard, Who } from "@/dashboard/projects";
import { SplitBar, Sparkline } from "@/dashboard/components/charts";
import { ActionButton } from "@/dashboard/components/client";
import { SkelLine } from "@/dashboard/components/skeletons";
import { AddTask, BoardCols, BudgetMenu, NewProjectPanel, SendBack } from "@/dashboard/components/projectsClient";
import { doneProjectTask, startProjectTask } from "@/dashboard/projectActions";
import { MODE_WORDS, MODES, PROJECTS_MISSING } from "@/core/project-rules";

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

export function ProjectsPage({ v, show, newOpen, owner }: { v: ProjectsView | null; show: "active" | "done"; newOpen: boolean; owner: boolean }) {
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
        {owner && <Link href={`${PROJECTS_HREF}?new=1`} className="pj-new">{PLUS}<span className="wide-only">New project</span><span className="phone-only">New</span></Link>}
      </div>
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
      {owner && newOpen && <NewProjectPanel owners={v.owners} goals={v.goals} budget={v.budgetStart} closeHref={PROJECTS_HREF} />}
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
      {today && l.checks > 0 && <span className="pj-wait">{l.checks} wait{l.checks === 1 ? "s" : ""} on you</span>}
    </Link>
  );
}

// ---- A project's page

export function ProjectPage({ v, tab, approver, owner, controls }: { v: ProjectView; tab: "board" | "log"; approver: boolean; owner: boolean; controls: boolean }) {
  const l = v.line;
  const id = l.id;
  const cols: { key: keyof ProjectView["board"]; name: string; hint: string }[] = [
    { key: "todo", name: "To do", hint: "" }, { key: "doing", name: "Doing", hint: "at most 3" },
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
          <div className="pj-seg" role="radiogroup" aria-label="Mode">
            {MODES.map((m) => <button key={m} type="button" role="radio" aria-checked={l.mode === m} className={l.mode === m ? "on" : undefined} disabled={m !== "watch"} title={m === "watch" ? "You start each task" : "Comes in the next update: the owner agent’s check-ins"}>{MODE_WORDS[m]}</button>)}
          </div>
        </div>
        <span className={`pj-why big l-${l.light}`}>{v.health.why}</span>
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
        {owner && v.live && <AddTask projectId={id} reach={v.reach} />}
        {owner && <BudgetMenu projectId={id} state={l.state} budget={l.budget} left={v.left} />}
      </div>

      {tab === "board" && <div className="pj-strip">{CLOCK}{l.state === "paused" ? "Paused: nothing starts until you resume it." : !v.live ? "This project has ended." : "Watch: nothing starts on its own. Tap Start on a To do card."}</div>}

      {tab === "board" ? (
        <BoardCols counts={cols.map((c) => ({ key: c.key, name: c.name, n: v.board[c.key].length }))}>
          {cols.map((c) => (
            <section key={c.key} className="pj-col" data-col={c.key} aria-label={c.name}>
              <div className="pj-col-h"><b>{c.name}</b><span className="n">{v.board[c.key].length}</span><span className="pj-sp" /><span className="hint">{c.hint}</span></div>
              {v.board[c.key].map((t) => <Card key={t.id} t={t} projectId={id} canAct={approver && v.live && l.state === "active"} controls={controls} />)}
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

function Card({ t, projectId, canAct, controls }: { t: TaskCard; projectId: string; canAct: boolean; controls: boolean }) {
  return (
    <div className={`pj-card s-${t.state}`} data-dim-card>
      <b className="pj-ct">{t.title}</b>
      {t.doneWhen && t.state !== "done" && <span className="pj-cdw">Done when: {t.doneWhen}</span>}
      {t.note && <span className="pj-cdw">Your note: {t.note}</span>}
      {t.result && <span className="pj-res">{t.result}{t.runId && <> <Link href={`/runs/${t.runId}`}>Run ›</Link></>}</span>}
      <span className="pj-cw"><Av w={t.who} size="s" />{t.who.name}<span className="pj-sp" />{t.chip && <span className={`pj-chip c-${t.chip.tone}`}>{t.chip.text}</span>}</span>
      {canAct && t.state === "todo" && <ActionButton className="pj-btn" busyLabel="Starting…" dim disabled={!controls} title={!controls ? "Real runs are off on this OPERATOR" : undefined} action={startProjectTask.bind(null, t.id, projectId)}>Start</ActionButton>}
      {canAct && t.state === "check" && <span className="pj-two"><SendBack taskId={t.id} projectId={projectId} /><ActionButton className="pj-btn dark" busyLabel="Saving…" dim action={doneProjectTask.bind(null, t.id, projectId)}>Done</ActionButton></span>}
    </div>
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
