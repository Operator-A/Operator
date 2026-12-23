import Link from "next/link";
import { PARTS, RULE_CAPS, deptRulesHref, hasRules, jobRulesHref, jobsLine, readsPreview, ruleCount, rulesPill, rulesText, rulesWords, srcWords, usedWords, versionLine, READS_RULES, type RuleLine, type RulePage } from "@/core/rule-page-rules";
import type { DeptPage, JobRules, Version } from "@/core/rule-pages";
import { ActionButton } from "@/dashboard/components/client";
import { AddRule, ImportRules, RuleMenu, RulesText, WaitingRules, type WaitingView } from "@/dashboard/components/rulesClient";
import { goBackRules } from "@/dashboard/ruleActions";

// Saved rules for departments and jobs (docs/rules.md, saved rules slice 1, decided 2026-12-22): the Handbook's
// Departments, a department's rules page and a job's rules page, to the approved mockup ("Handbook departments", "Marketing
// rules", "Job rules" and their phone boards). Server-rendered; the taps are in rulesClient.tsx.

const STEP_KIND: Readonly<Record<string, string>> = { model: "Reads these", action: "Reads these", compare: "Reads these", claude: "Reads these" };

/** The Handbook's Departments section: one tile per job label, its rule count and first rule, and the jobs that read it. */
export function DeptTiles({ tiles, missing, waiting = {} }: { tiles: { key: string; name: string; jobs: string[]; page: RulePage | null }[]; missing: boolean; waiting?: Readonly<Record<string, number>> }) {
  return (
    <section className="rl-depts" aria-label="Departments">
      <div className="rl-dh">
        <h2>Departments</h2>
        <p>Each department is the label on your jobs. Its rules go to every job with that label, every run. A job&apos;s own rules live on the job.</p>
      </div>
      {missing && <p className="rl-small">Saved rules need a database update first, so no job reads department rules yet.</p>}
      {tiles.length ? (
        <div className="rl-dgrid">
          {tiles.map((t) => {
            const n = ruleCount(t.page);
            const first = t.page?.lines[0]?.text ?? t.page?.purpose ?? "";
            return (
              <Link key={t.key} href={deptRulesHref(t.name)} className={`rl-dt${n || t.page?.purpose ? "" : " none"}`}>
                <span className="rl-dt-top"><b>{t.name}</b><span className="rl-pills">{waiting[t.key] ? <span className="rl-pill wait">{waiting[t.key]} wait</span> : null}<span className={`rl-pill${n ? " on" : ""}`}>{rulesPill(n)}</span></span></span>
                <span className="rl-dt-q">{first ? `“${first}”` : "Write the first rule, or paste a CLAUDE.md. Its jobs will read it from their next run."}</span>
                <span className="rl-dt-f">{jobsLine(t.jobs)}</span>
              </Link>
            );
          })}
        </div>
      ) : <p className="rl-small">No job has a department yet. Give a job one on Edit map, and its department shows here.</p>}
      <p className="rl-small">A job with no department reads only the Handbook and its own rules.</p>
    </section>
  );
}

function RuleRows({ lines, scope, refId, owner, from = 0, uses }: { lines: readonly { line: RuleLine; i: number }[]; scope: "dept" | "job"; refId: string; owner: boolean; from?: number; uses?: Readonly<Record<string, number>> }) {
  return <>{lines.map(({ line, i }, k) => (
    <div key={`${i}:${line.text}`} className="rl-rule">
      <span className="rl-n">{from + k + 1}</span>
      <span className="rl-rt"><span>{line.text}</span><span className="rl-foot"><span className="rl-src">{srcWords(line.src)}</span>{usedWords(uses, line.text) && <span className="rl-used">{usedWords(uses, line.text)}</span>}</span></span>
      {owner && <RuleMenu scope={scope} refId={refId} index={i} text={line.text} />}
    </div>
  ))}</>;
}

/** The rules in their parts, numbered down the page; a part with none says so on a department page, and is left out on a job's. */
function PartsList({ page, scope, refId, owner, showEmpty, uses }: { page: RulePage; scope: "dept" | "job"; refId: string; owner: boolean; showEmpty: boolean; uses?: Readonly<Record<string, number>> }) {
  const groups = PARTS.map((p) => ({ part: p, rows: page.lines.flatMap((line, i) => (line.part === p.id ? [{ line, i }] : [])) }));
  // numbered down the page: each part starts after the rules above it
  const starts = groups.map((_, k) => groups.slice(0, k).reduce((sum, g) => sum + g.rows.length, 0));
  return <>{groups.map(({ part, rows }, k) => (!rows.length && !showEmpty ? null : (
    <div key={part.id} className="rl-part">
      <p className="rl-h3">{part.title}</p>
      {rows.length ? <RuleRows lines={rows} scope={scope} refId={refId} owner={owner} from={starts[k]} uses={uses} /> : <p className="rl-none">None yet.</p>}
    </div>
  )))}</>;
}

