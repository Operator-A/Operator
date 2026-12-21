"use client";
// The Overview map (docs/overview.md, decided 2026-12-13), ported from the approved mockup (boards "Overview, desktop" and
// "Overview, phone"): each department's jobs as a bundle of squares, one per step, coloured by who does it or where it
// stands now; tap a square to see the step. Code worked out every square and count (core/overview-rules.ts). The only
// reads from here are the poll while a step works, which draws the page again only when a step's state changed.
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { overviewPulseOf } from "@/dashboard/jobmapActions";
import { PULSE_MS } from "@/core/jobmap-rules";
import { TRUST } from "@/core/trust-rules";
import { SplitBar } from "@/dashboard/components/charts";
import { StartRun, StepOffer } from "@/dashboard/components/jobsClient";
import { Mark } from "@/dashboard/components/mark";
import { useSwipeDown } from "@/dashboard/components/sheetTouch";
import type { MarkData } from "@/core/connection-marks";
import type { RecapCard } from "@/core/recap-rules";
import { RecapLine } from "@/dashboard/components/recapThumb";
import { CHIP_WORDS, LENS_KEY, type JobLine, NOW_ORDER, NOW_WORDS, WHO_LONG, WHO_ORDER, WHO_WORDS, readLens, type JobChip, type ReadyStep, type ThenNow, type TimeBar, type Lens, type Now, type Overview, type OvStep, type Who } from "@/core/overview-rules";

const CHIP_CLS: Readonly<Record<JobChip, string>> = { running: "blue", practice: "blue", yours: "you", blocked: "red", done: "green", stopped: "grey", new: "grey" };

