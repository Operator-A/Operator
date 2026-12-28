"use client";
// Department reports (docs/dept-reports.md, department reports slice 1; the approved mockup's phone board, decided 2026-12-22):
// the report page (start, writing, ready or stopped), the Write a report button the Feed and the page share, and the pill that
// follows you across pages while one writes. Code worked out every number and link (core/dept-report-rules.ts); the headline,
// lines, notes and suggestions are a model's words, and say so. Writing goes on in the background: leaving the page doesn't
// stop it. The writing screen and the pill ask /live/reports every few seconds while one writes; only they redraw.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useOptimistic, useRef, useState, useSyncExternalStore, useTransition, type CSSProperties, type ReactNode } from "react";
import { dropDeptGoal, markReportTodo, setDeptGoal, writeReport } from "@/dashboard/reportActions";
import { countWords, type TodoItem, type TodoState } from "@/core/report-todo-rules";
import { Select } from "@/dashboard/components/select";
import { GOAL_CAPS, type GoalPick, type GoalView } from "@/core/dept-goal-rules";
import { ARTIFACT_CAPS, artifactLink } from "@/core/claude-artifact-rules";
import { setPhoneTitle } from "@/dashboard/phone-title-store";
import { MERGE_ACT, REPORT_CAPS, changeWay, feedCardState, newRunsWords, reportLead, tileLabel, youAct, rangeWords, reportAt, reportHref, stageWords, type PageReport, type PastReport, type RangeChip, type ReportBody, type ReportRange, type ReportState, type FeedCardReport, type MergeEnd } from "@/core/dept-report-rules";

const POLL_MS = 2500;
const START_EVENT = "dr:start";
const SEEN_KEY = "dr-seen";

interface LiveReport { id: string; dept: string; state: ReportState; stage: number; runs: number; sugs: number }

/** Write a report: starts it over the picked range, tells the pill, and opens its page. */
export function WriteReport({ dept, range = "30", to, label = "Write a report", className = "dr-pill dark", arrow = false, redo = false, onError }: { dept: string; range?: ReportRange; to?: string; label?: string; className?: string; arrow?: boolean; redo?: boolean; onError?: (t: string) => void }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const go = () => start(async () => {
    setErr(null);
    const r = await writeReport(dept, range).catch((e) => ({ ok: false, text: e instanceof Error ? e.message : "Something went wrong." } as const));
    if (!r.ok) { (onError ?? setErr)(r.text); return; }
    if ("id" in r && r.id) window.dispatchEvent(new CustomEvent(START_EVENT, { detail: { id: r.id, dept } }));
    router.push(to ?? reportHref(dept), { scroll: false });
  });
  return (
    <>
      <button type="button" className={className} disabled={busy} onClick={go}>{redo && !busy && <Redo />}{busy ? "Starting…" : label}{arrow && !busy && <Arrow />}</button>
      {err && <p className="dr-err" role="alert">{err}</p>}
    </>
  );
}

/** The small redo mark on Write again (desktop report page, compact, decided 2026-12-23); hidden on phones and in the panel. */
function Redo() {
  return <svg className="dr-redo" aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6" /></svg>;
}

/** The range chips and the write button (slice 2): 7 days, 30 days, or since the last report, each with the runs it would read. */
function WriteBar({ dept, ranges, range, pick, to, label, dark = true }: { dept: string; ranges: readonly RangeChip[]; range: ReportRange; pick: (r: ReportRange) => void; to: string; label: string; dark?: boolean }) {
  return (
    <div className="dr-bar">
      <div className="dr-ranges" role="radiogroup" aria-label="Report on" style={{ "--n": ranges.length, "--i": Math.max(0, ranges.findIndex((r) => r.range === range)) } as CSSProperties}>
        <i className="dr-thumb" aria-hidden="true" />
        {ranges.map((r) => (
          <button key={r.range} type="button" role="radio" aria-checked={r.range === range} className={`dr-rg${r.range === range ? " on" : ""}`} onClick={() => pick(r.range)}>
            {r.label}<span>{r.runs} {r.runs === 1 ? "run" : "runs"}</span>
          </button>
        ))}
      </div>
      <WriteReport dept={dept} range={range} to={to} label={label} className={`dr-pill dr-write${dark ? " dark" : ""}`} redo={!dark} />
    </div>
  );
}

/** Asks where the recent reports stand, every few seconds while `on`, and stops once none is writing (a new `round` asks
 * again); null until the first answer. */
