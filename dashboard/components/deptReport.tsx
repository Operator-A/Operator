"use client";
// Department reports (docs/dept-reports.md, department reports slice 1; the approved mockup's phone board, decided 2026-12-22):
// the report page (start, writing, ready or stopped), the Write a report button the Feed and the page share, and the pill that
// follows you across pages while one writes. Code worked out every number and link (core/dept-report-rules.ts); the headline,
// lines, notes and suggestions are a model's words, and say so. Writing goes on in the background: leaving the page doesn't
// stop it. The writing screen and the pill ask /live/reports every few seconds while one writes; only they redraw.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { writeReport } from "@/dashboard/reportActions";
import { setPhoneTitle } from "@/dashboard/phone-title-store";
import { REPORT_CAPS, rangeWords, reportHref, stageWords, type ReportBody, type ReportState } from "@/core/dept-report-rules";

const POLL_MS = 2500;
const START_EVENT = "dr:start";
const SEEN_KEY = "dr-seen";

export interface PageReport { id: string; state: ReportState; stage: number; runs: number; body: ReportBody | null; error: string | null; written: string; model: string; cents: string }
interface LiveReport { id: string; dept: string; state: ReportState; stage: number; runs: number; sugs: number }

/** Write a report: starts it, tells the pill, and opens the report's page on its writing screen. */
export function WriteReport({ dept, label = "Write a report", className = "dr-pill dark", onError }: { dept: string; label?: string; className?: string; onError?: (t: string) => void }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const go = () => start(async () => {
    setErr(null);
    const r = await writeReport(dept).catch((e) => ({ ok: false, text: e instanceof Error ? e.message : "Something went wrong." } as const));
    if (!r.ok) { (onError ?? setErr)(r.text); return; }
    if ("id" in r && r.id) window.dispatchEvent(new CustomEvent(START_EVENT, { detail: { id: r.id, dept } }));
    router.push(reportHref(dept));
  });
  return (
    <>
      <button type="button" className={className} disabled={busy} onClick={go}>{busy ? "Starting…" : label}</button>
      {err && <p className="dr-err" role="alert">{err}</p>}
    </>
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

/** The report page: what it would read and Write a report, the writing screen, the report, or why it stopped. */
export function ReportPage({ dept, report, canWrite, owner, jobs, titles = [], runs, days, missing }: { dept: string; report: PageReport | null; canWrite: boolean; owner: boolean; jobs: number;
  /** up to four of the department's job names, for the writing screen's animation */ titles?: readonly string[]; runs: number; days: number; missing?: string }) {
  const writing = report?.state === "writing";
  const sub = writing ? "Writing…" : report?.body ? rangeWords(report.body.from, report.body.to) : `Last ${days} days`;
  useEffect(() => { setPhoneTitle({ title: `${dept} report`, sub }); return () => setPhoneTitle(null); }, [dept, sub]);
  return (
    <div className="dp jb of dr">
      <div className="jb-head dr-head">
        <div className="jb-title"><h1>{dept} report</h1><p>{sub}</p></div>
        {report?.state === "ready" && canWrite && <WriteReport dept={dept} label="Write again" className="dr-pill" />}
      </div>
      {missing && <p className="jb-note">{missing}</p>}
      {writing ? <Writing dept={dept} report={report} titles={titles} />
        : report?.state === "ready" && report.body ? <Report body={report.body} meta={`Written ${report.written} · ${report.model} · ${report.cents} · every number counted in code`} owner={owner} />
        : <Start dept={dept} jobs={jobs} runs={runs} days={days} canWrite={canWrite} stopped={report?.state === "failed" ? report.error : null} />}
    </div>
  );
}

function Start({ dept, jobs, runs, days, canWrite, stopped }: { dept: string; jobs: number; runs: number; days: number; canWrite: boolean; stopped: string | null }) {
  return (
    <section className="dr-card" aria-label={`${dept} report`}>
      <span className="dr-lab">{dept} report</span>
      <b className="dr-teaser">What {dept}’s jobs achieved in the last {days} days, how the runs went, and what to change.</b>
      <span className="dr-small">It reads {runs} {runs === 1 ? "run" : "runs"} of {jobs} {jobs === 1 ? "job" : "jobs"}.</span>
      {stopped && <p className="dr-err" role="alert">The last report stopped: {stopped}</p>}
      {canWrite ? <WriteReport dept={dept} label={stopped ? "Try again" : "Write a report"} /> : <span className="dr-small">Approvers and owners can write a report.</span>}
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
const KIND_WORDS: Readonly<Record<string, string>> = { you: "For you", change: "Change a job", new: "New job" };

/** The report: Results, then Job runs, then Suggestions (the order decided 2026-12-22). */
export function Report({ body, meta, owner }: { body: ReportBody; meta: string; owner: boolean }) {
  return (
    <div className="dr-report">
      <span className="dr-meta">{meta}</span>
      <section className="dr-sec" aria-label="Results">
        <span className="dr-lab res">Results</span>
        <h2 className="dr-headline" title="Written by AI from these runs; numbers checked in code">{body.headline}</h2>
        {body.tiles.length > 0 && (
          <div className="dr-tiles">
            {body.tiles.map((t) => <div key={t.label + t.job} className="dr-tile" title={t.job}><b>{t.value}</b><span>{t.label}</span><span className={`dr-chg ${TONE_CLS[t.tone]}`}>{t.change}</span></div>)}
          </div>
        )}
        {body.means.length > 0 && <>
          <h3 className="dr-h4">What it means</h3>
          <ul className="dr-means">
            {body.means.map((m) => <li key={m.text}>{m.text}{m.href && m.job && <> <Link href={m.href} className="dr-src">{m.job} ›</Link></>}</li>)}
          </ul>
        </>}
      </section>
      <section className="dr-sec" aria-label="Job runs">
        <span className="dr-lab">Job runs · {body.runSum}</span>
        {body.jobs.map((j) => (
          <div key={j.id} className="dr-job">
            <div className="dr-jtop"><Link href={`/jobs/${j.id}`} className="dr-jt">{j.title}</Link><span className="dr-small">{j.runs} {j.runs === 1 ? "run" : "runs"} · {j.done} finished</span></div>
            <div className="dr-dots" aria-label={`${j.done} finished, ${j.runs - j.done} stopped`}>{j.dots.map((d, i) => <i key={i} className={d} />)}</div>
            {j.note && <span className="dr-note">{j.note}</span>}
          </div>
        ))}
        {body.idle.length > 0 && (
          <div className="dr-job">
            <div className="dr-jtop"><b className="dr-jt">{body.idle.length} {body.idle.length === 1 ? "job" : "jobs"} didn’t run</b></div>
            <span className="dr-note">{body.idle.join(", ")}</span>
          </div>
        )}
        <div className="dr-key"><span><i className="f" /> finished</span><span><i className="s" /> stopped</span></div>
      </section>
      {body.sugs.length > 0 && (
        <section className="dr-sec" aria-label="Suggestions">
          <span className="dr-lab sug">Suggestions · nothing changes until you save</span>
          {body.sugs.map((s) => (
            <article key={s.title} className="dr-sug">
              <div className="dr-stop"><span className={`dr-kind ${s.kind}`}>{KIND_WORDS[s.kind]}</span><span className="dr-small dr-where">{s.where}</span></div>
              <b>{s.title}</b>
              {s.why && <span className="dr-note">{s.why}</span>}
              {s.kind === "you" || owner ? <Link href={s.href} className="dr-pill dark dr-act">{s.act}</Link> : <span className="dr-small">An owner can make this change.</span>}
            </article>
          ))}
        </section>
      )}
    </div>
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
  useEffect(() => {
    const on = () => setRound((n) => n + 1);
    window.addEventListener(START_EVENT, on);
    return () => window.removeEventListener(START_EVENT, on);
  }, []);
  const live = useLive(initial.some((r) => r.state === "writing") || round > 0, round);
  const list = live ?? initial;
  const r = list.find((x) => !seen.has(x.id) && (x.state === "writing" || x.state === "ready"));
  const here = !!r && (path === reportHref(r.dept) || safeDecode(path) === `/reports/${r.dept}`);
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

/** The Feed's department card (the mockup's "<dept> report" card above the runs when a department chip is on). */
export function DeptReportCard({ dept, last, canWrite }: { dept: string; last: { state: ReportState; headline: string | null } | null; canWrite: boolean }) {
  const writing = last?.state === "writing";
  return (
    <section className="dr-feedcard" aria-label={`${dept} report`}>
      <span className="dr-lab sug">{dept} report</span>
      <b className="dr-teaser">{last?.headline ?? `What ${dept}’s jobs achieved in the last ${REPORT_CAPS.start} days, how the runs went, and what to change.`}</b>
      {writing ? <Link href={reportHref(dept)} className="dr-pill dark">Writing… · View</Link>
        : canWrite ? <WriteReport dept={dept} /> : null}
      {last?.headline && !writing && <Link href={reportHref(dept)} className="dr-lk">Open the last report</Link>}
      <span className="dr-small">Your thinking model · at most {Math.round(REPORT_CAPS.usd * 100)}¢ · changes nothing</span>
    </section>
  );
}