/** The doer's mark inside a square, so who does a step reads without colour too. */
function DoerIcon({ who }: { who: Who }) {
  const p = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (who === "you") return <svg {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>;
  if (who === "check") return <svg {...p}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
  if (who === "code") return <svg {...p}><path d="M5 9h14M5 15h14M10 4L8 20M16 4l-2 16" /></svg>;
  return <svg {...p}><path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z" /></svg>;
}
const Swatch = ({ cls }: { cls: string }) => <i className={`ov-sw ${cls}`} aria-hidden="true" />;

/** Polls while a step works; draws the page again only when a running step's state changed. */
function useMovement(working: boolean, sig: string) {
  const router = useRouter();
  useEffect(() => {
    if (!working) return;
    let dead = false, busy = false;
    const tick = async () => {
      if (dead || busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const s = await overviewPulseOf();
        if (!dead && s !== null && s !== sig) { dead = true; router.refresh(); } // refresh-ok: a running step changed state, seen by the map's poll
      } catch { /* offline or signed out: try again on the next tick */ } finally { busy = false; }
    };
    const h = setInterval(tick, PULSE_MS);
    return () => { dead = true; clearInterval(h); };
  }, [working, sig, router]);
}

// the lens the person last picked, kept on their browser (first visit: Right now)
let picked: Lens | null = null;
const lensNow = (): Lens => { try { return readLens(localStorage.getItem(LENS_KEY) ?? picked); } catch { return readLens(picked); } };
const onLens = (cb: () => void) => { window.addEventListener(LENS_KEY, cb); window.addEventListener("storage", cb); return () => { window.removeEventListener(LENS_KEY, cb); window.removeEventListener("storage", cb); }; };

/** marks: each step's connections by "<job id>/<step key>", from the profiles in code (decided 2026-12-15): the first rides
 *  in the square's corner as a small badge, all of them show in the step's panel. */
/** recaps: each job's last ended run's recap as a row, by job id (run recaps slice 3), shown under the job's name. */
export function OverviewMap({ ov, time, ready, owner, viewSwitch, newJob, marks = {}, recaps = {} }: { ov: Overview; time: ThenNow | null; ready: readonly ReadyStep[]; owner: boolean; viewSwitch?: ReactNode; newJob?: ReactNode; marks?: Readonly<Record<string, readonly MarkData[]>>; recaps?: Readonly<Record<string, RecapCard>> }) {
  const lens = useSyncExternalStore(onLens, lensNow, () => readLens(null));
  const [sel, setSel] = useState<string | null>(null);
  const swipe = useSwipeDown<HTMLElement>({ onClose: () => setSel(null), media: "(max-width: 720px)" });
  const pick = (l: Lens) => { try { localStorage.setItem(LENS_KEY, l); } catch { /* private mode: not kept */ } window.dispatchEvent(new Event(LENS_KEY)); picked = l; };
  useMovement(ov.working, ov.sig);

  // the tapped step, else the first one waiting on you, else none
  const all = useMemo(() => ov.depts.flatMap((d) => d.jobs.flatMap((j) => j.steps.map((s) => ({ s, j, d: d.name })))), [ov]);
  const id = (jobId: string, key: string) => `${jobId}/${key}`;
  const chosen = all.find((x) => id(x.j.id, x.s.key) === sel) ?? all.find((x) => x.s.now === "you") ?? null;

  const legend = lens === "who"
    ? WHO_ORDER.map((k) => ({ k, label: WHO_WORDS[k], n: ov.who[k], cls: `w-${k}` }))
    : NOW_ORDER.map((k) => ({ k, label: NOW_WORDS[k], n: ov.now[k], cls: `n-${k}` }));
  const sqCls = (s: OvStep) => `ov-sq ${lens === "who" ? `w-${s.who}` : `n-${s.now}`}`;

  if (!all.length) return null;
  return (
    <div className="ov">
      <div className="ov-bar">
        {/* phone: Map / List, the lens and New job share one light row */}
        <div className="ov-tools">
        {viewSwitch}
        <div role="group" aria-label="Colour the squares by" className="ov-lens">
          <button type="button" aria-pressed={lens === "who"} className={lens === "who" ? "on" : ""} onClick={() => pick("who")}>Who does it</button>
          <button type="button" aria-pressed={lens === "now"} className={lens === "now" ? "on" : ""} onClick={() => pick("now")}>Right now</button>
        </div>
        {/* phone: New job is the round + at the end of this row (decided 2026-12-14); hidden on wide screens */}
        {newJob}
        </div>
        <div className="ov-legend">
          {legend.map((l) => <span key={l.k}><Swatch cls={l.cls} />{l.label} <b>{l.n}</b></span>)}
        </div>
      </div>
      <div className="ov-split">
        <div className="ov-grid">
          {ov.depts.map((d) => (
            <section key={d.name} className="jb-glass ov-dept" aria-label={d.name}>
              <div className="ov-dhead"><b>{d.name}</b><span>{d.jobs.length} {d.jobs.length === 1 ? "job" : "jobs"} · {d.byAi} of {d.total} steps by AI</span></div>
              {d.jobs.map((j) => (
                <div key={j.id} className="ov-job">
                  {/* name, the line under it, the chip and Run (decided 2026-12-19); on a phone the line and Run sit under the squares */}
                  <Link href={j.href} className="ov-jname">{j.title}</Link>
                  <JobMeta line={j.line} />
                  <span className={`jb-chip ov-jchip ${CHIP_CLS[j.chip]}`}>{CHIP_WORDS[j.chip]}</span>
                  {j.line.canRun && <span className="ov-jrun"><StartRun jobId={j.id} practice={false} stay={{ title: j.title }} /></span>}
                  {recaps[j.id] && <Link href={j.href} className="ov-recap" aria-label={`Last run's recap: ${recaps[j.id].line}`}><RecapLine card={recaps[j.id]} size="s" /></Link>}
                  <div className="ov-steps">
                    {j.steps.map((s) => {
                      const on = chosen && chosen.j.id === j.id && chosen.s.key === s.key;
                      return (
                        <div key={s.key} className="ov-cell">
                          <button type="button" className={`${sqCls(s)}${on ? " sel" : ""}`} onClick={() => setSel(id(j.id, s.key))}
                            aria-label={`${s.title}, ${WHO_WORDS[s.who]}, ${NOW_WORDS[s.now]}${marks[`${j.id}/${s.key}`]?.length ? `, uses ${marks[`${j.id}/${s.key}`]!.map((m) => m.name).join(" and ")}` : ""}`} aria-pressed={!!on}>
                            <DoerIcon who={s.who} />
                            {marks[`${j.id}/${s.key}`]?.[0] && <span className="ov-badge"><Mark m={marks[`${j.id}/${s.key}`]![0]} size="s" /></span>}
                          </button>
                          <span className="ov-lbl">{s.title}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </section>
          ))}
        </div>
        <aside className="ov-side">
          {/* phone: a sheet that shows only after a tap, closed with × (decided 2026-12-13) */}
          <section ref={swipe} className={`jb-glass ov-step${sel ? " picked" : ""}`} aria-label="Step" aria-live="polite">
            {chosen ? (
              <>
                <button type="button" className="ov-close" aria-label="Close" onClick={() => setSel(null)}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
                <span className="jb-lab">{chosen.d} · {chosen.j.title}</span>
                <b className="ov-sname">{chosen.s.title}</b>
                <div className="ov-fact"><Swatch cls={`w-${chosen.s.who}`} />{WHO_LONG[chosen.s.who]}</div>
                <div className="ov-fact"><Swatch cls={`n-${chosen.s.now}`} />{NOW_WORDS[chosen.s.now as Now]}{chosen.s.note && chosen.s.note !== NOW_WORDS[chosen.s.now] ? `: ${chosen.s.note}` : ""}</div>
                {marks[`${chosen.j.id}/${chosen.s.key}`]?.length ? <div className="ov-fact ov-uses">{marks[`${chosen.j.id}/${chosen.s.key}`]!.map((m) => <span key={m.name}><Mark m={m} size="s" />{m.name}</span>)}</div> : null}
                <div className="ov-acts">
                  {chosen.s.inbox && <Link href="/inbox" className="jb-btn dark">Open in Inbox</Link>}
                  {chosen.s.now === "you" && !chosen.s.inbox && <Link href={chosen.j.href} className="jb-btn dark">Do it</Link>}
                  <Link href={chosen.j.href} className="jb-btn tall">Open job</Link>
                </div>
              </>
            ) : (
              <><span className="jb-lab">No step picked</span><b className="ov-sname">Tap a square</b><span className="jb-sub">See who does the step and where it stands.</span></>
            )}
          </section>
          {time && <OverTime t={time} />}
          <Ready list={ready} owner={owner} />
        </aside>
      </div>
    </div>
  );
}

/** The line under a job's name: how it starts (a clock marks a schedule), when it last ran, linking to that run, and when it
 *  runs next. Words worked out in code (core/overview-rules.ts jobLine). */
export function JobMeta({ line, className = "ov-meta" }: { line: JobLine; className?: string }) {
  const icon = { width: 12, height: 12, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, className: "ov-meta-i", role: "img" };
  return (
    <span className={className}>
      {line.kind === "schedule" && <svg {...icon} aria-label="Schedule"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>}
      {line.kind === "event" && <svg {...icon} aria-label="Connector event"><path d="M13 2L4 14h7l-1 8 9-12h-7z" /></svg>}
      {line.kind === "app" && <svg {...icon} aria-label="Another app"><path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1" /><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" /></svg>}
      {line.start} · {line.ran ? <Link href={line.ran.href}>{line.ran.words}</Link> : "Never run"}{line.next ? ` · Next ${line.next}` : ""}{line.waiting ? ` · ${line.waiting} waiting` : ""}
    </span>
  );
}

/** One day's bar, split by who does each step (visx, through the shared SplitBar). */
function DayBar({ b }: { b: TimeBar }) {
  const parts = WHO_ORDER.map((w) => ({ value: b.counts[w], fill: `var(--ov-${w})`, tip: `${WHO_WORDS[w]}: ${b.counts[w]}` }));
  return (
    <div className="ov-day">
      <span className="jb-sub">{b.label}</span>
      {b.total > 0 ? <SplitBar parts={parts} height={14} label={`${b.label}: ${WHO_ORDER.map((w) => `${WHO_WORDS[w]} ${b.counts[w]}`).join(", ")}`} className="ov-split-bar" /> : <span className="ov-day-none" />}
    </div>
  );
}

/** "Jobs change over time": today's bar beside the one from 4 weeks ago, counted daily in code. */
function OverTime({ t }: { t: ThenNow }) {
  return (
    <section className="jb-glass ov-card" aria-label="Steps move to AI">
      <b className="ov-ct">Jobs change over time</b>
      <p className="jb-sub">A step moves from you to AI once it proves itself, and only when you hand it off. New steps join as you map more of the work.</p>
      {t.then && <DayBar b={t.then} />}
      <DayBar b={t.now} />
      <span className="jb-sub ov-small">{t.line}</span>
    </section>
  );
}

/** Tool steps OPERATOR suggests handing off. Only the owner's tap moves one. */
function Ready({ list, owner }: { list: readonly ReadyStep[]; owner: boolean }) {
  return (
    <section className="jb-glass ov-card" aria-label="Ready to hand off">
      <b className="ov-ct">Ready to hand off</b>
      {list.length === 0 && <span className="jb-sub">Nothing yet. A step that sends or saves is suggested once {TRUST.needed} of its last {TRUST.window} cards went through unedited.</span>}
      {list.map((r) => (
        <div key={`${r.jobId}/${r.key}`} className="ov-ready">
          <div className="ov-ready-t"><b>{r.title}</b><span className="jb-sub">{r.job} · {r.clean} of its last {r.of} went through unedited</span></div>
          {owner ? <StepOffer jobId={r.jobId} stepKey={r.key} words={["Hand off", "Not now"]} light /> : <span className="jb-sub ov-small">The owner can hand it off.</span>}
        </div>
      ))}
      <span className="jb-sub ov-small">Only you move a step. Money, refunds, stock and first emails are never suggested.</span>
    </section>
  );
}
