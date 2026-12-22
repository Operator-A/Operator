// Born teammates (docs/job-maps.md, jobs slice 3b, decided 2026-12-13): the teammates under the jobs map and a teammate's
// page. Server components: every number is worked out in code (core/teammate-rules.ts); the owner's taps are in
// teamClient.tsx.
import Link from "next/link";
import { TEAMMATE } from "@/core/teammate-rules";
import type { TeamCard, TeammatePage } from "@/core/teammates";
import { EditTeammate, UnTeammate } from "./teamClient";

/** The teammates under the jobs map (simpler menu, decided 2026-12-22: the Team page left the menu). An offer to name one is an
 * Inbox card; each teammate opens its own page under Jobs. */
export function TeammateList({ mates }: { mates: readonly TeamCard[] }) {
  return (
    <section aria-label="Teammates" className="jb-glass tm-box tm-list">
      <span className="jb-lab">Teammates · {mates.length}</span>
      {!mates.length && <p className="jb-sub">None yet. A step that comes back clean {TEAMMATE.streak} runs in a row is offered to you in the Inbox to name. Named ones show here, and on the steps they do.</p>}
      {mates.length > 0 && (
        <div className="tm-grid">
          {mates.map((t) => (
            <Link key={t.id} href={`/jobs/teammates/${t.id}`} className="jb-glass tm-card">
              <div className="jb-row"><span className="tm-badge" aria-hidden="true">{t.initials}</span><div className="tm-who"><b>{t.name}</b><span>{t.what}</span></div></div>
              <div className="jb-row wrap"><span className="jb-chip grey">{t.model}</span>{t.action ? <span className="jb-chip blue">{t.action}</span> : <span className="jb-chip green">Writes words</span>}</div>
              <span className="jb-sub">In {t.jobs} {t.jobs === 1 ? "job" : "jobs"} · {t.record.runs} runs · {t.words}</span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

export function TeammateView({ t, owner, models }: { t: TeammatePage; owner: boolean; models: { id: string; label: string }[] }) {
  const r = t.record;
  return (
    <div className="dp jb tm">
      <nav aria-label="Breadcrumb" className="jb-crumb"><Link href="/jobs">Jobs</Link> / {t.name}</nav>
      <div className="jb-head">
        <span className="tm-badge big" aria-hidden="true">{t.initials}</span>
        <div className="jb-title"><h1>{t.name}</h1><p>{t.born ? <>Born from “{t.born.title}” in {t.born.jobTitle}</> : "A teammate"}</p></div>
      </div>
      <div className="tm-cols">
        <div className="tm-main">
          <section className="jb-glass tm-box" aria-label="How it works">
            <span className="jb-lab">How it works</span>
            <p className="tm-how">{t.instructions}</p>
            <div className="jb-row wrap"><span className="jb-chip blue">{t.model}</span>{t.reads.map((x) => <span key={x} className="jb-chip grey">Reads {x}</span>)}{t.action && <span className="jb-chip you">{t.action}</span>}{t.checks && <span className="jb-chip you">Check it first · on</span>}</div>
            <span className="jb-sub">A change here applies in every job it works in. Its reads and its one action never grow on their own: only your save of a map adds one.</span>
            {owner && <EditTeammate id={t.id} name={t.name} instructions={t.instructions} model={t.modelId} models={models} />}
          </section>
          <section className="jb-glass tm-box" aria-label="Record">
            <span className="jb-lab">Record, last {TEAMMATE.window} runs</span>
            <div className="tm-stats">
              <div><b>{r.runs}</b><span>runs</span></div><div><b>{r.clean}</b><span>clean</span></div><div><b>{r.sentBack}</b><span>sent back</span></div><div><b>${r.avgUsd.toFixed(2)}</b><span>a run</span></div>
            </div>
            {r.squares.length > 0 && <div className="tm-squares" role="img" aria-label={`Last ${r.squares.length} runs: ${r.squares.filter((s) => s === "clean").length} clean`}>{r.squares.map((s, i) => <span key={i} className={s} />)}</div>}
            <span className="jb-sub">Each square is a run, oldest first. Green: clean. Orange: sent back. Grey: retried, blocked or its card edited.</span>
          </section>
          <section className="jb-glass tm-box" aria-label="Lessons">
            <span className="jb-lab">Lessons</span>
            {!t.lessons.length && <span className="jb-sub">None yet. A lesson it suggests waits for your Keep in the Inbox.</span>}
            {t.lessons.map((l) => <div key={l.id} className="jb-row"><span className={`jb-chip ${l.state === "kept" ? "green" : "you"}`}>{l.state === "kept" ? "Kept" : "Waiting"}</span><span>{l.text}</span></div>)}
            {t.lessons.some((l) => l.state !== "kept") && <Link href="/inbox?show=learned" className="tm-link">Keep it in the Inbox</Link>}
          </section>
        </div>
        <aside className="tm-side">
          <section className="jb-glass tm-box" aria-label="Works in">
            <span className="jb-lab">Works in</span>
            {t.uses.map((u) => <Link key={`${u.jobId}-${u.n}`} href={`/jobs/${u.jobId}`} className="tm-use"><b>{u.job}</b><span>Step {u.n} · {u.step}</span></Link>)}
            {owner && <Link href="/jobs" className="tm-link">Add it to a step in another job (Edit map, Who does it)</Link>}
          </section>
          {owner && (
            <section className="jb-glass tm-box" aria-label="Not working out?">
              <span className="jb-lab">Not working out?</span>
              <span className="jb-sub">Turn it back into a plain step. Each job keeps the step as it is now; the record stays in Activity.</span>
              <UnTeammate id={t.id} name={t.name} />
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