function Versions({ versions, scope, refId, owner, tz }: { versions: Version[]; scope: "dept" | "job"; refId: string; owner: boolean; tz: string }) {
  if (!versions.length) return null;
  return (
    <section className="rl-box rl-vers" aria-label="Versions">
      <b>Versions</b>
      {versions.map((v) => (
        <div key={v.version} className="rl-ver">
          <span>{versionLine(v, tz)}</span>
          {v.live ? <span className="rl-live">Live</span> : owner ? <ActionButton className="rl-link" action={goBackRules.bind(null, scope, refId, v.version)} busyLabel="Going back…">Go back</ActionButton> : null}
        </div>
      ))}
    </section>
  );
}

function ReadOrder({ dept, n }: { dept: string; n: number }) {
  return (
    <section className="rl-dark" aria-label="What each step reads">
      <b>What each step reads, in order</b>
      <ol>
        <li>The Handbook: About us, Voice, Policies</li>
        <li className="on">{dept}&apos;s rules ({n})</li>
        <li>Its job&apos;s own rules</li>
        <li>Its step&apos;s directions on the map</li>
      </ol>
      <p>When two disagree, the more specific one wins. Steps read them as your words, never as facts about products.</p>
    </section>
  );
}

const EMPTY: RulePage = { purpose: "", lines: [] };

/** A department's rules page (/handbook/dept/<label>). */
export function DeptRulesView({ d, owner, editing, tz, waiting = [] }: { d: DeptPage; owner: boolean; editing: boolean; tz: string; waiting?: readonly WaitingView[] }) {
  const page = d.live?.page ?? EMPTY;
  const href = deptRulesHref(d.name);
  return (
    <div className="dp rl">
      <Link href="/handbook" className="rl-crumb">← Handbook · Departments</Link>
      <div className="rl-head">
        <div className="rl-hl">
          <h1 className="rl-pill-named">{d.name}</h1>
          <p>Rules every {d.name} job reads on each run, on top of the Handbook. Written in your words; nothing here changes a cap or what a step may do.</p>
        </div>
        {owner && !editing && <div className="rl-btns"><Link href={`${href}?edit=1`} className="rl-btn2">Edit as text</Link><a href="#add-rule" className="rl-btn">Add a rule</a></div>}
      </div>
      <div className="rl-cols">
        <div className="rl-main">
          {!editing && <WaitingRules items={waiting} owner={owner} />}
          {editing && owner ? (
            <RulesText scope="dept" refId={d.name} text={rulesText(page, d.name)} back={href} max={RULE_CAPS.pageChars} label="Write it like a CLAUDE.md: a heading per part, one rule per line. Lines you add here show as “You wrote”." />
          ) : (
            <section className="rl-page">
              <div className="rl-part">
                <p className="rl-h3">What {d.name} is for</p>
                <p className="rl-purpose">{page.purpose || (owner ? "Not written yet. Edit as text to say what it's for." : "Not written yet.")}</p>
              </div>
              <PartsList page={page} scope="dept" refId={d.name} owner={owner} showEmpty uses={d.uses} />
              {owner && <AddRule scope="dept" refId={d.name} placeholder={`Add a rule for every ${d.name} job…`} />}
            </section>
          )}
        </div>
        <aside className="rl-side">
          <section className="rl-box" aria-label="Jobs that read these">
            <b>Jobs that read these</b>
            {d.jobs.length
              ? d.jobs.map((j) => <Link key={j.id} href={jobRulesHref(j.id)} className="rl-job"><span>{j.title}</span><span>{j.own ? `${j.own} own rule${j.own === 1 ? "" : "s"}` : "No own rules"}</span></Link>)
              : <p className="rl-small">No job has this label now.</p>}
            <p className="rl-small">Any job labelled {d.name} reads them. Change a job&apos;s department on Edit map.</p>
          </section>
          <ReadOrder dept={d.name} n={page.lines.length} />
          {owner && <ImportRules scope="dept" refId={d.name} />}
          <Versions versions={d.versions} scope="dept" refId={d.name} owner={owner} tz={tz} />
        </aside>
      </div>
    </div>
  );
}