function useLive(on: boolean, round = 0): LiveReport[] | null {
  const [got, setGot] = useState<LiveReport[] | null>(null);
  useEffect(() => {
    if (!on) return;
    let busy = false, h: ReturnType<typeof setInterval> | undefined;
    const tick = async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const res = await fetch("/live/reports", { cache: "no-store" });
        if (!res.ok) return;
        const list = ((await res.json()) as { reports?: LiveReport[] }).reports ?? [];
        setGot(list);
        if (!list.some((r) => r.state === "writing") && h) { clearInterval(h); h = undefined; }
      } catch { /* offline for a moment: the next tick tries again */ } finally { busy = false; }
    };
    h = setInterval(tick, POLL_MS);
    void tick();
    return () => { if (h) clearInterval(h); };
  }, [on, round]);
  return got;
}

/** What a report page shows (core/dept-reports.ts reportView). */
export interface ReportViewData { report: PageReport | null; newest: boolean; past: readonly PastReport[]; ranges: readonly RangeChip[]; jobs: number; titles: readonly string[]; goals: readonly GoalView[]; numbers: readonly GoalPick[]; waiting: number; todos: { open: readonly TodoItem[]; closed: readonly TodoItem[] } | null; missing?: string }

/**
 * The report on its own page: what it would read and Write a report, the writing screen, the report, or why it stopped. Jobs'
 * Report button opens this page on every screen (decided 2026-12-24; the Jobs side panel is gone).
 */
export function ReportPage({ dept, view, canWrite, owner }: { dept: string; view: ReportViewData; canWrite: boolean; owner: boolean }) {
  const { report } = view;
  const [range, setRange] = useState<ReportRange>("30");
  const writing = report?.state === "writing";
  const chip = view.ranges.find((r) => r.range === range) ?? view.ranges[0];
  const sub = writing ? "Writing…" : report?.body ? `${rangeWords(report.body.from, report.body.to)} · written ${report.written}` : `Last ${REPORT_CAPS.start} days`;
  const to = reportAt(dept);
  useOnScreen(report?.id ?? null);
  useEffect(() => { setPhoneTitle({ title: `${dept} report`, sub }); return () => setPhoneTitle(null); }, [dept, sub]);
  const again = report?.state === "ready" && view.newest && canWrite ? <WriteBar dept={dept} ranges={view.ranges} range={range} pick={setRange} to={to} label="Write again" dark={false} /> : null;
  const past = view.past.length > 0 ? (
    <section className="dr-sec dr-past" aria-label="Earlier reports">
      <h3 className="dr-st">Earlier reports</h3>
      {view.past.map((p) => (
        <Link key={p.id} href={reportAt(dept, p.id)} scroll={false} className="dr-prow">
          <span className="dr-small">{p.range} · written {p.written}</span>
          <span className="dr-ph">{p.headline}</span>
        </Link>
      ))}
    </section>
  ) : null;
  const ready = report?.state === "ready" && report.body ? report.body : null;
  return (
    <div className="dp jb of dr dr-page">
      {/* desktop report page (decided 2026-12-23): the title and the range picker with Write again share one row, on the report's column */}
      <div className="jb-head dr-head">
        <div className="jb-title"><h1>{dept} report</h1><p>{sub}</p></div>
        {again}
      </div>
      {view.missing && <p className="jb-note">{view.missing}</p>}
      {!view.newest && <p className="dr-older">An earlier report. <Link href={to} scroll={false}>See the newest</Link></p>}
      {writing ? <><Writing dept={dept} report={report} titles={view.titles} />{past}</>
        : ready ? <Report body={ready} meta={`${report?.model} · ${report?.cents} · every number counted in code`} owner={owner} waiting={view.waiting} past={past} todos={view.todos} canMark={canWrite}
            goals={view.newest ? <Goals dept={dept} goals={view.goals} numbers={view.numbers} owner={owner} /> : null} />
        : <><Start dept={dept} jobs={view.jobs} runs={chip?.runs ?? 0} canWrite={canWrite} stopped={report?.state === "failed" ? report.error : null}
            bar={<WriteBar dept={dept} ranges={view.ranges} range={range} pick={setRange} to={to} label={report?.state === "failed" ? "Try again" : "Write a report"} />} />{past}</>}
    </div>
  );
}

