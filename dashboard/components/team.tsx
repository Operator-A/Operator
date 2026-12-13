// Born teammates (docs/job-maps.md, jobs slice 3b, decided 2026-12-13): the Team page and a teammate's page, per the
// approved mockup. Server components: every number is worked out in code (core/teammate-rules.ts); the owner's taps are in
// teamClient.tsx.
import Link from "next/link";
import { TEAMMATE } from "@/core/teammate-rules";
import type { TeamView, TeammatePage } from "@/core/teammates";
import { EditTeammate, TeammateOffer, UnTeammate } from "./teamClient";

export function TeamHome({ v, owner, missing }: { v: TeamView | null; owner: boolean; missing?: string }) {
  return (
    <div className="dp jb tm">
      <div className="jb-head">
        <div className="jb-title"><h1>Team</h1><p>Teammates are steps that proved themselves. Each keeps its record, lessons and Ask me / Allow, and you can put it on a step in any job.</p></div>
      </div>
      {missing && <p className="jb-note">{missing}</p>}
      {v?.offers.map((o) => (
        <section key={o.doer} className="jb-glass jb-hand tm-box" aria-label="Ready to become a teammate">
          <span className="jb-lab tm-blue">Ready to become a teammate</span>
          <b className="tm-big">“{o.step}” came back clean {o.streak} runs in a row</b>
          <span className="jb-sub">In {o.job} · {o.model}{o.reads.length ? ` · reads ${o.reads.join(", ")}` : ""}{o.action ? ` · ${o.action}` : ""}</span>
          {owner ? <TeammateOffer doer={o.doer} suggest={o.suggest} /> : <span className="jb-sub">The owner names it.</span>}
          <span className="jb-sub">It keeps its record, lessons and level. Nothing else changes: the job runs the same.</span>
        </section>
      ))}
      <section aria-label="Teammates" className="tm-list">
        <span className="jb-lab">Teammates · {v?.teammates.length ?? 0}</span>
        {v && !v.teammates.length && <p className="jb-sub">None yet. A step becomes one after {TEAMMATE.streak} clean runs in a row, when you say so.</p>}
        <div className="tm-grid">
          {v?.teammates.map((t) => (
            <Link key={t.id} href={`/team/${t.id}`} className="jb-glass tm-card">
              <div className="jb-row"><span className="tm-badge" aria-hidden="true">{t.initials}</span><div className="tm-who"><b>{t.name}</b><span>{t.what}</span></div></div>
              <div className="jb-row wrap"><span className="jb-chip grey">{t.model}</span>{t.action ? <span className="jb-chip blue">{t.action}</span> : <span className="jb-chip green">Writes words</span>}</div>
              <span className="jb-sub">In {t.jobs} {t.jobs === 1 ? "job" : "jobs"} · {t.record.runs} runs · {t.words}</span>
            </Link>
          ))}
        </div>
      </section>
      {v && v.proving.length > 0 && (
        <section aria-label="Steps proving themselves" className="jb-glass tm-box">
          <span className="jb-lab">Steps proving themselves</span>
          <div className="tm-prove">
            {v.proving.slice(0, 12).map((p) => (
              <div key={p.doer} className="tm-prow">
                <span className="tm-pname"><b>{p.step}</b> <span className="jb-sub">· {p.job}</span></span>
                <span className="tm-bar" role="img" aria-label={`${p.streak} of ${TEAMMATE.streak}`}><i style={{ width: `${Math.min(100, (p.streak / TEAMMATE.streak) * 100)}%` }} /></span>
                <span className="jb-sub">{p.streak} of {TEAMMATE.streak}</span>
              </div>
            ))}
          </div>
          <span className="jb-sub">A clean run is done the first time: no retry, no send-back, and its card applied as written. Anything else starts the count again. Code steps and your own steps don’t become teammates.</span>
        </section>
      )}
    </div>
  );
}

export function TeammateView({ t, owner, models }: { t: TeammatePage; owner: boolean; models: { id: string; label: string }[] }) {
  const r = t.record;
  return (
    <div className="dp jb tm">
      <nav aria-label="Breadcrumb" className="jb-crumb"><Link href="/team">Team</Link> / {t.name}</nav>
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