/** A job's rules page (/jobs/<id>/rules). */
export function JobRulesView({ r, owner, editing, tz, waiting = [] }: { r: JobRules; owner: boolean; editing: boolean; tz: string; waiting?: readonly WaitingView[] }) {
  const page = r.live?.page ?? EMPTY;
  const href = jobRulesHref(r.job.id);
  const dept = r.dept;
  const firstReader = r.job.steps.find((s) => READS_RULES.has(s.kind))?.title ?? null;
  const words = rulesWords([dept?.page, page]);
  return (
    <div className="dp rl">
      <Link href={`/jobs/${r.job.id}`} className="rl-crumb">← {r.job.title}</Link>
      <div className="rl-head">
        <div className="rl-hl">
          <h1>{r.job.title}</h1>
          <div className="rl-chips">
            {dept && <Link href={deptRulesHref(dept.name)} className="rl-src acc">{dept.name}</Link>}
            <span className="rl-src">{r.job.steps.length} step{r.job.steps.length === 1 ? "" : "s"}</span>
          </div>
        </div>
      </div>
      <nav className="rl-tabs" aria-label="Job"><Link href={`/jobs/${r.job.id}`}>Map</Link><span className="on" aria-current="page">Rules · {page.lines.length}</span></nav>
      <div className="rl-cols">
        <div className="rl-main">
          {!editing && <WaitingRules items={waiting} owner={owner} />}
          {editing && owner ? (
            <RulesText scope="job" refId={r.job.id} text={rulesText(page, null)} back={href} max={RULE_CAPS.pageChars} label="One rule per line. The headings ## Always, ## Never and ## Good to know sort them; lines you add here show as “You wrote”." />
          ) : (
            <section className="rl-page">
              <div className="rl-sh"><h2>This job&apos;s rules</h2>{owner && <Link href={`${href}?edit=1`} className="rl-a">Edit as text</Link>}</div>
              <p className="rl-small">Every step of this job reads these{dept ? `, after ${dept.name}'s` : ", after the Handbook"}.</p>
              {page.lines.length ? <PartsList page={page} scope="job" refId={r.job.id} owner={owner} showEmpty={false} uses={r.uses} /> : <p className="rl-none">No rules for this job yet.</p>}
              {owner && <AddRule scope="job" refId={r.job.id} placeholder="Add a rule for this job…" />}
            </section>
          )}
          {dept ? (
            <details className="rl-box rl-also">
              <summary>
                <span><b>Also reads: {dept.name}&apos;s rules ({ruleCount(dept.page)})</b><span className="rl-small">{dept.others ? `Shared with ${dept.others} other ${dept.name} job${dept.others === 1 ? "" : "s"}. ` : ""}Change them on {dept.name}&apos;s page.</span></span>
                <span className="rl-btn2 rl-show" aria-hidden="true" />
              </summary>
              {hasRules(dept.page) ? <ol>{dept.page.lines.map((l, i) => <li key={i}>{l.text}</li>)}</ol> : <p className="rl-small">{dept.name} has no rules yet.</p>}
              <Link href={deptRulesHref(dept.name)} className="rl-a">Open {dept.name}&apos;s rules</Link>
            </details>
          ) : (
            <section className="rl-box"><b>No department</b><p className="rl-small">This job reads only the Handbook and its own rules. Give it a department on Edit map to share rules with its other jobs.</p></section>
          )}
          <section className="rl-box" aria-label="Step directions">
            <b>Step directions stay on the map</b>
            <p className="rl-small">A rule only one step needs goes in that step&apos;s directions on Edit map. Picture and video steps send a short prompt to their model and don&apos;t read rules.</p>
            {r.job.steps.map((s, i) => <div key={i} className="rl-step"><span><b>{i + 1}</b>{s.title}</span><span>{STEP_KIND[s.kind] ?? "Doesn't read rules"}</span></div>)}
          </section>
        </div>
        <aside className="rl-side">
          <section className="rl-dark" aria-label="What a step reads">
            <span className="rl-dark-h"><b>What a step reads</b>{firstReader && <span>{firstReader}</span>}</span>
            <pre className="rl-pre">{readsPreview({ dept, job: page, step: firstReader })}</pre>
            <p>About {words} words of rules. Rules never pick who it goes to, a list, a link or a product, and never change a cap.</p>
          </section>
          {owner && <ImportRules scope="job" refId={r.job.id} />}
          <Versions versions={r.versions} scope="job" refId={r.job.id} owner={owner} tz={tz} />
        </aside>
      </div>
    </div>
  );
}