function Start({ dept, jobs, runs, canWrite, stopped, bar }: { dept: string; jobs: number; runs: number; canWrite: boolean; stopped: string | null; bar: ReactNode }) {
  return (
    <section className="dr-card" aria-label={`${dept} report`}>
      <span className="dr-lab">{dept} report</span>
      <b className="dr-teaser">What {dept}’s jobs achieved, how the runs went, and what to change.</b>
      <span className="dr-small">It reads {runs} {runs === 1 ? "run" : "runs"} of {jobs} {jobs === 1 ? "job" : "jobs"}.</span>
      {stopped && <p className="dr-err" role="alert">The last report stopped: {stopped}</p>}
      {canWrite ? bar : <span className="dr-small">Approvers and owners can write a report.</span>}
      <span className="dr-small">Your thinking model · at most {Math.round(REPORT_CAPS.usd * 100)}¢ · changes nothing</span>
    </section>
  );
}

const DOC_LINES = ["92%", "80%", "88%", "60%", "75%"];

/** The writing screen: the jobs' runs fly into a page that writes itself, and the four stages tick as the worker reaches them. */
function Writing({ dept, report, titles }: { dept: string; report: PageReport; titles: readonly string[] }) {
  const router = useRouter();
  const live = useLive(true);
  const mine = live?.find((r) => r.id === report.id);
  const stage = Math.max(report.stage, mine?.stage ?? 0);
  const asked = useRef(false);
  useEffect(() => {
    if (mine && mine.state !== "writing" && !asked.current) {
      asked.current = true;
      router.refresh(); // refresh-ok: the report finished writing in the background, seen by the /live/reports poll
    }
  }, [mine, router]);
  const stages = stageWords(stage, report.runs);
  return (
    <div className="dr-writing">
      <div className="dr-anim" aria-hidden="true">
        {(titles.length ? titles : ["Runs", "Numbers", "Aims", "Results"]).slice(0, 4).map((t, i) => <span key={`${t}${i}`} className="dr-fly" style={{ top: 24 + i * 46, animationDelay: `${i * 0.7}s` }}>{t}</span>)}
        <div className="dr-doc">
          <span className="dr-doc-h" />
          <div className="dr-doc-t"><span /><span /></div>
          {DOC_LINES.map((w, i) => <span key={w + i} className="dr-wr" style={{ ["--w" as string]: w, width: w, animationDelay: `${i * 0.3}s` }} />)}
        </div>
      </div>
      <div className="dr-wtext">
        <b>Writing your {dept} report</b>
        <span>Usually under a minute. You can leave this page; it keeps going and tells you when it’s ready.</span>
      </div>
      <ol className="dr-stages" aria-live="polite">
        {stages.map((t, i) => (
          <li key={t} className={i < stage ? "done" : i === stage ? "now" : ""}>
            <span className="dr-sdot">{i < stage ? <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" aria-hidden="true"><path d="M5 12l5 5L20 7" /></svg> : i === stage ? <span className="dr-spin" /> : null}</span>
            {t}
          </li>
        ))}
      </ol>
      <Link href="/" className="dr-pill dr-keep">Keep browsing</Link>
    </div>
  );
}

const TONE_CLS: Readonly<Record<string, string>> = { good: "good", bad: "bad", plain: "" };
const GOAL_CLS: Readonly<Record<GoalView["state"], string>> = { done: "good", on_pace: "good", behind: "bad", no_date: "", not_measured: "off" };

/**
 * Your goals (slice 3): each goal's number now against its target, a bar and a note, every number and word worked out in code
 * (core/dept-goal-rules.ts). The owner adds one from the numbers this department's jobs save, or drops one.
 */
function Goals({ dept, goals, numbers, owner }: { dept: string; goals: readonly GoalView[]; numbers: readonly GoalPick[]; owner: boolean }) {
  const [adding, setAdding] = useState(false);
  const [busy, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState({ title: "", number: numbers[0]?.value ?? "", target: "", due: "" });
  if (!goals.length && !owner) return null;
  const save = () => start(async () => {
    setErr(null);
    const r = await setDeptGoal(dept, f).catch(() => ({ ok: false, text: "Something went wrong." }));
    if (!r.ok) { setErr(r.text); return; }
    setAdding(false); setF({ title: "", number: numbers[0]?.value ?? "", target: "", due: "" });
  });
  const drop = (id: string) => start(async () => { setErr(null); const r = await dropDeptGoal(dept, id).catch(() => ({ ok: false, text: "Something went wrong." })); if (!r.ok) setErr(r.text); });
  const picked = numbers.find((n) => n.value === f.number);
  return (
    <section className="dr-sec dr-goals" aria-label="Your goals">
      <h3 className="dr-st">Your goals</h3>
      {goals.map((g) => (
        <div key={g.id} className={`dr-goal ${GOAL_CLS[g.state]}`}>
          <div className="dr-gtop"><span>{g.title}</span><b>{g.now == null ? "not measured" : `${g.now} of ${g.target}`}</b></div>
          <div className="dr-gbar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={g.pct} aria-label={g.title}><i style={{ width: `${Math.max(g.pct, 2)}%` }} /></div>
          <span className="dr-gnote">{g.note}{owner && <> <button type="button" className="dr-glink" disabled={busy} onClick={() => drop(g.id)}>Drop</button></>}</span>
        </div>
      ))}
      {owner && !adding && goals.length < GOAL_CAPS.perDept && (
        numbers.length ? <button type="button" className="dr-pill dr-gadd" onClick={() => setAdding(true)}>Add a goal</button>
          : <span className="dr-small">Goals are measured from the numbers this department&rsquo;s jobs save. None of its jobs saves one yet.</span>
      )}
      {owner && adding && (
        <form className="dr-gform" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <label><span>Goal</span><input value={f.title} maxLength={GOAL_CAPS.title} placeholder="Grow runway to 12 months" onChange={(e) => setF({ ...f, title: e.target.value })} required /></label>
          <label><span>Measured by</span>
            <Select id={`dr-gnum-${dept}`} title="Measured by" value={f.number} onChange={(v) => setF({ ...f, number: v })} options={numbers.map((n) => ({ value: n.value, label: n.label, hint: n.job }))} />
          </label>
          {picked && <span className="dr-small">Now {picked.now}</span>}
          <div className="dr-grow">
            <label><span>Target</span><input inputMode="decimal" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} required /></label>
            <label><span>By (optional)</span><input type="date" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></label>
          </div>
          <div className="dr-gacts">
            <button type="submit" className="dr-pill dark" disabled={busy}>{busy ? "Saving…" : "Save goal"}</button>
            <button type="button" className="dr-pill" onClick={() => { setAdding(false); setErr(null); }}>Cancel</button>
          </div>
        </form>
      )}
      {err && <span className="dr-err" role="alert">{err}</span>}
    </section>
  );
}
const KIND_WORDS: Readonly<Record<string, string>> = { you: "For you", change: "Change a job", new: "New job" };

const CHECK = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7" /></svg>;
const MARK_WORDS: Readonly<Record<Exclude<TodoState, "open">, string>> = { done: "Done", skipped: "Skipped" };

/**
 * Suggestions as to-dos (report to-dos slice 1, the approved mockup, decided 2026-12-27): each open one has a round check
 * (done) and Skip; done and skipped ones fold below with who marked them and when, and Reopen. Only approvers and owners
 * mark; everyone else sees where each stands. A tap shows at once (useOptimistic); the server action revalidates the page.
 */
function Todos({ todos, owner, canMark, inbox }: { todos: NonNullable<ReportViewData["todos"]>; owner: boolean; canMark: boolean; inbox: { label: string; href: string } | null }) {
  const [busy, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [marks, mark] = useOptimistic<Readonly<Record<string, TodoState>>, [string, TodoState]>({}, (m, [id, to]) => ({ ...m, [id]: to }));
  const go = (id: string, to: TodoState) => start(async () => {
    mark([id, to]);
    setErr(null);
    const r = await markReportTodo(id, to).catch(() => ({ ok: false, text: "Something went wrong." }));
    if (!r.ok) setErr(r.text);
  });
  const all = [...todos.open, ...todos.closed].map((t) => {
    const to = marks[t.id];
    return to && to !== t.state ? { ...t, state: to, marked: to === "open" ? "" : `${MARK_WORDS[to]} · You · just now`, note: null, via: null } : t;
  });
  const open = all.filter((t) => t.state === "open"), closed = all.filter((t) => t.state !== "open");
  return (
    <section className="dr-sec dr-sugs" aria-label="Suggestions">
      <div className="dr-shead"><h3 className="dr-st sug">Suggestions</h3><span className="dr-small">{countWords(open.length, closed.length)}{canMark ? " · tick one when it’s done, here or from your AI" : ""}</span></div>
      {open.length > 0 && (
        <div className="dr-sgrid">
          {open.map((t) => (
            <article key={t.id} className="dr-sug dr-todo">
              {canMark && <button type="button" className="dr-ck" aria-label={`Mark done: ${t.title}`} disabled={busy} onClick={() => go(t.id, "done")}><span /></button>}
              <div className="dr-tbody">
                <div className="dr-stop"><span className={`dr-kind ${t.kind}`}>{t.merge ? "Merge two jobs" : KIND_WORDS[t.kind]}</span><span className="dr-small dr-where">{t.kind === "you" ? "To-do" : t.where}</span>{t.from && <span className="dr-from">{t.from}</span>}</div>
                <b>{t.title}</b>
                {t.why && <span className="dr-note">{t.why}</span>}
                {t.merge && <MergeEnds merge={t.merge} />}
                <div className="dr-tacts">
                  {t.kind === "you"
                    ? inbox ? <Link href={inbox.href} className="dr-pill dark dr-act">{inbox.label}</Link> : null
                    : owner ? <Link href={t.href} className="dr-pill dark dr-act">{t.merge ? MERGE_ACT : KIND_ACT[t.kind]}</Link> : <span className="dr-small">An owner can make this change.</span>}
                  {canMark && <button type="button" className="dr-tlink" disabled={busy} onClick={() => go(t.id, "skipped")}>Skip</button>}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      {closed.length > 0 && (
        <div className="dr-tdone">
          <span className="dr-tdh">Done and skipped</span>
          {closed.map((t) => (
            <div key={t.id} className="dr-trow">
              <span className={`dr-ck static${t.state === "done" ? " on" : ""}`} aria-hidden="true"><span>{t.state === "done" ? CHECK : null}</span></span>
              <div className="dr-tbody">
                <span className="dr-ttitle">{t.title}</span>
                <span className={`dr-tby${t.state === "done" ? " done" : ""}`}>{t.marked}</span>
                {t.note && t.via && <span className="dr-tnote"><b>{t.via}’s note</b> · {t.note}</span>}
              </div>
              {canMark && <button type="button" className="dr-tlink" disabled={busy} aria-label={`Reopen: ${t.title}`} onClick={() => go(t.id, "open")}>Reopen</button>}
            </div>
          ))}
        </div>
      )}
      {err && <span className="dr-err" role="alert">{err}</span>}
    </section>
  );
}
const KIND_ACT: Readonly<Record<string, string>> = { change: "Open in job chat", new: "Start in job chat" };

const WAY_ICON: Readonly<Record<"up" | "down" | "flat", string>> = { up: "M12 19V5M6 11l6-6 6 6", down: "M12 5v14M6 13l6 6 6-6", flat: "M5 12h14M13 6l6 6-6 6" };

/**
 * The report: Results, then Job runs, then Suggestions (the order decided 2026-12-22). On a wide report page (decided
 * 2026-12-23) Results spans the column, What it means and Job runs sit left of Your goals and Earlier reports, and
 * Suggestions close it, two by two; narrower, the same cards stack in that order (`.dr-cols` and its two `.dr-col`s fold away).
 */
export function Report({ body, meta, owner, goals, past, waiting = 0, todos = null, canMark = false }: { body: ReportBody; meta: string; owner: boolean; goals?: ReactNode; past?: ReactNode; waiting?: number; todos?: ReportViewData["todos"]; canMark?: boolean }) {
  const inbox = youAct(waiting);
  const h = reportLead(body.headline);
  return (
    <div className="dr-report">
      <section className="dr-sec dr-res" aria-label="Results">
        <div className="dr-rtop"><span className="dr-lab res">Results</span><span className="dr-meta">{meta}</span></div>
        <div className="dr-hl" title="Written by AI from these runs; numbers checked in code">
          <h2 className="dr-headline">{h.lead}</h2>
          {h.rest && <p className="dr-hrest">{h.rest}</p>}
        </div>
        {body.tiles.length > 0 && (
          <div className="dr-tiles">
            {body.tiles.map((t) => {
              const way = changeWay(t.change);
              return (
                <div key={t.label + t.job} className="dr-tile" title={t.job}>
                  <span className="dr-tl">{tileLabel(t.label)}</span>
                  <b>{t.value}</b>
                  <span className={`dr-chg ${TONE_CLS[t.tone]}`}>{way && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={WAY_ICON[way]} /></svg>}{t.change}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>
      <div className="dr-cols">
        <div className="dr-col dr-left">
          {body.means.length > 0 && (
            <section className="dr-sec dr-meanssec" aria-label="What it means">
              <h3 className="dr-st">What it means</h3>
              <ol className="dr-means">
                {body.means.map((m) => <li key={m.text}><span>{m.text}</span>{m.href && m.job && <Link href={m.href} className="dr-src">{m.job} ›</Link>}</li>)}
              </ol>
            </section>
          )}
          <section className="dr-sec dr-runs" aria-label="Job runs">
            <div className="dr-shead"><h3 className="dr-st">Job runs</h3><span className="dr-small">{body.runSum}</span><div className="dr-key"><span><i className="f" /> finished</span><span><i className="s" /> stopped</span></div></div>
            {body.jobs.map((j) => (
              <div key={j.id} className="dr-job">
                <div className="dr-jtop">
                  <Link href={`/jobs/${j.id}`} className="dr-jt">{j.title}</Link>
                  <div className="dr-dots" aria-label={`${j.done} finished, ${j.runs - j.done} stopped`}>{j.dots.map((d, i) => <i key={i} className={d} />)}</div>
                  <span className="dr-small dr-jn">{j.done} of {j.runs} finished</span>
                </div>
                {j.note && <span className="dr-note">{j.note}</span>}
                {j.arts?.map((a) => (
                  <div key={a.id} className="dr-art">
                    <span className="dr-aic" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M8 13h8M8 16h5" /></svg></span>
                    <span className="dr-atx"><b>{a.title}</b><span>{[a.note, a.when].filter(Boolean).join(" · ")}</span></span>
                    <a className="dr-ago" href={artifactLink(a)} target="_blank" rel="noopener noreferrer">Open in Claude<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8" /></svg></a>
                  </div>
                ))}
              </div>
            ))}
            {body.jobs.some((j) => j.arts?.length) && <p className="dr-small dr-afoot">Made in Claude: links a Claude task handed back, newest first, up to {ARTIFACT_CAPS.max} a job. Titles and lines are the session’s words; they open on claude.ai.</p>}
            {body.idle.length > 0 && (
              <div className="dr-job">
                <div className="dr-jtop"><b className="dr-jt">{body.idle.length} {body.idle.length === 1 ? "job" : "jobs"} didn’t run</b></div>
                <span className="dr-note">{body.idle.join(", ")}</span>
              </div>
            )}
          </section>
        </div>
        <div className="dr-col dr-right">
          {goals}
          {past}
        </div>
      </div>
      {todos && (todos.open.length > 0 || todos.closed.length > 0) ? <Todos todos={todos} owner={owner} canMark={canMark} inbox={inbox} />
        : body.sugs.length > 0 && (
        <section className="dr-sec dr-sugs" aria-label="Suggestions">
          <div className="dr-shead"><h3 className="dr-st sug">Suggestions</h3><span className="dr-small">Nothing changes until you save</span></div>
          <div className="dr-sgrid">
            {body.sugs.map((s) => (
              <article key={s.title} className="dr-sug">
                <div className="dr-stop"><span className={`dr-kind ${s.kind}`}>{s.merge ? "Merge two jobs" : KIND_WORDS[s.kind]}</span><span className="dr-small dr-where">{s.kind === "you" ? "To-do" : s.where}</span></div>
                <b>{s.title}</b>
                {s.why && <span className="dr-note">{s.why}</span>}
                {/* merge jobs (decided 2026-12-27): the job folded in, then the one that stays, each with its steps' squares */}
                {s.merge && <MergeEnds merge={s.merge} />}
                {s.kind === "you"
                  ? inbox ? <Link href={inbox.href} className="dr-pill dark dr-act">{inbox.label}</Link> : null
                  : owner ? <Link href={s.href} className="dr-pill dark dr-act">{s.act}</Link> : <span className="dr-small">An owner can make this change.</span>}
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function MergeEnds({ merge: { from, into } }: { merge: { from: MergeEnd; into: MergeEnd } }) {
  const steps = (n: number) => `${n} ${n === 1 ? "step" : "steps"}`;
  return (
    <div className="dr-merge">
      <MergeRow end={from} sub={`${steps(from.squares.length)} · its useful steps move over, then it can be archived`} />
      <span className="dr-small dr-into" aria-hidden="true">↓ into</span>
      <MergeRow end={into} sub={`${steps(into.squares.length)} · the job that stays`} />
    </div>
  );
}

function MergeRow({ end, sub }: { end: MergeEnd; sub: string }) {
  return (
    <Link href={`/jobs/${end.id}`} className="dr-mrow">
      <span className="dr-msqs" role="img" aria-label={`${end.squares.length} steps`}>{end.squares.map((w, i) => <i key={i} className={`lb-sq w-${w}`} />)}</span>
      <span className="dr-mt"><b>{end.title}</b><span>{sub}</span></span>
    </Link>
  );
}

const safeDecode = (p: string) => { try { return decodeURIComponent(p); } catch { return p; } };
// the reports opened or closed on this browser, so the pill doesn't come back for them
const seenSubs = new Set<() => void>();
let seenCache: string | null = null;
const readSeen = () => { try { return (seenCache ??= localStorage.getItem(SEEN_KEY) ?? "[]"); } catch { return "[]"; } };
function markSeen(id: string) {
  try {
    const list = [...(JSON.parse(readSeen()) as string[]).filter((x) => x !== id), id].slice(-20);
    seenCache = JSON.stringify(list);
    localStorage.setItem(SEEN_KEY, seenCache);
  } catch { /* private mode: the pill shows again */ }
  seenSubs.forEach((f) => f());
}
// the reports showing on this screen now (a report page), so the pill doesn't repeat them
const screenSubs = new Set<() => void>();
let onScreen: readonly string[] = [];
const tellScreen = () => screenSubs.forEach((f) => f());
function useOnScreen(id: string | null) {
  useEffect(() => {
    if (!id) return;
    onScreen = [...onScreen, id]; tellScreen();
    return () => { const i = onScreen.indexOf(id); onScreen = [...onScreen.slice(0, i), ...onScreen.slice(i + 1)]; tellScreen(); };
  }, [id]);
}
const useScreen = (): readonly string[] => useSyncExternalStore((f) => { screenSubs.add(f); return () => { screenSubs.delete(f); }; }, () => onScreen, () => onScreen);
const useSeen = (): ReadonlySet<string> => {
  const raw = useSyncExternalStore((f) => { seenSubs.add(f); return () => { seenSubs.delete(f); }; }, readSeen, () => "[]");
  return useMemo(() => { try { return new Set(JSON.parse(raw) as string[]); } catch { return new Set<string>(); } }, [raw]);
};

/**
 * The pill that follows you across pages (the mockup's dock): "Writing X report" while one writes, then "X report is ready ·
 * Open" until you open or close it. It asks /live/reports while one writes; it hides on that report's own page.
 */
export function ReportDock({ initial }: { initial: readonly LiveReport[] }) {
  const path = usePathname() ?? "/";
  const [round, setRound] = useState(0);
  const seen = useSeen();
  const screen = useScreen();
  useEffect(() => {
    const on = () => setRound((n) => n + 1);
    window.addEventListener(START_EVENT, on);
    return () => window.removeEventListener(START_EVENT, on);
  }, []);
  const live = useLive(initial.some((r) => r.state === "writing") || round > 0, round);
  const list = live ?? initial;
  const r = list.find((x) => !seen.has(x.id) && (x.state === "writing" || x.state === "ready"));
  const here = !!r && (screen.includes(r.id) || path === reportHref(r.dept) || safeDecode(path) === `/reports/${r.dept}`);
  // a ready report opened on its own page has been seen
  useEffect(() => { if (r && here && r.state === "ready") markSeen(r.id); }, [r, here]);
  if (!r || here) return null;
  const ready = r.state === "ready";
  const close = () => markSeen(r.id);
  const stage = stageWords(r.stage, r.runs)[Math.min(Math.max(r.stage, 0), 3)];
  return (
    <div className="dr-dock" role="status">
      {ready ? <span className="dr-ready" aria-hidden="true" /> : <span className="dr-spin" aria-hidden="true" />}
      <span className="dr-dtext"><b>{ready ? `${r.dept} report is ready` : `Writing ${r.dept} report`}</b><span>{ready ? `Results, job runs and ${r.sugs} ${r.sugs === 1 ? "suggestion" : "suggestions"}` : `${stage}…`}</span></span>
      <Link href={reportHref(r.dept)} className="dr-pill dark" onClick={ready ? close : undefined}>{ready ? "Open" : "View"}</Link>
      {ready && <button type="button" className="dr-x" aria-label="Close" onClick={close}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>}
    </div>
  );
}

const Arrow = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>;

/** The card's drawing: two report pages, a line and some columns (decoration, not a chart: it shows no numbers). */
const ReportArt = () => (
  <svg className="dr-fc-art" viewBox="0 0 132 104" fill="none" aria-hidden="true">
    <path d="M22 10l-8-6M30 6l-2-9" stroke="#F26B4E" strokeWidth="3.5" strokeLinecap="round" />
    <g transform="rotate(8 86 38)">
      <rect x="48" y="10" width="76" height="56" rx="9" className="dr-fc-back" />
      <rect x="92" y="38" width="7" height="18" rx="2" className="dr-fc-cols" /><rect x="102" y="30" width="7" height="26" rx="2" className="dr-fc-cols" /><rect x="112" y="22" width="7" height="34" rx="2" className="dr-fc-cols" />
    </g>
    <g transform="rotate(-7 50 64)">
      <rect x="10" y="34" width="80" height="58" rx="9" className="dr-fc-front" />
      <path d="M22 64L42 54L54 60L76 46" stroke="#F26B4E" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="22" cy="64" r="4.5" fill="#F7934C" /><circle cx="54" cy="60" r="3.5" fill="#F26B4E" /><circle cx="76" cy="46" r="5" fill="#E5484D" />
      <rect x="20" y="74" width="46" height="4" rx="2" className="dr-fc-ln" /><rect x="20" y="82" width="32" height="4" rx="2" className="dr-fc-ln" />
    </g>
  </svg>
);

/**
 * The Feed's department card (report card redesign, the approved mockup, decided 2026-12-23): the department's newest report
 * headline as a bold lead and a lighter follow-on, and two clear buttons. A fresh report (no run finished since) shows only
 * Open the report; an older one says how many runs finished since and offers Write a report beside Open the last report.
 * The headline is a model's words; the counts, times and links are code's.
 */
export function DeptReportCard({ dept, last, canWrite }: { dept: string; last: FeedCardReport | null; canWrite: boolean }) {
  const kind = feedCardState(last);
  const href = reportHref(dept);
  const h = (kind === "fresh" || kind === "older") && last?.headline ? reportLead(last.headline) : null;
  const lead = h ? h.lead : kind === "writing" ? `Writing the ${dept} report.` : "No report yet.";
  const rest = h ? h.rest : kind === "writing" ? "It goes on if you leave this page." : `What ${dept}’s jobs achieved in the last ${REPORT_CAPS.start} days, how the runs went, and what to change.`;
  const write = canWrite && (kind === "none" || kind === "older");
  return (
    <section className={`dr-feedcard ${kind}`} aria-label={`${dept} report`}>
      <span className="dr-fc-eye">{dept} report{kind === "fresh" && last?.ago && <span className="dr-fc-when">Written {last.ago}</span>}</span>
      <ReportArt />
      <div className="dr-fc-words">
        <h3 className="dr-fc-lead">{lead}</h3>
        {rest && <p className="dr-fc-rest">{rest}</p>}
      </div>
      {kind === "older" && last && <span className="dr-fc-chip"><i aria-hidden="true" />{newRunsWords(last.newRuns, last.ago)}</span>}
      {(write || kind !== "none") && (
        <div className="dr-fc-btns">
          {kind === "writing" && <Link href={href} className="dr-fc-btn wr"><span className="dr-spin" aria-hidden="true" />Writing the report · View</Link>}
          {write && <WriteReport dept={dept} className="dr-fc-btn go" arrow />}
          {kind === "fresh" && <Link href={href} className="dr-fc-btn go">Open the report<Arrow /></Link>}
          {kind === "older" && <Link href={href} className={`dr-fc-btn ${write ? "out" : "go"}`}>Open the last report</Link>}
        </div>
      )}
      {kind === "fresh" ? <span className="dr-small dr-fc-foot">Up to date. Write a report comes back once new runs finish.</span>
        : write ? <span className="dr-small dr-fc-foot"><Sparkle />Your thinking model · at most {Math.round(REPORT_CAPS.usd * 100)}¢ · changes nothing</span> : null}
    </section>
  );
}
const Sparkle = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.6L18.5 9l-4.7 1.6L12 15l-1.8-4.4L5.5 9l4.7-1.4z" /></svg>;
