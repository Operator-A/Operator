"use client";
// Jobs (docs/job-maps.md, slice 1): the parts that need the browser. Start a run (practice or real) with preflight's
// fixes, stop it, answer your own step, run a blocked step again, and the map editor. Each tap is one server action; the
// page is redrawn by revalidatePath, never by a refresh from here.
import { createContext, useContext, useEffect, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Toast } from "@/dashboard/components/client";
import { RULE_CAPS, WHERES, ruleFromAnswer, whereLabel, whereSub, type RememberWhere } from "@/core/rule-page-rules";
import type { ActionResult } from "@/dashboard/actions";
import { answerJobStep, answerStepOffer, keepCompareWinner, archiveJobMap, chooseJobPicture, finishJobUpload, startJobUpload, setJobStepLevel, retryJobStep, answerJobAsk, skipJobAsk, saveJobMap, startJobRun, stopJobRun, noteJobStep, pauseJobRun, carryOnJobRun, askJobRun, clearJobLine, makeStartToken, sendStartTest } from "@/dashboard/jobmapActions";
import { LINK_CAPS, exampleCurl, startPath } from "@/core/start-link-rules";
import type { EditorMenu, EventChoice, ToolGroupView } from "@/dashboard/jobmaps";
import { hostedToolUse } from "@/dashboard/connectionActions";
import { Mark } from "@/dashboard/components/mark";
import type { MarkData } from "@/core/connection-marks";
import { Select, type SelectOption } from "@/dashboard/components/select";
import { RecapPanel, type RecapNum } from "@/dashboard/components/recapPanel";
import type { RecapLayout } from "@/core/recap-layout-rules";
import { useSwipeDown } from "@/dashboard/components/sheetTouch";
import { stepSub } from "@/core/job-chat-rules";
import { whoOf } from "@/core/overview-rules";
import type { TeammateChoice } from "@/core/teammates";
import { TEAMMATE, initials as initialsOf } from "@/core/teammate-rules";
import { READ_CAPS, isDeskId, readsFiles, readsNote } from "@/core/job-desk-rules";
import { FILE_CAPS, UPLOAD_TYPES, UPLOAD_WORDS, PICTURE_SIZES, SIZE_LABEL, pictureCostWords, takesPictures } from "@/core/job-file-rules";
import { imageModel, type ImageSize } from "@/core/image-rules";
import { COMPARE_CAPS } from "@/core/compare-rules";
import { JOB_ASK_CAPS, MISSING_WORDS, missingOf, type Missing } from "@/core/job-ask-rules";
import { COORD_CAPS, COORD_START, type CoordSetting } from "@/core/coordinator-rules";
import { VIDEO_SECONDS, videoCostWords, type VideoSeconds } from "@/core/video-rules";
import { START_CAPS, type EventStart, type WhenBusy } from "@/core/job-start-rules";
import { askRefresh, pagePoller } from "@/dashboard/refresh-gate";
import { ACTION_DONE, ASKS, ASK_WORDS, CLAUDE_DONE, CLAUDE_WAIT_HOURS, TASKS_HREF, PICTURE_DONE, givesPictures, givesWords, PICK_FROM, CALC_OPS, CALC_WORDS, BY_HAND, DEPT_MAX, JOBMAP_CAPS, PULSE_MS, RELOAD_HREF, SHAPES, SHAPE_WORDS, jobDaySet, jobDaysOf, outWords, preflightRows, startWords, withBack, type Ask, type CalcOp, type JobStep, type JobStart, type Problem, type Shape } from "@/core/jobmap-rules";
import { NOTION_REPORT, afterWords } from "@/core/job-report-rules";
import { notionPageId } from "@/core/notion-blocks";

type Res = { ok: boolean; text: string; href?: string; problems?: Problem[] };
const run = async (f: () => Promise<Res>): Promise<Res> => { try { return await f(); } catch (e) { return { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; } };

/**
 * Practice run and Run it on a job's page; with `stay`, the small Run on the Overview (decided 2026-12-19): the same action
 * and preflight, but the person stays where they are and a note offers the new run, since the map redraws from the
 * action's revalidation and its poll picks up the moving squares.
 */
export function StartRun({ jobId, practice, stay }: { jobId: string; practice: boolean; stay?: { title: string; label?: string; className?: string } }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [started, setStarted] = useState<{ text: string; href: string } | null>(null);
  const [problems, setProblems] = useState<Problem[] | null>(null);
  const go = () => start(async () => {
    const r = await run(() => startJobRun(jobId, practice));
    if (r.problems?.length) { setProblems(r.problems); return; }
    if (stay && r.ok && r.href) { setStarted({ text: `Started ${stay.title}.`, href: r.href }); return; }
    setToast(r);
    if (r.ok && r.href) router.push(r.href);
  });
  return (
    <>
      {stay?.label
        // a Feed card's one next step (clearer run cards, decided 2026-12-22): Run again, or Run it for real
        ? <button type="button" className={stay.className ?? "of-pill dark"} onClick={go} disabled={busy}>{busy ? "Starting…" : stay.label}</button>
        : stay
        ? <button type="button" className="ov-run" onClick={go} disabled={busy} aria-label={`Run ${stay.title} now`}><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z" /></svg>{busy ? "Starting…" : "Run"}</button>
        : <button type="button" className={`jb-btn tall ${practice ? "" : "dark"}`} onClick={go} disabled={busy}>{busy ? "Starting…" : practice ? "Practice run" : "Run it"}</button>}
      {problems && <PreflightBox jobId={jobId} problems={problems} onClose={() => setProblems(null)} />}
      <Toast t={toast} onDone={() => setToast(null)} />
      {started && <StartedNote text={started.text} href={started.href} onDone={() => setStarted(null)} />}
    </>
  );
}

/** "Started <job>." with Open run, after a Run on the Overview; it goes after a few seconds, like any note. */
function StartedNote({ text, href, onDone }: { text: string; href: string; onDone: () => void }) {
  useEffect(() => { const h = setTimeout(onDone, 6000); return () => clearTimeout(h); }, [onDone]);
  return <div className="toast ov-started" role="status"><span className="dot" style={{ background: "var(--mint)" }} /><span>{text}</span><Link href={href} className="ov-started-go">Open run</Link></div>;
}

/** Preflight's box (jobs slice 5c mockup): every problem before a run starts, steps on one missing key folded into one row. */
export function PreflightBox({ jobId, problems, onClose }: { jobId: string; problems: readonly Problem[]; onClose: () => void }) {
  return (
    <div className="modal-bg" onClick={() => onClose()}>
      <div className="modal jb-pre" role="dialog" aria-modal="true" aria-label="Before it can start" onClick={(e) => e.stopPropagation()}>
            <span className="jb-lab">Preflight</span>
            <h3>Before you can run this job</h3>
            <span className="jb-sub">Every step was checked before anything ran. Fix these and start again; nothing has run yet.</span>
            {preflightRows(problems).map((p, i) => (
              <div key={i} className="jb-wait">
                <span className="jb-dot" style={{ background: "#E5484D" }} />
                <div className="jb-grow"><b>{p.title}</b><span>{p.why}</span></div>
                {p.fix.href === RELOAD_HREF ? <button type="button" className="jb-btn" onClick={() => window.location.reload()}>{p.fix.label}</button> : p.fix.href.startsWith("?") ? <Link className="jb-btn" href={`/jobs/${jobId}`} onClick={() => onClose()}>Close</Link> : <Link className="jb-btn" href={withBack(p.fix.href, jobId)}>{p.fix.label}</Link>}
              </div>
            ))}
            <span className="jb-sub">Preflight lists every missing key before a run starts, with one button each.</span>
            <button type="button" className="jb-btn" onClick={() => onClose()}>Close</button>
          </div>
        </div>
  );
}

/** Export (community jobs): the job as a job file, downloaded in the browser; nothing is sent anywhere. */
export function ExportJob({ name, body }: { name: string; body: string }) {
  const save = () => {
    const url = URL.createObjectURL(new Blob([body], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <button type="button" className="jb-btn" onClick={save}>Export</button>;
}

export function StopRun({ jobId, runId }: { jobId: string; runId: string }) {
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [sure, setSure] = useState(false);
  return (
    <>
      {sure
        ? <span className="jb-row"><span className="jb-sub">Nothing more starts. Cards already made stay in your Inbox.</span><button type="button" className="jb-btn" disabled={busy} onClick={() => start(async () => { setToast(await run(() => stopJobRun(jobId, runId))); setSure(false); })}>{busy ? "Stopping…" : "Stop it"}</button><button type="button" className="jb-btn ghost" onClick={() => setSure(false)}>Keep going</button></span>
        : <button type="button" className="jb-btn tall" onClick={() => setSure(true)}>Stop run</button>}
      <Toast t={toast} onDone={() => setToast(null)} />
    </>
  );
}

/** Pause after this step, or Carry on once paused (run feed slice 2): working steps finish, nothing new starts until then. */
export function PauseRun({ jobId, runId, paused, dark = false }: { jobId: string; runId: string; paused: boolean; dark?: boolean }) {
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);
  const go = () => start(async () => setToast(await run(() => (paused ? carryOnJobRun(jobId, runId) : pauseJobRun(jobId, runId)))));
  return (
    <>
      <button type="button" className={`jb-btn tall${dark ? " dark" : ""}`} disabled={busy} onClick={go}>{busy ? (paused ? "Carrying on…" : "Pausing…") : paused ? "Carry on" : "Pause after this step"}</button>
      <Toast t={toast} onDone={() => setToast(null)} />
    </>
  );
}

const noSubscribe = () => () => {};
/**
 * A run's feed on a phone (decided 2026-12-21, mockup "Your pick"): Run sits in the bell's place at the top right, so the
 * ask box can take the full width at the bottom. It opens the same buttons as the page's foot: Practice run and Run it, or
 * Pause after this step and Stop run while it goes. It goes in the header's right side; CSS hides the bell beside it.
 */
export function TopRunMenu({ going, paused = false, children }: { going: boolean; paused?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  // the header's right side, once the page is in the browser (none while the server draws it)
  const at = useSyncExternalStore(noSubscribe, () => document.querySelector(".topbar .top-right"), () => null);
  if (!at) return null;
  // while it goes, a round button the bell's size: the pill beside it already says Running or Paused (decided 2026-12-21)
  const label = !going ? undefined : paused ? "Paused: carry on or stop this run" : "Running: pause or stop this run";
  return createPortal(
    <div className="rf-toprun" onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}>
      <button type="button" className={`rf-toprunbtn${going ? " going" : ""}`} aria-label={label} aria-expanded={open} aria-controls="rf-topmenu" onClick={() => setOpen((o) => !o)}>
        {going
          ? paused
            ? <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" /></svg>
            : <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1.2" /><rect x="14" y="5" width="4" height="14" rx="1.2" /></svg>
          : <>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" /></svg>
            Run
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
          </>}
      </button>
      {open && <>
        <button type="button" className="rf-topshade" aria-label="Close" onClick={() => setOpen(false)} />
        <div className="rf-topmenu" id="rf-topmenu">{children}</div>
      </>}
    </div>,
    at,
  );
}

/** Clear on the Runs box's waiting line (job starts slice 1): an approver's tap; the waiting starts are skipped. */
export function ClearLine({ jobId }: { jobId: string }) {
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);
  return (
    <>
      <button type="button" className="js-clear" disabled={busy} onClick={() => start(async () => setToast(await run(() => clearJobLine(jobId))))}>{busy ? "Clearing…" : "Clear"}</button>
      <Toast t={toast} onDone={() => setToast(null)} />
    </>
  );
}

/**
 * The feed's note box (run feed slice 2, mockup "Job run chat feed", the composer): a note to a model or tool step that
 * hasn't started, told to it as the owner's words when it starts. It never approves a card or changes who it goes to.
 */
export function NoteBox({ jobId, runId, targets, max, bare = false, lead = null }: { jobId: string; runId: string; targets: readonly { key: string; n: number; title: string; note: string | null }[]; max: number; bare?: boolean; lead?: ReactNode }) {
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [to, setTo] = useState(targets[0]?.key ?? "");
  const [text, setText] = useState("");
  const t = targets.find((x) => x.key === to) ?? targets[0];
  if (!t) return null;
  const send = (v: string) => start(async () => { const r = await run(() => noteJobStep(jobId, runId, t.key, v)); setToast(r); if (r.ok) setText(""); });
  return (
    <form className={bare ? "rf-notebare" : "rf-note"} onSubmit={(e) => { e.preventDefault(); if (text.trim()) send(text); }}>
      <div className="rf-notefor">{lead}<span className="rf-small">Note to</span>
        {targets.map((x, i) => <button key={x.key} type="button" className={`rf-target${x.key === t.key ? " on" : ""}`} aria-pressed={x.key === t.key} onClick={() => setTo(x.key)}>{x.n} · {x.title}{i === 0 ? " (next)" : ""}</button>)}
      </div>
      {t.note && <span className="rf-small">Your note now: “{t.note}” <button type="button" className="rf-linkbtn" disabled={busy} onClick={() => send("")}>Take it off</button></span>}
      <div className="rf-noterow">
        <label htmlFor="rf-note-in" className="rf-sr">Note to step {t.n}</label>
        <input id="rf-note-in" className="rf-notein" value={text} maxLength={max} disabled={busy} placeholder={`Tell step ${t.n} something before it starts`} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="jb-btn dark rf-send" aria-label="Send note" disabled={busy || !text.trim()}>↑</button>
      </div>
      <span className="rf-small rf-fine">Goes to that step as your words when it starts. A note never approves a card or changes who it goes to.</span>
      <Toast t={toast} onDone={() => setToast(null)} />
    </form>
  );
}

/**
 * The feed's box (run feed slices 2 and 3, the approved mockup "Ask about a job run"): Ask about this run, and while the run
 * goes, Note to a step. A question shows at once as your bubble with OPERATOR reading the run; the answer arrives with the
 * page's redraw. Asking never approves, restarts or sends anything.
 */
export function FeedComposer({ jobId, runId, targets, noteMax, ask, ended = false }: { ended?: boolean; jobId: string; runId: string; targets: readonly { key: string; n: number; title: string; note: string | null }[]; noteMax: number; ask: { suggest: readonly string[]; left: string; short: string; can: boolean; max: number } | null }) {
  const [mode, setMode] = useState<"ask" | "note">(ask ? "ask" : "note");
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [text, setText] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  // an answer's "Leave a note" links here: open the box on its note mode
  useEffect(() => {
    const on = () => { if (window.location.hash === "#rf-compose") setMode("note"); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  if (!ask && !targets.length) return null;
  const send = (q: string) => {
    if (!q.trim() || busy) return;
    setAsked(q.trim());
    start(async () => { const r = await run(() => askJobRun(jobId, runId, q)); if (r.ok) setText(""); else setToast(r); setAsked(null); });
  };
  const m = !ask ? "note" : !targets.length ? "ask" : mode;
  return (
    <>
      {asked && (
        <>
          <div className="rf-you rise"><span className="rf-meta">You · asked about this run · now</span><span className="rf-bubble">{asked}</span></div>
          <div className="rf-asking rise"><span className="rf-av ask" aria-hidden="true">?</span><span className="rf-typing" aria-hidden="true"><i /><i /><i /></span><span className="rf-small">Reading this run…</span></div>
        </>
      )}
      <div className="rf-note" id="rf-compose">
        <div className="rf-modes">
          {ask && <button type="button" className={`rf-mode${m === "ask" ? " on" : ""}`} aria-pressed={m === "ask"} onClick={() => setMode("ask")}>Ask about this run</button>}
          {targets.length > 0 ? <button type="button" className={`rf-mode${m === "note" ? " on" : ""}`} aria-pressed={m === "note"} onClick={() => setMode("note")}>Note to a step</button>
            : <span className="rf-mode off">Note to a step · {ended ? "run ended" : "no step left to start"}</span>}
          {m === "ask" && ask && <span className="rf-small rf-left">{ask.left}</span>}
        </div>
        {m === "note" ? <NoteBox jobId={jobId} runId={runId} targets={targets} max={noteMax} bare lead={ask && <button type="button" className="rf-sug rf-sugmode phone-only" onClick={() => setMode("ask")}>Ask about this run</button>} /> : ask && (
          <form className="rf-notebare" onSubmit={(e) => { e.preventDefault(); send(text); }}>
            {/* on a phone (decided 2026-12-21, mockup "Your pick"): one swipeable row, Note to a step first while steps can take one */}
            {((ask.suggest.length > 0 && ask.can) || targets.length > 0) && (
              <div className="rf-sugs">
                {targets.length > 0 && <button type="button" className="rf-sug rf-sugmode phone-only" onClick={() => setMode("note")}>✎ Note to a step</button>}
                {ask.can && ask.suggest.map((q) => <button key={q} type="button" className="rf-sug" disabled={busy} onClick={() => send(q)}>{q}</button>)}
              </div>
            )}
            <div className="rf-noterow">
              <label htmlFor="rf-ask-in" className="rf-sr">Your question about this run</label>
              <input id="rf-ask-in" className="rf-notein" value={text} maxLength={ask.max} disabled={busy || !ask.can} placeholder={ask.can ? `Ask about this run · ${ask.short}` : "No questions left for this run"} aria-describedby="rf-ask-fine" onChange={(e) => setText(e.target.value)} />
              <button type="submit" className="jb-btn dark rf-send" aria-label="Ask" disabled={busy || !ask.can || !text.trim()}>↑</button>
            </div>
            <span className="rf-small rf-fine" id="rf-ask-fine">Answers come only from this run. Asking never approves, restarts or sends anything.</span>
          </form>
        )}
        <Toast t={toast} onDone={() => setToast(null)} />
      </div>
    </>
  );
}

export function RetryStep({ jobId, stepId, dark = false }: { jobId: string; stepId: string; dark?: boolean }) {
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);
  return (
    <>
      <button type="button" className={`jb-btn tall${dark ? " dark" : ""}`} disabled={busy} onClick={() => start(async () => setToast(await run(() => retryJobStep(jobId, stepId))))}>{busy ? "Starting…" : "Run again"}</button>
      <Toast t={toast} onDone={() => setToast(null)} />
    </>
  );
}

/**
 * A step's question to the owner (jobs unblock slice 2, the approved mockup's "Needs you · a question"): its words, why,
 * the answer (one of its options, or typed), Remember this for next time (owner only; saved rules slice 2, the mockup's
 * "Saving a rule from a run": just this once, this step's directions on Edit map, this job's rules or every job in its
 * department, with the rule shown to edit before it's saved), Answer and carry on, Skip this step. A question made from
 * gaps offers Carry on / Stop the job.
 */
export function AskBox({ jobId, stepId, n, question, options, why, from, owner, where: at }: { jobId: string; stepId: string; n: number; question: string; options: readonly string[]; why: string | null; from: "step" | "gap"; owner: boolean;
  /** what Remember this names (saved rules slice 2): the step, the job and its department with how many jobs carry it */
  where?: { step: string; job: string; dept: string | null; jobs: number | null } }) {
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [text, setText] = useState("");
  const names = at ?? { step: `step ${n}`, job: "this job", dept: null, jobs: null };
  const wheres = WHERES.filter((w) => w !== "dept" || !!names.dept);
  // the mockup opens on the widest choice there is: every job in the department, else this whole job
  const [where, setWhere] = useState<RememberWhere>(names.dept ? "dept" : "job");
  const [edited, setEdited] = useState<string | null>(null);
  const value = options.length ? (picked === null ? "" : options[picked]) : text.trim();
  const offered = value ? ruleFromAnswer(question, value).text : "";
  const rule = edited ?? offered;
  const keeps = where === "job" || where === "dept";
  const answer = (v: string) => start(async () => setToast(await run(() => answerJobAsk(jobId, stepId, v, from === "step" && owner ? where : "none", keeps ? rule : ""))));
  return (
    <div className="jb-inner you jb-ask">
      <span className="jb-chip you">Needs you · a question</span>
      <span className="jb-lab">{from === "gap" ? "What it couldn’t find (the model’s words)" : "The step asks (its words)"}</span>
      <p className="jb-askq">{question}</p>
      {why && <p className="jb-sub jb-askwhy">{from === "gap" ? why : `Why: ${why}`}</p>}
      {from === "gap" ? (
        <div className="jb-row wrap">
          <button type="button" className="jb-btn tall dark" disabled={busy} onClick={() => answer(options[0] ?? "Carry on")}>{busy ? "Saving…" : options[0] ?? "Carry on"}</button>
          <button type="button" className="jb-btn tall" disabled={busy} onClick={() => answer(options[1] ?? "Stop the job")}>{options[1] ?? "Stop the job"}</button>
        </div>
      ) : (
        <>
          <span className="jb-lab">Your answer</span>
          {options.length ? (
            <div role="radiogroup" aria-label="Answers" className="jb-choice-list">
              {options.map((o, i) => (
                <button key={o} type="button" role="radio" aria-checked={picked === i} className={`jb-choice${picked === i ? " on" : ""}`} disabled={busy} onClick={() => setPicked(i)}>
                  <span className="jb-radio" aria-hidden="true" /><span>{o}</span>
                </button>
              ))}
            </div>
          ) : <input className="jb-in" value={text} maxLength={300} onChange={(e) => setText(e.target.value)} placeholder="Type your answer" aria-label="Your answer" />}
          {owner && (
            <fieldset className="jb-remember">
              <legend>Remember this for next time?</legend>
              <div role="radiogroup" aria-label="Remember this for next time?" className="jb-choice-list">
                {wheres.map((w) => (
                  <button key={w} type="button" role="radio" aria-checked={where === w} className={`jb-choice rm${where === w ? " on" : ""}`} disabled={busy} onClick={() => setWhere(w)}>
                    <span className="jb-radio" aria-hidden="true" />
                    <span className="jb-rmt"><b>{whereLabel(w, names.dept)}</b><span>{whereSub(w, names)}</span></span>
                  </button>
                ))}
              </div>
              {keeps && value && (
                <>
                  <label className="jb-lab" htmlFor={`rl-${stepId}`}>Saved as this rule (edit it if you like)</label>
                  <input id={`rl-${stepId}`} className="jb-in jb-rmin" value={rule} maxLength={RULE_CAPS.ruleChars} onChange={(e) => setEdited(e.target.value)} />
                </>
              )}
            </fieldset>
          )}
          <div className="jb-row wrap">
            <button type="button" className="jb-btn tall dark" disabled={busy || !value || (keeps && owner && !rule.trim())} onClick={() => answer(value)}>{busy ? "Saving…" : "Answer and carry on"}</button>
            <button type="button" className="jb-btn tall" disabled={busy} onClick={() => start(async () => setToast(await run(() => skipJobAsk(jobId, stepId))))}>Skip this step</button>
          </div>
        </>
      )}
      <span className="jb-sub">Also in Inbox and on Telegram. Waits {JOB_ASK_CAPS.waitDays} days, then the step blocks.</span>
      <Toast t={toast} onDone={() => setToast(null)} />
    </div>
  );
}

/** A picture or file a step handed on, with its short signed link (jobs slice 5a). */
export interface PictureLink { id: string; name: string; url: string | null; kind?: "picture" | "file" }

export function AnswerStep({ jobId, stepId, ask, options, unit, title, pictures = [], from = null }: { jobId: string; stepId: string; ask: Ask; options: string[]; unit: string; title?: string; pictures?: readonly PictureLink[]; from?: string | null }) {
  const [busy, start] = useTransition();
  const [picked, setPicked] = useState<number | null>(null);
  const [toast, setToast] = useState<ActionResult | null>(null);
  const send = (v: string) => start(async () => setToast(await run(() => answerJobStep(jobId, stepId, v))));
  const submit = (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); send(String(new FormData(e.currentTarget).get("v") ?? "")); };
  if (ask === "file") return <UploadFile jobId={jobId} stepId={stepId} label={title ?? "Upload a file"} />;
  if (ask === "choose") return (
    <div className="jb-inner you">
      <span className="jb-lab">Pick one</span>
      {pictures.length ? <div className="jb-pics">{pictures.map((p, i) => (
        <div key={p.id} className="jb-pic pick">
          {/* eslint-disable-next-line @next/next/no-img-element -- a short signed link to a private picture, not a static asset */}
{p.url ? <img src={p.url} alt={`Picture ${i + 1}`} loading="lazy" /> : <span className="jb-pic-ph">Picture {i + 1}</span>}
          <button type="button" className="jb-btn dark" disabled={busy} onClick={() => start(async () => setToast(await run(() => chooseJobPicture(jobId, stepId, p.id))))}>{busy ? "Saving…" : `Use picture ${i + 1}`}</button>
        </div>
      ))}</div> : <span className="jb-sub">The earlier step has no pictures to pick from.</span>}
      <Toast t={toast} onDone={() => setToast(null)} />
    </div>
  );
  return (
    <div className="jb-inner you">
      {ask === "done" && <div className="jb-row"><span>Mark it done once you’ve done it.</span><button type="button" className="jb-btn dark" disabled={busy} onClick={() => send("done")}>{busy ? "Saving…" : "Done"}</button></div>}
      {ask === "pick" && (
        // mockup "pick steps with real options": tap a row, then Use this one; a long choice wraps inside its row
        <div className="jb-choices">
          {from && <span className="jb-sub">From step {from}</span>}
          {options.length ? (
            <div role="radiogroup" aria-label="Choices" className="jb-choice-list">
              {options.map((o, i) => (
                <button key={o} type="button" role="radio" aria-checked={picked === i} className={`jb-choice${picked === i ? " on" : ""}`} disabled={busy} onClick={() => setPicked(i)}>
                  <span className="jb-radio" aria-hidden="true" /><span>{o}</span>
                </button>
              ))}
            </div>
          ) : <span className="jb-sub">There’s nothing to pick from yet.</span>}
          <button type="button" className="jb-btn dark" disabled={busy || picked === null || !options[picked]} onClick={() => picked !== null && options[picked] && send(options[picked])}>{busy ? "Saving…" : "Use this one"}</button>
        </div>
      )}
      {(ask === "number" || ask === "text") && (
        <form className="jb-row wrap" onSubmit={submit}>
          {ask === "number" ? <input name="v" inputMode="decimal" required placeholder={unit ? `How many ${unit}` : "A number"} className="jb-in" /> : <textarea name="v" required maxLength={2000} rows={3} className="jb-in" placeholder="Write it here" />}
          <button type="submit" className="jb-btn dark" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        </form>
      )}
      <Toast t={toast} onDone={() => setToast(null)} />
    </div>
  );
}

/**
 * Your upload step (jobs slice 5a, per the mockup's phone Inbox): take a photo or choose a file. The file goes straight to
 * the private store on a one-time link the server made for this run, then the server reads it back and checks it before
 * the step is done. Nothing about it picks who anything goes to.
 */
export function UploadFile({ jobId, stepId, label }: { jobId: string; stepId: string; label: string }) {
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);
  const go = (file: File | undefined) => file && start(async () => {
    const slot = await startJobUpload(stepId, file.size, file.type).catch((e: unknown) => ({ ok: false as const, text: e instanceof Error ? e.message : "Something went wrong." }));
    if (!slot.ok) { setToast(slot); return; }
    const sent = await fetch(slot.url, { method: "PUT", headers: { "content-type": file.type, "x-upsert": "false" }, body: file }).catch(() => null);
    if (!sent?.ok) { setToast({ ok: false, text: "The upload didn’t go through. Try again." }); return; }
    setToast(await run(() => finishJobUpload(jobId, stepId, slot.id, file.type, file.name)));
  });
  return (
    <div className="jb-inner you">
      <label className={`jb-drop${busy ? " busy" : ""}`}>
        {busy ? "Uploading…" : "Take a photo or choose a file"}
        <span>{UPLOAD_WORDS} · up to {FILE_CAPS.bytes / 1024 / 1024} MB</span>
        <input type="file" accept={UPLOAD_TYPES.join(",")} aria-label={label} disabled={busy} onChange={(e) => go(e.target.files?.[0])} />
      </label>
      <Toast t={toast} onDone={() => setToast(null)} />
    </div>
  );
}

/** A checked writing step: its words, then Looks good or Send back with a note (the note goes to the model as data). */
export function CheckStep({ jobId, stepId, output, note, owner = false }: { jobId: string; stepId: string; output: string; note: string | null; owner?: boolean }) {
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [back, setBack] = useState(false);
  const send = (v: string, rule = false) => start(async () => setToast(await run(() => answerJobStep(jobId, stepId, v, rule))));
  // Make this a rule? (saved rules slice 3, owner only): the note also waits as a suggested rule for the owner's Keep
  const submit = (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); send(String(f.get("v") ?? ""), owner && f.get("rule") === "on"); };
  return (
    <div className="jb-inner you">
      <span className="jb-lab">Check it first · the model’s words</span>
      <p className="jb-checked">{output}</p>
      {note && <span className="jb-sub">You sent the last try back: “{note}”</span>}
      {back
        ? <form className="jb-row wrap" onSubmit={submit}>
            <textarea name="v" required maxLength={600} rows={3} className="jb-in" placeholder="What should it change?" aria-label="What to change" />
            {owner && <label className="jb-mkrule"><input type="checkbox" name="rule" /> Make this a rule? <span className="jb-sub">It waits on the rules page for your Keep.</span></label>}
            <button type="submit" className="jb-btn dark" disabled={busy}>{busy ? "Sending…" : "Send back"}</button>
            <button type="button" className="jb-btn ghost" onClick={() => setBack(false)}>Cancel</button>
          </form>
        : <div className="jb-row wrap">
            <button type="button" className="jb-btn dark" disabled={busy} onClick={() => send("ok")}>{busy ? "Saving…" : "Looks good"}</button>
            <button type="button" className="jb-btn" disabled={busy} onClick={() => setBack(true)}>Send back with a note</button>
          </div>}
      <Toast t={toast} onDone={() => setToast(null)} />
    </div>
  );
}

/** One side of a compare step, as the page and the Inbox show it: its letter, its model's name and its words. */
export interface DraftView { side: "a" | "b"; label: string; text: string }

/**
 * A compare step waiting on you (jobs slice 5b, mockup "Run with pictures and a compare step"): both drafts side by side,
 * Use A / Use B, the score so far, and Neither, which sends both back with your note.
 */
export function ComparePick({ jobId, stepId, drafts, score, note }: { jobId: string; stepId: string; drafts: readonly DraftView[]; score: string | null; note: string | null }) {
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [back, setBack] = useState(false);
  const send = (v: string) => start(async () => setToast(await run(() => answerJobStep(jobId, stepId, v))));
  const submit = (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); send(String(new FormData(e.currentTarget).get("v") ?? "")); };
  return (
    <div className="jb-cmp-wrap">
      <div className="jb-cmp">
        {drafts.map((d) => (
          <div key={d.side} className="jb-cmp-card">
            <span className="jb-lab">{d.side.toUpperCase()} · {d.label}</span>
            <p>{d.text}</p>
            <button type="button" className="jb-btn dark" disabled={busy} onClick={() => send(d.side)}>{busy ? "Saving…" : `Use ${d.side.toUpperCase()}`}</button>
          </div>
        ))}
      </div>
      {note && <span className="jb-sub">You sent the last two back: “{note}”</span>}
      {back
        ? <form className="jb-row wrap" onSubmit={submit}>
            <textarea name="v" required maxLength={600} rows={3} className="jb-in" placeholder="What should both change?" aria-label="What both should change" />
            <button type="submit" className="jb-btn dark" disabled={busy}>{busy ? "Sending…" : "Send both back"}</button>
            <button type="button" className="jb-btn ghost" onClick={() => setBack(false)}>Cancel</button>
          </form>
        : <div className="jb-cmp-foot">{score && <span>Score so far: <b>{score.split(", ")[0]}</b>{score.includes(", ") ? `, ${score.split(", ").slice(1).join(", ")}` : ""}</span>}<button type="button" className="jb-link" disabled={busy} onClick={() => setBack(true)}>Neither: send both back with a note</button></div>}
      <Toast t={toast} onDone={() => setToast(null)} />
    </div>
  );
}

const KEEP_EVENT = "cmp-keep";
const onKeep = (cb: () => void) => { window.addEventListener(KEEP_EVENT, cb); window.addEventListener("storage", cb); return () => { window.removeEventListener(KEEP_EVENT, cb); window.removeEventListener("storage", cb); }; };

/** The compare score card's buttons: Keep comparing hides it until the next pick; Use X only changes the map (owner). */
export function CompareCard({ jobId, stepKey, picks, title, line, winner, owner }: { jobId: string; stepKey: string; picks: number; title: string; line: string; winner: string; owner: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);
  const seen = `cmp-keep:${jobId}:${stepKey}`;
  // Keep comparing is only for this browser, until the next pick: it changes nothing on the map
  const hidden = useSyncExternalStore(onKeep, () => { try { return localStorage.getItem(seen) === String(picks); } catch { return false; } }, () => false);
  if (hidden) return null;
  const keep = () => { try { localStorage.setItem(seen, String(picks)); } catch { /* private mode: not kept */ } window.dispatchEvent(new Event(KEEP_EVENT)); };
  const only = () => start(async () => { const r = await run(() => keepCompareWinner(jobId, stepKey)); setToast(r); if (r.ok) router.push(`/jobs/${jobId}`); });
  return (
    <section className="jb-glass jb-cmp-score" aria-label="Compare score">
      <div className="jb-grow jb-col"><b>{title}</b><span className="jb-sub">{line}</span></div>
      <button type="button" className="jb-btn" onClick={keep}>Keep comparing</button>
      {owner && <button type="button" className="jb-btn dark" disabled={busy} onClick={only}>{busy ? "Saving…" : `Use ${winner} only`}</button>}
      <Toast t={toast} onDone={() => setToast(null)} />
    </section>
  );
}

/** A step's phone row, as plain data from the page (job pages on phone, decided 2026-12-15). */
export interface FoldHead { n: number; cls: string; title: string; model: MarkData | null; you: boolean; who: string; level: string; levelCls: string; marks: readonly MarkData[] }
const PERSON_ICON = <svg className="jb-pico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>;

/** A step on a phone: one row (number, name, the model's mark with who and level, the connections it uses, a chevron)
 *  that opens to its details (children: the step's `.jb-fbody`). On a computer the row is hidden and the body shows as
 *  before (CSS). */
export function StepFold({ id, open, card, head: h, rail, children }: { id: string; open: boolean; card: string; head: FoldHead; rail: ReactNode; children: ReactNode }) {
  const [o, setO] = useState(open);
  return (
    <div className={`jb-step${o ? " open" : ""}`} id={id}>
      {rail}
      <div className={card}>
        <button type="button" className="jb-fhead" aria-expanded={o} aria-label={`Step ${h.n}: ${h.title}`} onClick={() => setO((v) => !v)}>
          <span className={`jb-n ${h.cls}`}>{h.n}</span>
          <span className="jb-fmain"><b>{h.title}</b>
            <span className="jb-fsub">{h.model ? <Mark m={h.model} size="s" /> : h.you ? PERSON_ICON : null}<span>{h.who}</span><span aria-hidden="true">·</span><span className={`jb-flvl ${h.levelCls}`}>{h.level}</span></span>
          </span>
          {h.marks.length > 0 && <span className="jb-fmarks">{h.marks.map((m) => <Mark key={m.name} m={m} size="m" />)}</span>}
          <span className="jb-chev" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg></span>
        </button>
        {children}
      </div>
    </div>
  );
}

/** A row of connection marks drawn in the browser from plain data, so a list of them can sit inside a step's row. */
export function MarkTiles({ marks, className }: { marks: readonly MarkData[]; className: string }) {
  return <span className={className}>{marks.map((m) => <Mark key={m.name} m={m} size="m" />)}</span>;
}

/** A job's why: two lines on a phone, with More when it runs longer (decided 2026-12-15). */
export function ClampWhy({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  return (
    <p className={`jb-sub jb-jwhy${all ? " all" : ""}`}>
      <span>{text}</span>
      {!all && text.length > 90 && <button type="button" className="jb-more" onClick={() => setAll(true)}>More</button>}
    </p>
  );
}

/** A tool step's level: Ask me or Allow. Allow asks to confirm first (owner only); anyone who approves may put it back to Ask me. */
export function StepLevel({ jobId, stepKey, allow, owner, canAct, undoMinutes }: { jobId: string; stepKey: string; allow: boolean; owner: boolean; canAct: boolean; undoMinutes: number }) {
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [sure, setSure] = useState(false);
  const go = (use: "ask" | "allow") => start(async () => { setToast(await run(() => setJobStepLevel(jobId, stepKey, use, use === "allow"))); setSure(false); });
  if (sure) return (
    <span className="jb-row wrap jb-sure">
      <span className="jb-sub">Its cards go ahead {undoMinutes > 0 ? `after ${undoMinutes} minutes unless you stop them` : "at once"}. Caps and checks still hold.</span>
      <button type="button" className="jb-btn dark" disabled={busy} onClick={() => go("allow")}>{busy ? "Saving…" : "Allow it"}</button>
      <button type="button" className="jb-btn ghost" onClick={() => setSure(false)}>Keep asking</button>
      <Toast t={toast} onDone={() => setToast(null)} />
    </span>
  );
  return (
    <>
      <span className="jb-seg small" role="radiogroup" aria-label="Who decides">
        <button type="button" role="radio" aria-checked={!allow} className={!allow ? "on" : ""} disabled={busy || !canAct || !allow} onClick={() => go("ask")}>Ask me</button>
        <button type="button" role="radio" aria-checked={allow} className={allow ? "on" : ""} disabled={busy || !owner || allow} onClick={() => setSure(true)}>Allow</button>
      </span>
      <Toast t={toast} onDone={() => setToast(null)} />
    </>
  );
}

/** OPERATOR's suggestion: a tool step came back clean 28 of its last 30 cards. Only the owner's tap moves it. */
export function StepOffer({ jobId, stepKey, words = ["Allow it", "Keep asking"], light = false }: { jobId: string; stepKey: string; words?: readonly [string, string]; light?: boolean }) {
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);
  const go = (take: boolean) => start(async () => setToast(await run(() => answerStepOffer(jobId, stepKey, take))));
  return (
    <div className="jb-row wrap">
      <button type="button" className={light ? "jb-btn" : "jb-btn dark"} disabled={busy} onClick={() => go(true)}>{busy ? "Saving…" : words[0]}</button>
      <button type="button" className="jb-btn ghost" disabled={busy} onClick={() => go(false)}>{words[1]}</button>
      <Toast t={toast} onDone={() => setToast(null)} />
    </div>
  );
}

// ---- The map editor

type Draft = {
  key?: string; title: string; kind: JobStep["kind"]; goesIn: string; comesOut: string; doneWhen: string; waitsOn: string[];
  model: string; instructions: string; tools: string[]; action: string; shape: Shape; check: boolean; doer?: string;
  /** If something's missing (jobs unblock slice 2): "" is where the step's kind starts (missingOf) */
  missing: Missing | "";
  /** a teammate on this step (slice 3b): its how comes from the teammate; brief is this job's own words */
  teammate?: string; brief: string;
  op: CalcOp; a: string; b: string; unit: string; ask: Ask; options: string;
  /** a pick whose choices come from an earlier step's lines (`from`), not typed here (decided 2026-12-15) */
  pickFrom: boolean;
  /** a picture step (jobs slice 5a): its picture model, shape and how many; a pick-a-picture step's earlier step */
  picModel: string; size: ImageSize; count: number; from: string;
  /** a compare step (jobs slice 5b): model B (model A is `model`) and B's own doer */
  modelB: string; doerB?: string;
  /** a video step (jobs slice 5c): its video model and length; `from` is the picture step it starts from */
  vidModel: string; seconds: VideoSeconds;
  /** a Claude task step (decided 2026-12-14): which of the owner's Claude tasks does it */
  task: string;
  /** desk pictures a picture step looks at (picture references slice 2); a video's desk start is `from` = "desk:<id>" */
  desk: string[];
  /** files a model step reads (picture references slice 3): desk ids and earlier steps' keys, at most READ_CAPS.perStep */
  reads: string[];
  /** where Write a Notion page goes (every connector tool in jobs slice 2): the default page, or a page for this step
   *  (its pasted link or saved id; the save checks it with Notion and keeps Notion's title) */
  pageMode: "def" | "own"; pageLink: string; pageLabel: string;
};
const blank = (model: string, picModel = "", vidModel = ""): Draft => ({ title: "", kind: "model", goesIn: "", comesOut: "", doneWhen: "", waitsOn: [], model, instructions: "", tools: [], action: "", shape: "text", check: false, missing: "", brief: "", op: "multiply", a: "", b: "", unit: "", ask: "done", options: "", pickFrom: false, picModel, size: "1024x1024", count: 1, from: "", modelB: "", vidModel, seconds: 5, task: "", desk: [], reads: [], pageMode: "def", pageLink: "", pageLabel: "" });
function toDraft(s: JobStep, model: string, picModel = "", vidModel = ""): Draft {
  const d = { ...blank(model, picModel, vidModel), key: s.key, title: s.title, kind: s.kind, goesIn: s.goesIn, comesOut: s.comesOut, doneWhen: s.doneWhen, waitsOn: [...s.waitsOn] };
  if (s.kind === "model" || s.kind === "action") Object.assign(d, { model: s.model, instructions: s.instructions, tools: [...s.tools], doer: s.doer, teammate: s.teammate, brief: s.brief ?? "", missing: s.missing ?? "", ...(s.page ? { pageMode: "own", pageLink: s.page.id, pageLabel: s.page.label } : {}), ...(s.kind === "action" ? { action: s.action } : { shape: s.shape, check: !!s.check, reads: [...(s.reads ?? [])] }) });
  if (s.kind === "code") Object.assign(d, { op: s.op, unit: s.unit, a: "step" in s.a ? `@${s.a.step}` : String(s.a.value), b: "step" in s.b ? `@${s.b.step}` : String(s.b.value) });
  if (s.kind === "you") Object.assign(d, { ask: s.ask, options: s.options.join("\n"), unit: s.unit, from: s.from ?? "", pickFrom: s.ask === "pick" && !!s.from });
  if (s.kind === "compare") Object.assign(d, { model: s.model, modelB: s.modelB, instructions: s.instructions, doer: s.doer, doerB: s.doerB, doneWhen: "" });
  if (s.kind === "picture") Object.assign(d, { picModel: s.model, instructions: s.instructions, size: s.size, count: s.count, doer: s.doer, doneWhen: s.doneWhen === PICTURE_DONE ? "" : s.doneWhen, desk: [...(s.desk ?? [])] });
  if (s.kind === "video") Object.assign(d, { vidModel: s.model, from: s.fromDesk ? `${DESK_FROM}${s.fromDesk}` : s.from, seconds: s.seconds, instructions: s.instructions, doer: s.doer, doneWhen: "" });
  if (s.kind === "claude") Object.assign(d, { task: s.task, instructions: s.instructions, doneWhen: s.doneWhen === CLAUDE_DONE ? "" : s.doneWhen });
  return d;
}
/** A video step's start from a desk picture, in the editor's `from` (picture references slice 2). */
const DESK_FROM = "desk:";
const side = (v: string) => (v.startsWith("@") ? { step: v.slice(1) } : { value: Number(v) });
function fromDraft(d: Draft): Record<string, unknown> {
  const base = { key: d.key, title: d.title, kind: d.kind, goesIn: d.goesIn, comesOut: d.comesOut, doneWhen: d.doneWhen, waitsOn: d.waitsOn };
  const tm = d.teammate ? { teammate: d.teammate, ...(d.brief.trim() ? { brief: d.brief } : {}) } : {};
  const pg = d.tools.includes(NOTION_REPORT) && d.pageMode === "own" && d.pageLink.trim() ? { page: { id: d.pageLink.trim(), label: d.pageLabel } } : {};
  if (d.kind === "model") return { ...base, model: d.model, instructions: d.instructions, tools: d.tools, shape: d.shape, ...(d.check ? { check: true } : {}), ...(d.missing ? { missing: d.missing } : {}), doer: d.doer, ...tm, ...(d.reads.length ? { reads: d.reads } : {}), ...pg };
  if (d.kind === "action") return { ...base, model: d.model, instructions: d.instructions, tools: d.tools, action: d.action, ...(d.missing ? { missing: d.missing } : {}), doer: d.doer, ...tm, ...pg };
  if (d.kind === "code") return { ...base, op: d.op, a: side(d.a), b: side(d.b), unit: d.unit };
  if (d.kind === "compare") return { ...base, model: d.model, modelB: d.modelB, instructions: d.instructions, doer: d.doer, doerB: d.doerB };
  if (d.kind === "picture") return { ...base, model: d.picModel, instructions: d.instructions, size: d.size, count: d.count, doer: d.doer, ...(d.desk.length ? { desk: d.desk } : {}) };
  if (d.kind === "video") return { ...base, model: d.vidModel, ...(d.from.startsWith(DESK_FROM) ? { from: "", fromDesk: d.from.slice(DESK_FROM.length) } : { from: d.from }), seconds: d.seconds, instructions: d.instructions, doer: d.doer };
  if (d.kind === "claude") return { ...base, task: d.task, instructions: d.instructions };
  const fromPick = d.ask === "pick" && d.pickFrom;
  return { ...base, ask: d.ask, options: fromPick ? [] : d.options.split("\n"), unit: d.unit, ...(d.ask === "choose" || fromPick ? { from: d.from } : {}) };
}
const DOERS: SelectOption[] = [
  { value: "model", label: "A model writes", hint: "Claude or another model drafts text", icon: "sparkles", tone: "blue" },
  { value: "picture", label: "A model makes a picture", hint: "From words and earlier pictures, on your key", icon: "image", tone: "blue" },
  { value: "video", label: "A model makes a video", hint: "A short clip from an earlier picture, on your Runway key", icon: "clapperboard", tone: "blue" },
  { value: "compare", label: "Compare two models", hint: "Same words to two models, you pick the better", icon: "git-compare", tone: "blue" },
  { value: "claude", label: "A Claude task", hint: "One of your Claude scheduled tasks, with its own connectors", icon: "sparkles", tone: "acc" },
  { value: "action", label: "A tool acts", hint: "One write in a connected tool, on an approval card", icon: "wrench", tone: "acc" },
  { value: "code", label: "Code works it out", hint: "A sum from earlier numbers, never a guess", icon: "code", tone: "mint" },
  { value: "you", label: "You", hint: "Tick, pick, type, write, or upload a file", icon: "user", tone: "yel" },
];
const MATE: SelectOption = { value: "teammate", label: "A teammate", hint: "One of your teammates, with its own how", icon: "users", tone: "mint" };
/** The step takes a teammate's how: kind, model, instructions, reads and action (saveJob copies them again from the teammate). */
const takeMate = (t: TeammateChoice): Partial<Draft> => ({ teammate: t.id, kind: t.kind, model: t.model, instructions: t.instructions, tools: [...t.tools], action: t.action ?? "" });
const ASK_HINTS: Readonly<Record<Ask, string>> = { done: "Tick it done", pick: "Pick one of your choices", number: "Type a number", text: "Write a short text", file: `Upload a file: ${UPLOAD_WORDS}`, choose: "Pick one of an earlier step’s pictures" };

/** A desk picture the editor offers (picture references slice 2). */
export interface DeskPick { id: string; name: string; url: string | null;
  /** what it is (picture references slice 3): a picture step and a video see only pictures, a model step reads any */
  kind: "picture" | "file" | "text"; badge: string }

/** Turns a hosted server's own read-only tool on from the editor: the same owner action as on its Connections page. */
type TurnOn = (g: ToolGroupView, t: { name: string; id: string; label: string; line: string }) => Promise<ActionResult>;

/**
 * A connection's box: its mark, its name and every tool it has, as on its Connections page. Reads are ticks and a write
 * is one pick, each with its one line; below them, its server's own read-only tools that are off (the owner turns one
 * on here and it is picked), and the writes a step can never pick, each with why. Nothing it has is hidden.
 */
function ToolBox({ g, list, picked, one, onPick, open, turnOn }: { g: ToolGroupView; list: "reads" | "writes"; picked: readonly string[]; one?: boolean; onPick: (id: string, on: boolean) => void; open: boolean; turnOn: TurnOn }) {
  const items = g[list];
  const n = items.filter((t) => picked.includes(t.id)).length;
  const offReads = list === "reads" ? g.offReads?.tools ?? [] : [];
  const cant = list === "writes" ? g.cantWrite : [];
  const [busy, start] = useTransition();
  const [note, setNote] = useState<ActionResult | null>(null);
  const on = (t: (typeof offReads)[number]) => start(async () => { const r = await turnOn(g, t); setNote(r); if (r.ok) onPick(t.id, true); });
  const more = offReads.length + cant.length + (list === "reads" ? g.offElsewhere : 0);
  return (
    <details className="jb-grp" open={open}>
      <summary>{g.mark ? <Mark m={g.mark} size="m" /> : <span className="jb-grp-ic">{g.name.slice(0, 1)}</span>}<b>{g.name}</b><span className="jb-grp-n">{n ? `${n} picked` : `${items.length} it can ${one ? "do" : "read"}${more ? ` · ${more} off` : ""}`}</span></summary>
      {items.map((t) => (
        <label key={t.id} className={`jb-opt${picked.includes(t.id) ? " on" : ""}`}>
          <input type={one ? "radio" : "checkbox"} checked={picked.includes(t.id)} onChange={(e) => onPick(t.id, e.target.checked)} />
          <span><b>{t.label}{one ? <span className="jb-chip you">write</span> : t.after ? <span className="jb-chip after">after it’s done</span> : null}</b><span>{t.detail}</span></span>
        </label>
      ))}
      {!items.length && <span className="jb-sub jb-none">Nothing a step can {one ? "do" : "read"} here yet.</span>}
      {offReads.length > 0 && (
        <details className="jb-offs">
          <summary>{offReads.length} more of {g.name}’s own tools, off · they only read</summary>
          {offReads.map((t) => (
            <div key={t.name} className="jb-offrow">
              <span><b>{t.label}</b><span>{t.line}</span></span>
              <button type="button" className="jb-btn" disabled={busy} onClick={() => on(t)}>Turn on</button>
            </div>
          ))}
          {note && <span className={`jb-offnote${note.ok ? "" : " bad"}`} role="status">{note.text}</span>}
        </details>
      )}
      {list === "reads" && g.offElsewhere > 0 && <span className="jb-more">{g.offElsewhere} more on this server are off. <Link href={g.href}>Turn them on in Connections</Link></span>}
      {cant.length > 0 && (
        <details className="jb-offs">
          <summary>{cant.length} it can’t do in a job</summary>
          {cant.map((t) => (
            <div key={t.name} className="jb-offrow no">
              <span><b>{t.label}</b><span>{t.why}</span></span>
            </div>
          ))}
        </details>
      )}
    </details>
  );
}

/**
 * Where Write a Notion page goes (every connector tool in jobs slice 2, the approved mockup): the default page on
 * Connections › Notion, or a page for this step, pasted here. The save checks the page with Notion and keeps its title.
 */
function PageUnder({ d, def, n, put }: { d: Draft; def: { id: string; label: string } | null; n: number; put: (p: Partial<Draft>) => void }) {
  const own = d.pageMode === "own";
  const bad = own && d.pageLink.trim() !== "" && !notionPageId(d.pageLink);
  return (
    <fieldset className="jb-under">
      <legend>Goes under</legend>
      <label className="jb-tick"><input type="radio" name={`under-${n}`} checked={!own} onChange={() => put({ pageMode: "def" })} /><span><b>Your default page</b><span>{def ? `${def.label}, set on Connections › Notion` : "None set yet"}</span></span></label>
      <label className="jb-tick"><input type="radio" name={`under-${n}`} checked={own} onChange={() => put({ pageMode: "own" })} /><span><b>A page for this step</b><span>{own && d.pageLabel ? d.pageLabel : "Paste its link below"}</span></span></label>
      {own && <input className="jb-in" type="url" inputMode="url" value={d.pageLink.length === 32 && /^[0-9a-f]+$/.test(d.pageLink) ? `https://www.notion.so/${d.pageLink}` : d.pageLink} onChange={(e) => put({ pageLink: e.target.value, pageLabel: "" })} placeholder="Paste a Notion page link" aria-label="Notion page link for this step" maxLength={300} />}
      {bad && <span className="jb-warn">That isn’t a Notion page link.</span>}
      {own && !bad && d.pageLink.trim() !== "" && !d.pageLabel && <span className="jb-sub">Checked with Notion when you save the job.</span>}
      {!own && !def && <span className="jb-warn">No default page yet. <Link href="/connections/notion?tab=signins">Set it on Connections › Notion</Link></span>}
    </fieldset>
  );
}

/** The tools a step can use, grouped by connection: connected ones as boxes, the rest in one line with Connect. */
function ToolPicker({ groups, list, picked, one, onPick, turnOn }: { groups: readonly ToolGroupView[]; list: "reads" | "writes"; picked: readonly string[]; one?: boolean; onPick: (id: string, on: boolean) => void; turnOn: TurnOn }) {
  const has = groups.filter((g) => g[list].length || (list === "reads" ? g.offReads?.tools.length || g.offElsewhere : g.cantWrite.length));
  const shown = has.filter((g) => g.connected || g[list].some((t) => picked.includes(t.id)));
  const off = has.filter((g) => !shown.includes(g));
  return (
    <div className="jb-grps">
      {shown.map((g, k) => <ToolBox key={g.id} g={g} list={list} picked={picked} one={one} onPick={onPick} turnOn={turnOn} open={g[list].some((t) => picked.includes(t.id)) || (k === 0 && !picked.length)} />)}
      {!shown.length && <span className="jb-sub">No tool you’ve connected can {list === "reads" ? "read" : "do"} this yet.</span>}
      {off.length > 0 && <span className="jb-more">Not connected: {off.map((g) => g.name).join(", ")}. <Link href="/connections">Connect a tool</Link></span>}
    </div>
  );
}

/**
 * When a job starts (job starts slice 1, the approved mockup "When it starts"): by hand always; on chosen days at a time (the
 * business's time zone); and on one event a connected tool sends, with an optional least amount and what a start does while
 * a run is going. Saving the map turns them on.
 */
const WEEK = [["Mon", 1], ["Tue", 2], ["Wed", 3], ["Thu", 4], ["Fri", 5], ["Sat", 6], ["Sun", 0]] as const;
function StartSwitch({ on, label, flip }: { on: boolean; label: string; flip: () => void }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`js-sw${on ? " on" : ""}`} onClick={flip}><i /></button>;
}
/** A job's start link as the edit page read it (job starts slice 2): the address parts and whether the saved map has it on. */
export interface StartLinkView { base: string; org: string; startId: string | null; savedOn: boolean; madeAt: string | null; lastUsed: string | null }

function StartPicker({ value, onChange, events = [], jobId = null, link = null }: { value: JobStart; onChange: (s: JobStart) => void; events?: readonly EventChoice[]; jobId?: string | null; link?: StartLinkView | null }) {
  const sched = value.type === "schedule" ? value : null;
  const days = sched ? jobDaySet(sched.days) : [1, 2, 3, 4, 5];
  const time = sched?.time ?? "07:30";
  const extra = { ...(value.on ? { on: value.on } : {}), ...(value.link ? { link: true as const } : {}), ...((value.on || value.link) && value.busy === "skip" ? { busy: value.busy } : {}) };
  const set = (d: number[], t: string) => { const jd = jobDaysOf(d); onChange(jd ? { type: "schedule", days: jd, time: t, ...extra } : { ...BY_HAND, ...extra }); };
  const base = sched ? { type: "schedule" as const, days: sched.days, time: sched.time } : BY_HAND;
  // what the event, the link and busy say, rebuilt from the parts so a change to one keeps the others
  const build = (on: EventStart | null, lk: boolean, busy: WhenBusy) => onChange({ ...base, ...(on ? { on } : {}), ...(lk ? { link: true as const } : {}), ...((on || lk) && busy === "skip" ? { busy } : {}) });
  const setOn = (on: EventStart | null, busy: WhenBusy = value.busy ?? "wait") => build(on, !!value.link, busy);
  const setBusy = (busy: WhenBusy) => build(value.on ?? null, !!value.link, busy);
  // the owner's typed amount, kept as text while they type; the map holds the number
  const [minText, setMinText] = useState(value.on?.min ? String(value.on.min) : "");
  const [evOpen, setEvOpen] = useState(!!value.on);
  const cur = value.on ? events.find((e) => e.type === value.on!.event) : null;
  const firstReady = events.find((e) => e.listening) ?? events[0];
  const pick = (e: EventChoice) => setOn({ event: e.type, min: value.on?.min ?? null });
  const typeMin = (t: string) => { setMinText(t); const n = t.trim() === "" ? null : Number(t); if (value.on && (n === null || (Number.isFinite(n) && n >= 0))) setOn({ ...value.on, min: n || null }); };
  const busy = value.busy ?? "wait";
  return (
    <div className="js-card">
      <div className="js-row">
        <div className="js-what"><b>By hand</b><span>Always on: Start on the job’s page or the Overview.</span></div>
        <span className="js-chip">Always</span>
      </div>
      <div className="js-row col">
        <div className="js-top">
          <div className="js-what"><b>On a schedule</b><span>Days and a time, in the business’s time zone.</span></div>
          <StartSwitch on={!!sched} label="On a schedule" flip={() => (sched ? onChange({ ...BY_HAND, ...extra }) : set(days, time))} />
        </div>
        {sched && (
          <div className="jb-row wrap js-rise">
            <div className="jb-days" role="group" aria-label="Days">{WEEK.map(([n, d]) => <button key={d} type="button" aria-pressed={days.includes(d)} className={days.includes(d) ? "on" : ""} onClick={() => set(days.includes(d) ? days.filter((x) => x !== d) : [...days, d], time)}>{n}</button>)}</div>
            <span className="js-at">at</span>
            <input type="time" className="jb-in small" value={time} onChange={(e) => e.target.value && set(days, e.target.value)} aria-label="Time" />
          </div>
        )}
      </div>
      <div className="js-row col">
        <div className="js-top">
          <div className="js-what"><b>When something happens</b><span>A connected tool tells OPERATOR the moment it happens.</span></div>
          <StartSwitch on={evOpen} label="When something happens" flip={() => { if (evOpen) { setEvOpen(false); setOn(null); } else { setEvOpen(true); if (firstReady) pick(firstReady); } }} />
        </div>
        {evOpen && (
          <div className="js-rise js-evs">
            <div className="js-grid" role="radiogroup" aria-label="The event that starts it">
              {events.map((e) => {
                const on = value.on?.event === e.type;
                return (
                  <button key={e.type} type="button" role="radio" aria-checked={on} className={`js-ev${on ? " on" : ""}`} onClick={() => pick(e)}>
                    <span className="js-tool">{e.tool}</span><b>{e.name}</b>
                    <span className={`js-st${e.listening ? " ok" : ""}`}>{e.listening ? "Listening" : "Set up first"}</span>
                  </button>
                );
              })}
            </div>
            {cur && cur.listening && (
              <div className="js-evs">
                <div className="js-min">
                  <label htmlFor="js-min">Only when {cur.min}</label>
                  <span className="js-money"><span>$</span><input id="js-min" inputMode="decimal" value={minText} onChange={(e) => typeMin(e.target.value)} placeholder="0" /></span>
                  <span className="js-hint">Leave blank to start on every one.</span>
                </div>
                <div className="js-gets"><b>What the steps get:</b> {cur.gets} Written by code, marked as data. Never an email, phone or street address.</div>
              </div>
            )}
            {cur && !cur.listening && <div className="js-setup">{cur.tool} events need the signing secret pasted once on Live events. <Link href={cur.href}>Set up {cur.tool} events ›</Link></div>}
          </div>
        )}
      </div>
      <div className="js-row col">
        <div className="js-top">
          <div className="js-what"><b>From another app</b><span>A start link with its own token, for Zapier, Make, n8n or your own code.</span></div>
          <StartSwitch on={!!value.link} label="From another app" flip={() => build(value.on ?? null, !value.link, value.busy ?? "wait")} />
        </div>
        {value.link && <StartLinkBox jobId={jobId} link={link} />}
      </div>
      {(value.on || value.link) && (
        <div className="js-row col last">
          <b className="js-h">If it’s already running</b>
          <div className="jb-seg small" role="radiogroup" aria-label="If it’s already running">
            <button type="button" role="radio" aria-checked={busy === "wait"} className={busy === "wait" ? "on" : ""} onClick={() => setBusy("wait")}>Wait in line</button>
            <button type="button" role="radio" aria-checked={busy === "skip"} className={busy === "skip" ? "on" : ""} onClick={() => setBusy("skip")}>Skip it</button>
          </div>
          <span className="js-sub">{busy === "wait" ? `Each start waits its turn (up to ${START_CAPS.waiting} in line) and runs when the one before finishes.` : "A start that comes while a run is going is kept on Live events and marked Skipped."}</span>
          <span className="js-note">{value.link ? "Events and the start link start" : "Events start"} {START_CAPS.perHour} times an hour and {START_CAPS.perDay} a day, only while the business is on. Every action still waits at its own level.</span>
        </div>
      )}
      <span className="jb-sub js-sum">Starts: {startWords(value)}{sched || value.on || value.link ? ". A scheduled, event or app start runs for real, through the same checks as Start." : ""}</span>
    </div>
  );
}

/** Copies words, saying Copied for 2 seconds. */
function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  const copy = () => { if (!navigator.clipboard) return; navigator.clipboard.writeText(text).then(() => { setDone(true); window.setTimeout(() => setDone(false), 2000); }).catch(() => {}); };
  return <button type="button" className="jb-btn small js-copy" onClick={copy} aria-label={`${label}${done ? ", copied" : ""}`}>{done ? "Copied" : label}</button>;
}

/** From another app (job starts slice 2): the start address, the token (made by the owner, shown once), what to send and Send a test. */
function StartLinkBox({ jobId, link }: { jobId: string | null; link: StartLinkView | null }) {
  const [token, setToken] = useState<string | null>(null);
  const [startId, setStartId] = useState(link?.startId ?? null);
  const [said, setSaid] = useState<{ ok: boolean; text: string; href?: string } | null>(null);
  const [busy, go] = useTransition();
  if (!jobId || !link?.savedOn) return <div className="js-rise js-setup js-plain">Save the map first: its start address and token come once From another app is saved.</div>;
  const address = startId ? `${link.base}${startPath(link.org, jobId, startId)}` : null;
  const make = () => go(async () => { const r = await makeStartToken(jobId); if (r.ok && r.token) { setToken(r.token); setStartId(r.startId ?? startId); setSaid(null); } else setSaid({ ok: false, text: r.text }); });
  const test = () => go(async () => { const r = await sendStartTest(jobId); setSaid({ ok: r.ok, text: r.text, href: r.href }); });
  return (
    <div className="js-rise js-link">
      <div className="js-lf"><span className="jb-lab">Start address</span>
        {address ? <div className="js-lrow"><code className="js-code" title={address}>POST {address}</code><CopyButton text={address} /></div>
          : <span className="js-hint">The address comes with the first token.</span>}
      </div>
      <div className="js-lf"><span className="jb-lab">Token</span>
        {token ? (
          <div className="js-rise js-lf">
            <div className="js-lrow"><code className="js-code js-tok">{token}</code><CopyButton text={token} /></div>
            <span className="js-warn">Copy it now: you won’t see it again. Lost it? Make a new one, and the old one stops.</span>
          </div>
        ) : (
          <div className="js-lrow wrap"><button type="button" className="jb-btn small dark" disabled={busy} onClick={make}>{startId ? "Make a new token" : "Make a token"}</button>
            <span className="js-hint">{startId ? `A token was made ${link.madeAt ? new Date(link.madeAt).toLocaleDateString() : ""}${link.lastUsed ? `, last used ${new Date(link.lastUsed).toLocaleDateString()}` : ", not used yet"}. A new one stops the old one.` : "Shown once. OPERATOR keeps only its fingerprint."}</span></div>
        )}
      </div>
      <details className="js-send"><summary>What to send</summary>
        <pre className="js-pre">{exampleCurl(address ?? "[start address]")}</pre>
        A note (up to {LINK_CAPS.note.toLocaleString()} characters) and up to {LINK_CAPS.facts} named facts, all optional. They reach the steps as data, never as instructions. Answers 202 with the run’s link; send an Idempotency-Key header so a retry doesn’t start it twice.
      </details>
      <div className="js-lrow wrap"><button type="button" className="jb-btn small" disabled={busy} onClick={test}>{busy ? "Sending…" : "Send a test"}</button>
        <span className={`js-hint${said?.ok ? " ok" : said ? " bad" : ""}`}>{said ? said.text : "Starts a practice run with a sample request. It delivers nothing."} {said?.href && <Link href={said.href}>Open it ›</Link>}</span></div>
    </div>
  );
}

// A phone or small tablet (job pages on phone slice 2, decided 2026-12-15): the editor's steps become rows that open as a
// sheet. A computer keeps the full cards. Read from the browser; the server draws the computer's layout.
const NARROW = "(max-width: 860px)";
const onNarrow = (cb: () => void) => { const m = window.matchMedia(NARROW); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); };
function useNarrow() { return useSyncExternalStore(onNarrow, () => window.matchMedia(NARROW).matches, () => false); }

/** A step's reads on a phone (the mockup's board "A. Edit map"): chips you can take off, and Add a read, which opens a
 *  picker with a search, one line per tool, the connections you use open and the rest folded. The picker is drawn on the
 *  page itself (not inside the step's sheet, whose motion would hold it), so it keeps the page's colors. */
function ReadChips({ groups, picked, onPick, turnOn }: { groups: readonly ToolGroupView[]; picked: readonly string[]; onPick: (id: string, on: boolean) => void; turnOn: TurnOn }) {
  const [pick, setPick] = useState(false);
  const swipe = useSwipeDown<HTMLElement>({ onClose: () => setPick(false) });
  const [q, setQ] = useState("");
  const [shut, setShut] = useState<Record<string, boolean>>({});
  const all = groups.flatMap((g) => g.reads.map((t) => ({ t, g })));
  const words = q.trim().toLowerCase();
  const hit = (label: string, line: string) => !words || label.toLowerCase().includes(words) || line.toLowerCase().includes(words);
  const usable = groups.filter((g) => g.reads.length || g.offReads?.tools.length);
  const shown = usable.filter((g) => g.connected || g.reads.some((t) => picked.includes(t.id)));
  const off = usable.filter((g) => !shown.includes(g));
  return (
    <div className="jb-rds">
      {picked.map((id) => { const f = all.find((x) => x.t.id === id); const label = f?.t.label ?? id; return (
        <span key={id} className="jb-rdchip">{f?.g.mark ? <Mark m={f.g.mark} size="s" /> : null}<span>{label}</span><button type="button" aria-label={`Stop reading ${label}`} onClick={() => onPick(id, false)}>×</button></span>
      ); })}
      <button type="button" className="jb-rdadd" onClick={() => setPick(true)}>+ Add a read</button>
      {pick && createPortal(<>
        <button type="button" className="jb-rdscrim" aria-label="Close" onClick={() => setPick(false)} />
        <section ref={swipe} className="jb-rdpick" role="dialog" aria-label="Add a read">
          <div className="jb-rdhead"><button type="button" className="jc-x" aria-label="Back to the step" onClick={() => setPick(false)}>‹</button><b>Add a read</b><span>{picked.length} picked</span></div>
          <input className="jb-in" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search what it can read" aria-label="Search what it can read" />
          <div className="jb-rdlist">
            {shown.map((g, k) => {
              const rows = g.reads.filter((t) => hit(t.label, t.detail));
              const offRows = (g.offReads?.tools ?? []).filter((t) => hit(t.label, t.line));
              if (words && !rows.length && !offRows.length) return null;
              const n = g.reads.filter((t) => picked.includes(t.id)).length;
              const open = words ? true : shut[g.id] !== undefined ? !shut[g.id] : n > 0 || k === 0;
              return (
                <div key={g.id} className={`jb-rdgrp${open ? " open" : ""}`}>
                  <button type="button" className="jb-rdghead" aria-expanded={open} onClick={() => setShut((x) => ({ ...x, [g.id]: open }))}>
                    {g.mark ? <Mark m={g.mark} size="m" /> : null}<b>{g.name}</b><span>{n ? `${n} picked` : `${g.reads.length} ${g.reads.length === 1 ? "read" : "reads"}`}</span><span className="jc-chev" aria-hidden="true">⌄</span>
                  </button>
                  {open && <div className="jb-rdrows">
                    {rows.map((t) => (
                      <label key={t.id} className="jb-rdrow"><input type="checkbox" checked={picked.includes(t.id)} onChange={(e) => onPick(t.id, e.target.checked)} /><span><b>{t.label}{t.after ? <span className="jb-chip after">after it’s done</span> : null}</b><span>{t.detail}</span></span></label>
                    ))}
                    {offRows.map((t) => (
                      <div key={t.id} className="jb-rdrow off"><span><b>{t.label}</b><span>{t.line}</span></span><button type="button" className="jb-btn" onClick={async () => { const r = await turnOn(g, t); if (r.ok) onPick(t.id, true); }}>Turn on</button></div>
                    ))}
                  </div>}
                </div>
              );
            })}
            {!shown.length && <span className="jb-sub">No tool you’ve connected can read this yet.</span>}
            {off.length > 0 && <span className="jb-sub">Not connected: {off.map((g) => g.name).join(", ")}. <Link href="/connections">Connect a tool</Link></span>}
          </div>
          <button type="button" className="jb-btn dark jb-rddone" onClick={() => setPick(false)}>Done</button>
        </section>
      </>, document.querySelector(".dp.jb") ?? document.body)}
    </div>
  );
}

/**
 * The map inside New job's chat (decided 2026-12-14): the same editor without its page head or Save map (the chat's header
 * has it). `onMap` gets the map as the owner leaves it, so the next message and Save map use their hand edits; `fresh` marks
 * the steps the last reply added or changed; `focus` is a step to bring into view.
 */
export interface EditorEmbed { onMap: (map: unknown) => void; fresh: Readonly<Record<string, string>>; focus: { key: string; at: number } | null }

export function JobEditor({ id, title: t0, why: w0, department: d0 = "", budget: b0, steps: s0, menu, start: st0 = BY_HAND, banner, embed, desk = [], recap: r0 = null, recapNums = [], lastRun = null, kept = {}, coordinator: c0 = COORD_START, suggested = {}, link = null }: { kept?: Readonly<Record<string, readonly string[]>>;
  /** The start link (job starts slice 2), read on the edit page. */
  link?: StartLinkView | null;
  /** When a step gets stuck (jobs unblock slice 3): the coordinator setting, and new directions it suggested, by step key. */
  coordinator?: CoordSetting; suggested?: Readonly<Record<string, { directions: string; why: string }>>; id: string | null; title: string; why: string; department?: string; budget: number; steps: JobStep[]; menu: EditorMenu; start?: JobStart; banner?: { label: string; text: string; words?: string; left?: string[] }; embed?: EditorEmbed;
  /** This job's desk pictures with short signed links (picture references slice 2): a picture step ticks them, a video starts from one. */
  desk?: readonly DeskPick[];
  /** The job's recap layout and the numbers its last run had (run recaps slice 2): the Recap panel, saved with the map. */
  recap?: RecapLayout | null; recapNums?: readonly RecapNum[]; lastRun?: string | null }) {
  const router = useRouter();
  // a new model step starts on the business's thinking model (docs/thinking-model.md)
  const firstModel = menu.thinking ?? menu.models.find((m) => m.ready)?.id ?? menu.models[0]?.id ?? "";
  const firstPic = menu.pictures.find((m) => m.ready)?.id ?? menu.pictures[0]?.id ?? "";
  const firstVid = menu.videos.find((m) => m.ready)?.id ?? menu.videos[0]?.id ?? "";
  const [title, setTitle] = useState(t0);
  const [why, setWhy] = useState(w0);
  const [dept, setDept] = useState(d0);
  const [budget, setBudget] = useState(String(b0));
  const [when, setWhen] = useState<JobStart>(st0);
  const [recap, setRecap] = useState<RecapLayout | null>(r0);
  const [coord, setCoord] = useState<CoordSetting>(c0);
  const [steps, setSteps] = useState<Draft[]>(s0.length ? s0.map((s) => toDraft(s, firstModel, firstPic, firstVid)) : [blank(firstModel, firstPic, firstVid)]);
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);
  const put = (i: number, patch: Partial<Draft>) => setSteps((xs) => xs.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const keyOf = (d: Draft, i: number) => d.key ?? `new_${i}`;
  // the connections' tools; a server tool the owner turns on here becomes a read every step may pick, without a reload
  const [groups, setGroups] = useState(menu.groups);
  const turnOn: TurnOn = async (g, t) => {
    const r = await run(() => hostedToolUse(g.offReads?.server ?? "", t.name, true));
    if (r.ok) setGroups((gs) => gs.map((x) => (x.id !== g.id ? x : { ...x, reads: [...x.reads, { id: t.id, label: t.label, detail: t.line, connected: x.connected }], offReads: x.offReads ? { ...x.offReads, tools: x.offReads.tools.filter((o) => o.name !== t.name) } : null })));
    return r;
  };
  const move = (i: number, by: number) => setSteps((xs) => { const j = i + by; if (j < 0 || j >= xs.length) return xs; const c = [...xs]; [c[i], c[j]] = [c[j], c[i]]; return c; });
  // the map as it stands: new steps get their keys from code; "waits on" names steps above by their place until then
  const current = () => {
    const withKeys = steps.map((d, i) => ({ ...d, key: d.key ?? undefined, _k: keyOf(d, i) }));
    const keyMap = new Map(withKeys.map((d, i) => [d._k, d.key ?? `s${i + 1}`]));
    const mapped = withKeys.map((d, i) => ({ ...d, key: d.key ?? `s${i + 1}`, waitsOn: d.waitsOn.map((w) => keyMap.get(w) ?? w), from: keyMap.get(d.from) ?? d.from, a: d.a.startsWith("@") ? `@${keyMap.get(d.a.slice(1)) ?? d.a.slice(1)}` : d.a, b: d.b.startsWith("@") ? `@${keyMap.get(d.b.slice(1)) ?? d.b.slice(1)}` : d.b }));
    return { title, why, department: dept, budgetUsd: Number(budget), start: when, steps: mapped.map(fromDraft), recap, ...(embed ? {} : { coordinator: coord }) };
  };
  const phone = useNarrow();
  const rows = !!embed || phone;
  // each step's connection marks for its row (from the menu's connections, so a tool turned on here shows at once)
  const markBy = new Map(groups.flatMap((g) => [...g.reads, ...g.writes].map((t) => [t.id, g.mark] as const)));
  // a picture or video step shows its model's maker (OpenAI, Runway), the service it uses
  const makerOf = (d: Draft) => (d.kind === "picture" ? menu.pictures.find((m) => m.id === d.picModel)?.mark : d.kind === "video" ? menu.videos.find((m) => m.id === d.vidModel)?.mark : null) ?? null;
  const marksOf = (d: Draft) => { const mk = makerOf(d); return [...new Map([...d.tools, ...(d.kind === "action" && d.action ? [d.action] : [])].flatMap((t) => { const m = markBy.get(t); return m ? [[m.name, m] as const] : []; }).concat(mk ? [[mk.name, mk] as const] : [])).values()]; };
  const onMap = embed?.onMap;
  useEffect(() => { onMap?.(current()); });
  // inside New job's chat each step is a card that opens in place (on a phone, as a sheet from the bottom), as in the mockup
  const focus = embed?.focus ?? null;
  const at = (f: typeof focus) => (f ? steps.findIndex((d) => d.key === f.key) : -1);
  const [open, setOpen] = useState<number | null>(() => (at(focus) >= 0 ? at(focus) : null));
  const swipeStep = useSwipeDown<HTMLElement>({ onClose: () => setOpen(null), media: NARROW }); // the step's sheet on a phone
  const [seen, setSeen] = useState(focus);
  if (focus !== seen) { setSeen(focus); if (at(focus) >= 0) setOpen(at(focus)); }
  const [meta, setMeta] = useState(false);
  const [whenOpen, setWhenOpen] = useState(false);
  useEffect(() => { if (focus) document.getElementById(`jc-step-${focus.key}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [focus]);
  // Save map; Practice run (on a phone, the mockup) is the owner's tap on both: it saves the map, then starts a practice run
  // of it, which delivers nothing
  const save = (practice = false) => start(async () => {
    const r = await run(() => saveJobMap(id, current()));
    const jobId = r.ok && r.href ? r.href.split("/").pop() ?? "" : "";
    if (!practice || !jobId) { setToast(r); if (r.ok && r.href) router.push(r.href); return; }
    const p = await run(() => startJobRun(jobId, true));
    setToast(p.ok ? { ok: true, text: "Saved the map and started a practice run. Nothing is sent." } : p);
    router.push(p.ok && p.href ? p.href : `/jobs/${jobId}`);
  });
  const archive = () => start(async () => { if (!id) return; const r = await run(() => archiveJobMap(id)); setToast(r); if (r.ok && r.href) router.push(r.href); });
  const labels = Object.fromEntries(groups.flatMap((g) => [...g.reads, ...g.writes]).map((t) => [t.id, t.label]));
  const mates = menu.teammates ?? [];
  const numberSteps = (i: number) => steps.slice(0, i).map((d, k) => ({ d, k })).filter(({ d }) => d.kind === "code" || (d.kind === "you" && d.ask === "number"));
  return (
    <div className={embed ? "jb jc-ed" : "dp jb"}>
      {!embed && <>
        <nav aria-label="Breadcrumb" className="jb-crumb"><Link href="/jobs">Jobs</Link> / {id ? "Edit map" : <Link href="/jobs/new">New job</Link>}</nav>
        <div className="jb-head"><div className="jb-title"><h1>{id ? `Edit ${t0}` : "Map a job"}</h1><p>Each step: what goes in, who does it with which tool, what comes out, and when it’s done. A step only uses steps above it.</p></div></div>
      </>}
      {banner && <section className="jb-glass jb-hand tm-box" aria-label={banner.label}><span className="jb-lab tm-blue">{banner.label}</span><span>{banner.text}</span>{banner.words && <details className="lb-words"><summary>What you wrote</summary><p>{banner.words}</p></details>}</section>}
      {rows ? (
        <section className="jc-meta" aria-label="The job">
          {embed && <button type="button" className="jc-metaline" aria-expanded={meta} onClick={() => setMeta(!meta)}><span>When it starts: <b>{startWords(when)}</b></span><span>Budget <b>${Number.isFinite(Number(budget)) ? Number(budget).toFixed(2) : budget}</b></span><span className="jc-chev" aria-hidden="true">⌄</span></button>}
          <div className={`jc-mgrid jb-form${meta || !embed ? " open" : ""}`}>
            <label>Name<input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="Name this job" /></label>
            <label>When it starts<button type="button" className="jc-field" aria-expanded={whenOpen} onClick={() => setWhenOpen(!whenOpen)}>{startWords(when)}<span aria-hidden="true">⌄</span></button></label>
            <label>Budget a run<input value={budget} inputMode="decimal" onChange={(e) => setBudget(e.target.value)} aria-label={`Budget a run, dollars, at most ${JOBMAP_CAPS.budgetUsd.max}`} /></label>
            {whenOpen && <div className="jc-mwide jc-rise"><StartPicker value={when} onChange={setWhen} events={menu.events} jobId={id} link={link} /></div>}
            <details className="jc-mwide jc-more"><summary>Why and department</summary>
              {/* Safari won't lay out a <details> as flex, so the spacing lives on this box */}
              <div className="jc-morein">
        <label>Why (optional)<input value={why} maxLength={400} onChange={(e) => setWhy(e.target.value)} placeholder="Every product needs copy before launch" /></label>
        <label>Department (optional)<input value={dept} maxLength={DEPT_MAX} onChange={(e) => setDept(e.target.value)} placeholder="Marketing" /></label>
        {menu.departments.length > 0 && (
          <div className="jb-depts" role="group" aria-label="Departments you have">
            {menu.departments.map((n) => <button key={n} type="button" className={`jb-dpick${n.toLowerCase() === dept.trim().toLowerCase() ? " on" : ""}`} aria-pressed={n.toLowerCase() === dept.trim().toLowerCase()} onClick={() => setDept(n.toLowerCase() === dept.trim().toLowerCase() ? "" : n)}>{n}</button>)}
          </div>
        )}
              </div>
            </details>
          </div>
        </section>
      ) : (
      <section className="jb-glass jb-box jb-form">
        <label>Name<input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="Launch product pages" /></label>
        <label>Why (optional)<input value={why} maxLength={400} onChange={(e) => setWhy(e.target.value)} placeholder="Every product needs copy before launch" /></label>
        <label>Department (optional)<input value={dept} maxLength={DEPT_MAX} onChange={(e) => setDept(e.target.value)} placeholder="Marketing" /></label>
        {menu.departments.length > 0 && (
          <div className="jb-depts" role="group" aria-label="Departments you have">
            {menu.departments.map((n) => <button key={n} type="button" className={`jb-dpick${n.toLowerCase() === dept.trim().toLowerCase() ? " on" : ""}`} aria-pressed={n.toLowerCase() === dept.trim().toLowerCase()} onClick={() => setDept(n.toLowerCase() === dept.trim().toLowerCase() ? "" : n)}>{n}</button>)}
          </div>
        )}
        <label>Budget a run ($, at most {JOBMAP_CAPS.budgetUsd.max})<input value={budget} inputMode="decimal" onChange={(e) => setBudget(e.target.value)} /></label>
      </section>
      )}
      {!rows && (
        <section className="jb-glass js-box" aria-label="When it starts">
          <div className="js-head"><h2>When it starts</h2><span>Pick any that fit. Saving the map turns them on.</span></div>
          <StartPicker value={when} onChange={setWhen} events={menu.events} jobId={id} link={link} />
        </section>
      )}
      {!embed && <CoordPick value={coord} onChange={setCoord} models={menu.models} />}
      {(() => { const list = steps.map((d, i) => {
          const above = steps.slice(0, i).map((x, k) => ({ key: keyOf(x, k), n: k + 1, title: x.title || `Step ${k + 1}`, pics: givesPictures(fromDraft(x) as unknown as JobStep), words: givesWords(fromDraft(x) as unknown as JobStep), made: x.kind === "picture" ? x.count : 1, how: x.kind === "picture" ? "Made by a picture model" : x.kind === "you" && x.ask === "file" ? "Your upload, each run" : "The picture you pick" }));
          const nums = numberSteps(i);
          const inner = (<>
                <div className="jb-row wrap">
                  <input className="jb-in grow" value={d.title} maxLength={80} placeholder="Step name" onChange={(e) => put(i, { title: e.target.value })} aria-label={`Step ${i + 1} name`} />
                  <Select label="Who does it" style={{ width: 260 }} value={d.teammate ? "teammate" : d.kind} onChange={(v) => put(i, v === "teammate" ? (mates.length ? takeMate(mates.find((t) => t.id === d.teammate) ?? mates[0]) : {}) : { kind: v as JobStep["kind"], teammate: undefined, brief: "", ...(v === "compare" && (!d.modelB || d.modelB === d.model) ? { modelB: (menu.models.find((m) => m.id !== d.model && !m.id.startsWith("claude")) ?? menu.models.find((m) => m.id !== d.model))?.id ?? "" } : {}) })} options={mates.length || d.teammate ? [...DOERS, MATE] : DOERS} />
                  <button type="button" className="jb-btn ghost" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">↑</button>
                  <button type="button" className="jb-btn ghost" onClick={() => move(i, 1)} disabled={i === steps.length - 1} aria-label="Move down">↓</button>
                  <button type="button" className="jb-btn ghost" onClick={() => setSteps((xs) => xs.filter((_, k) => k !== i))} disabled={steps.length === 1}>Remove</button>
                </div>
                {above.length > 0 && d.kind !== "video" && d.kind !== "picture" && <fieldset className="jb-tools"><legend>Goes in: earlier steps it uses</legend>{above.map((x) => <label key={x.key} className="jb-tick"><input type="checkbox" checked={d.waitsOn.includes(x.key)} onChange={(e) => put(i, { waitsOn: e.target.checked ? [...d.waitsOn, x.key] : d.waitsOn.filter((w) => w !== x.key) })} />{x.n}. {x.title}<span className={`jb-chip ${x.pics ? "pic" : "grey"}`}>{x.pics ? "picture" : "text"}</span></label>)}</fieldset>}
                {d.teammate && (() => {
                  const t = mates.find((x) => x.id === d.teammate);
                  return <>
                    <div className="jb-lab2">Pick a teammate</div>
                    <div className="tm-picks" role="radiogroup" aria-label="Pick a teammate">
                      {mates.map((x) => <button key={x.id} type="button" role="radio" aria-checked={x.id === d.teammate} className={`tm-pick${x.id === d.teammate ? " on" : ""}`} onClick={() => put(i, takeMate(x))}><span className="tm-badge" aria-hidden="true">{initialsOf(x.name)}</span><span className="tm-who"><b>{x.name}</b><span>{x.kind === "action" ? `${labels[x.action ?? ""] ?? "Sends or saves"} · ` : ""}{x.words}</span></span></button>)}
                    </div>
                    <div className="jb-outbox"><b>{t?.name ?? "This teammate"} brings</b> its own instructions, model{t ? ` (${menu.models.find((m) => m.id === t.model)?.label ?? t.model})` : ""}, reads, lessons and record. <Link href={`/jobs/teammates/${d.teammate}`}>Change how it works on its page</Link></div>
                    <label>Tell it about this job (optional)<textarea value={d.brief} rows={2} maxLength={TEAMMATE.briefMax} onChange={(e) => put(i, { brief: e.target.value })} placeholder="Write one 40-word blurb for the product picked in step 1." /></label>
                  </>;
                })()}
                {(d.kind === "model" || d.kind === "action") && !d.teammate && <>
                  <div className="jb-lab2">{phone && !embed ? "Reads" : "What it reads, by tool"}</div>
                  {phone && !embed
                    ? <ReadChips groups={groups} turnOn={turnOn} picked={d.tools} onPick={(id, on) => put(i, { tools: on ? [...new Set([...d.tools, id])] : d.tools.filter((x) => x !== id) })} />
                    : <ToolPicker groups={groups} turnOn={turnOn} list="reads" picked={d.tools} onPick={(id, on) => put(i, { tools: on ? [...new Set([...d.tools, id])] : d.tools.filter((x) => x !== id) })} />}
                  {d.tools.includes(NOTION_REPORT) && <PageUnder d={d} def={menu.notionDefault} n={i} put={(p) => put(i, p)} />}
                  {(() => { const w = afterWords(d.tools, d.pageMode === "own" && d.pageLabel ? { id: d.pageLink, label: d.pageLabel } : menu.notionDefault); return w ? <div className="jb-after">{w}</div> : null; })()}
                  <div className="jb-fld"><span>Model</span><Select label="Model" value={d.model} onChange={(model) => put(i, { model })} options={menu.models.map((m) => ({ value: m.id, label: m.label, hint: m.ready ? undefined : "No key yet" }))} /></div>
                  <label>Tell the model<textarea value={d.instructions} rows={4} maxLength={4000} onChange={(e) => put(i, { instructions: e.target.value })} placeholder="Write each product’s description in the brand voice, from its facts. 60 to 90 words. No claim that isn’t in the facts." /></label>
                </>}
                {d.kind === "model" && (() => {
                  // files it reads (picture references slice 3): desk files and earlier steps that hand files on, at most READ_CAPS.perStep
                  const fileSteps = above.filter((x) => x.pics);
                  const deskOn = d.reads.filter((x) => !isDeskId(x) || desk.some((f) => f.id === x));
                  const gone = d.reads.length - deskOn.length;
                  if (!fileSteps.length && !desk.length && !gone) return null;
                  const tickRead = (r: string, on: boolean) => {
                    const reads = on ? [...d.reads.filter((x) => x !== r), r].slice(-READ_CAPS.perStep) : d.reads.filter((x) => x !== r);
                    // ticking an earlier step's files also waits on it; unticking leaves its words going in
                    put(i, { reads, waitsOn: on && !isDeskId(r) ? [...new Set([...d.waitsOn, r])] : d.waitsOn });
                  };
                  const kinds = [...deskOn.flatMap((x) => (isDeskId(x) ? [desk.find((f) => f.id === x)?.kind ?? "text"] : ["picture"]))];
                  const mm = menu.models.find((m) => m.id === d.model);
                  return <fieldset className="jb-looks"><legend>Reads files <span>· up to {READ_CAPS.perStep}</span></legend>
                    <div className="jb-looks-row">{fileSteps.map((x) => (
                      <label key={x.key} className={`jb-look${d.reads.includes(x.key) ? " on" : ""}`}>
                        <span className="jb-look-ic" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="2" /><path d="m21 17-5-5-9 8" /></svg></span>
                        <span className="jb-look-t"><b>{x.n}. {x.title}</b><span>{x.how}</span></span>
                        <input type="checkbox" checked={d.reads.includes(x.key)} onChange={(e) => tickRead(x.key, e.target.checked)} />
                      </label>
                    ))}{desk.map((f) => (
                      <label key={f.id} className={`jb-look${d.reads.includes(f.id) ? " on" : ""}`}>
                        <span className="jb-look-ic jd-lookthumb" aria-hidden="true">{f.kind === "picture" && f.url
                          ? (
                            // eslint-disable-next-line @next/next/no-img-element -- a short signed link to a private picture, not a static asset
                            <img src={f.url} alt="" />
                          )
                          : <b className="jd-lookbadge">{f.badge}</b>}</span>
                        <span className="jb-look-t"><b>Desk · {f.name}</b><span>Kept on this job’s desk</span></span>
                        <input type="checkbox" checked={d.reads.includes(f.id)} onChange={(e) => tickRead(f.id, e.target.checked)} />
                      </label>
                    ))}</div>
                    {gone > 0 && <span className="jb-looks-note">{gone === 1 ? "A desk file it read was taken off." : `${gone} desk files it read were taken off.`} Save to drop {gone === 1 ? "it" : "them"}, or the run stops before it starts.</span>}
                    {deskOn.length > 0 && <span className={`jb-looks-note${readsFiles(d.model) || !kinds.some((k) => k !== "text") ? " sees" : ""}`}>{readsNote(d.model, mm?.label ?? d.model, kinds)}</span>}
                  </fieldset>;
                })()}
                {d.kind === "action" && !d.teammate && <>
                  <div className="jb-lab2">What it does (one write, an approval card)</div>
                  <ToolPicker groups={groups} turnOn={turnOn} list="writes" one picked={d.action ? [d.action] : []} onPick={(id) => put(i, { action: id })} />
                </>}
                {d.kind === "compare" && (() => {
                  const side = (k: "model" | "modelB", label: string) => {
                    const m = menu.models.find((x) => x.id === d[k]);
                    return <div className="jb-fld"><span>{label}{m && !m.ready && m.needs ? <span className="jb-chip warn">{m.needs}</span> : null}</span><Select label={label} value={d[k]} onChange={(v) => put(i, { [k]: v })} options={menu.models.map((x) => ({ value: x.id, label: x.label, hint: x.ready ? undefined : x.needs ?? "No key yet" }))} /></div>;
                  };
                  return <>
                    <div className="jb-cgrid">{side("model", "Model A")}{side("modelB", "Model B")}</div>
                    {d.model && d.model === d.modelB && <span className="jb-chip warn">Pick two different models</span>}
                    <label>Tell both models<textarea value={d.instructions} rows={3} maxLength={4000} onChange={(e) => put(i, { instructions: e.target.value })} placeholder="Write a caption under 125 characters for the people in step 2. Only facts from the product’s page." /></label>
                    <div className="jb-cmp-note">Both write it. You pick the better one, and the next step gets your pick. OPERATOR keeps score: after {COMPARE_CAPS.picks} picks it tells you which model wins and offers to drop the other.</div>
                  </>;
                })()}
                {d.kind === "picture" && (() => {
                  const pm = menu.pictures.find((m) => m.id === d.picModel);
                  const im = imageModel(d.picModel);
                  const deskPics = desk.filter((f) => f.kind === "picture");
                  const deskOn = d.desk.filter((x) => deskPics.some((f) => f.id === x));
                  const picsIn = above.some((x) => x.pics && d.waitsOn.includes(x.key)) || deskOn.length > 0;
                  const pics = above.filter((x) => x.pics), texts = above.filter((x) => !x.pics);
                  const tick = (key: string, on: boolean) => put(i, { waitsOn: on ? [...d.waitsOn, key] : d.waitsOn.filter((w) => w !== key) });
                  // desk pictures (picture references slice 2): at most FILE_CAPS.refs, kept across runs until taken off
                  const tickDesk = (fid: string, on: boolean) => put(i, { desk: on ? [...d.desk.filter((x) => x !== fid), fid].slice(-FILE_CAPS.refs) : d.desk.filter((x) => x !== fid) });
                  const gone = d.desk.length - deskOn.length;
                  return <>
                    {(pics.length > 0 || deskPics.length > 0 || gone > 0) && <fieldset className="jb-looks"><legend>Looks at <span>· up to {FILE_CAPS.refs} pictures</span></legend>
                      <div className="jb-looks-row">{pics.map((x) => (
                        <label key={x.key} className={`jb-look${d.waitsOn.includes(x.key) ? " on" : ""}`}>
                          <span className="jb-look-ic" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="2" /><path d="m21 17-5-5-9 8" /></svg></span>
                          <span className="jb-look-t"><b>{x.n}. {x.title}</b><span>{x.how}</span></span>
                          <input type="checkbox" checked={d.waitsOn.includes(x.key)} onChange={(e) => tick(x.key, e.target.checked)} />
                        </label>
                      ))}{deskPics.map((f) => (
                        <label key={f.id} className={`jb-look${d.desk.includes(f.id) ? " on" : ""}`}>
                          <span className="jb-look-ic jd-lookthumb" aria-hidden="true">{f.url && (
                            // eslint-disable-next-line @next/next/no-img-element -- a short signed link to a private picture, not a static asset
                            <img src={f.url} alt="" />
                          )}</span>
                          <span className="jb-look-t"><b>Desk · {f.name}</b><span>Kept on this job’s desk</span></span>
                          <input type="checkbox" checked={d.desk.includes(f.id)} onChange={(e) => tickDesk(f.id, e.target.checked)} />
                        </label>
                      ))}</div>
                      {gone > 0 && <span className="jb-looks-note">{gone === 1 ? "A desk picture it looked at was taken off." : `${gone} desk pictures it looked at were taken off.`} Save to drop {gone === 1 ? "it" : "them"}, or the run stops before it starts.</span>}
                      {picsIn && im && <span className={`jb-looks-note${takesPictures(im) ? " sees" : ""}`}>{takesPictures(im) ? `${im.label} on your OpenAI key sees these pictures. Other picture models get their names only.` : `${im.label} gets these pictures’ names only. GPT Image 2.5 Flare on your own OpenAI key sees them.`}</span>}
                    </fieldset>}
                    {texts.length > 0 && <fieldset className="jb-tools"><legend>Words from earlier steps</legend>{texts.map((x) => <label key={x.key} className="jb-tick"><input type="checkbox" checked={d.waitsOn.includes(x.key)} onChange={(e) => tick(x.key, e.target.checked)} />{x.n}. {x.title}</label>)}</fieldset>}
                    <div className="jb-pgrid">
                      <div className="jb-fld"><span>Picture model</span><Select label="Picture model" value={d.picModel} onChange={(picModel) => put(i, { picModel })} options={menu.pictures.map((m) => ({ value: m.id, label: m.label, hint: m.ready ? m.maker : m.needs }))} /></div>
                      <div className="jb-fld"><span>Shape</span><Select label="Shape" value={d.size} onChange={(v) => put(i, { size: v as ImageSize })} options={PICTURE_SIZES.map((z) => ({ value: z, label: SIZE_LABEL[z] }))} /></div>
                      <div className="jb-fld"><span>How many</span><Select label="How many" value={String(d.count)} onChange={(v) => put(i, { count: Number(v) })} options={Array.from({ length: FILE_CAPS.pictures }, (_, k) => ({ value: String(k + 1), label: String(k + 1) }))} /></div>
                    </div>
                    {pm && !pm.ready && <span className="jb-chip warn">{pm.needs}</span>}
                    <label>Tell the model<textarea value={d.instructions} rows={3} maxLength={1500} onChange={(e) => put(i, { instructions: e.target.value })} placeholder="Put the product from step 1 on a kitchen counter in morning light. No words in the picture." /></label>
                  </>;
                })()}
                {d.kind === "video" && (() => {
                  const vm = menu.videos.find((m) => m.id === d.vidModel);
                  const pics = above.filter((x) => x.pics);
                  return <>
                    <div className="jb-fld"><span>Starts from</span><Select label="Starts from" value={d.from} onChange={(from) => put(i, { from, waitsOn: from && !from.startsWith(DESK_FROM) ? [from] : [] })} options={[{ value: "", label: "An earlier step or a desk picture" }, ...pics.map((x) => ({ value: x.key, label: `${x.n}. ${x.title}`, hint: "picture" })), ...desk.filter((f) => f.kind === "picture").map((f) => ({ value: `${DESK_FROM}${f.id}`, label: `Desk · ${f.name}`, hint: "desk picture" }))]} /></div>
                    {!pics.length && !desk.some((f) => f.kind === "picture") && <span className="jb-sub">Add a step above that makes or takes a picture first: a picture model, an upload, or a pick.</span>}
                    <div className="jb-vgrid">
                      <div className="jb-fld"><span>Video model</span><Select label="Video model" value={d.vidModel} onChange={(vidModel) => put(i, { vidModel })} options={menu.videos.map((m) => ({ value: m.id, label: m.label, hint: m.ready ? undefined : m.needs }))} /></div>
                      <div className="jb-fld"><span>Length</span><Select label="Length" value={String(d.seconds)} onChange={(v) => put(i, { seconds: Number(v) as VideoSeconds })} options={VIDEO_SECONDS.map((n) => ({ value: String(n), label: `${n} seconds` }))} /></div>
                    </div>
                    {vm && !vm.ready && <span className="jb-chip warn">{vm.needs}</span>}
                    <label>Tell the model<textarea value={d.instructions} rows={2} maxLength={1000} onChange={(e) => put(i, { instructions: e.target.value })} placeholder="Slow push in on the product, steam rising from the cup beside it." /></label>
                  </>;
                })()}
                {d.kind === "claude" && (() => {
                  const tasks = menu.tasks ?? [];
                  const t = tasks.find((x) => x.id === d.task);
                  return <>
                    {tasks.length
                      ? <div className="jb-fld"><span>Claude task{t && !t.ready ? <span className="jb-chip warn">Needs a new token</span> : null}</span><Select label="Claude task" value={d.task} onChange={(task) => put(i, { task })} options={[{ value: "", label: "Pick a Claude task" }, ...tasks.map((x) => ({ value: x.id, label: x.name, hint: x.ready ? "Connected" : "Paused or no token: fix it on Connections" }))]} /></div>
                      : <div className="jb-outbox">You have no Claude tasks yet. <Link href={TASKS_HREF}>Add one on Connections, Claude tasks</Link>, then pick it here.</div>}
                    <label>Tell the task<textarea value={d.instructions} rows={4} maxLength={4000} onChange={(e) => put(i, { instructions: e.target.value })} placeholder="Look through the Meta Ad Library for ads from small brands like ours that have run for 6 weeks or more. List the 5 best, one a line." /></label>
                    <div className="jb-cmp-note">OPERATOR starts the task in Claude with these words and what the steps it uses handed on, then waits up to {CLAUDE_WAIT_HOURS} hours for its result. It runs on your Claude plan with its own connectors, outside OPERATOR&apos;s approval cards, and costs this job nothing. A practice run never starts it.</div>
                  </>;
                })()}
                {d.kind === "code" && (() => {
                  const opts: SelectOption[] = [{ value: "", label: "A number I type", icon: "pencil" }, ...nums.map(({ d: x, k }) => ({ value: `@${keyOf(x, k)}`, label: `Step ${k + 1}: ${x.title || "untitled"}`, icon: "calculator" }))];
                  const pick = (v: string, set: (s: string) => void, label: string) => (
                    <span className="jb-row"><Select label={label} value={v.startsWith("@") ? v : ""} onChange={set} options={opts} />{!v.startsWith("@") && <input className="jb-in small" value={v} inputMode="decimal" onChange={(e) => set(e.target.value)} aria-label={`${label} number`} />}</span>
                  );
                  return <div className="jb-row wrap">{pick(d.a, (a) => put(i, { a, waitsOn: [...new Set([...d.waitsOn, ...(a.startsWith("@") ? [a.slice(1)] : [])])] }), "First")}
                    <Select label="Calculation" value={d.op} onChange={(v) => put(i, { op: v as CalcOp })} options={CALC_OPS.map((o) => ({ value: o, label: CALC_WORDS[o] }))} />
                    {pick(d.b, (b) => put(i, { b, waitsOn: [...new Set([...d.waitsOn, ...(b.startsWith("@") ? [b.slice(1)] : [])])] }), "Second")}
                    <input className="jb-in small" value={d.unit} maxLength={20} placeholder="unit" onChange={(e) => put(i, { unit: e.target.value })} aria-label="Unit" /></div>;
                })()}
                {d.kind === "you" && <>
                  <div className="jb-fld"><span>You</span><Select label="What you do" value={d.ask} onChange={(v) => put(i, { ask: v as Ask })} options={ASKS.map((a) => ({ value: a, label: ASK_WORDS[a], hint: ASK_HINTS[a] }))} /></div>
                  {d.ask === "choose" && <div className="jb-fld"><span>Pick from</span><Select label="Pick from" value={d.from} onChange={(from) => put(i, { from, waitsOn: [...new Set([...d.waitsOn, from])] })} options={[{ value: "", label: "An earlier step with pictures" }, ...above.filter((x) => x.pics).map((x) => ({ value: x.key, label: `${x.n}. ${x.title}` }))]} /></div>}
                  {d.ask === "pick" && (() => {
                    // mockup "pick steps with real options": the job's own lines at run time, or choices typed here
                    const words = above.filter((x) => x.words);
                    const setFrom = (on: boolean) => put(i, on
                      ? { pickFrom: true, ...(d.from || !words.length ? {} : { from: words[words.length - 1].key, waitsOn: [...new Set([...d.waitsOn, words[words.length - 1].key])] }) }
                      : { pickFrom: false });
                    const src = above.find((x) => x.key === d.from);
                    return <>
                      <div className="jb-fld"><span>Choices</span>
                        <div className="jb-seg halves" role="radiogroup" aria-label="Where the choices come from">
                          <button type="button" role="radio" aria-checked={d.pickFrom} className={d.pickFrom ? "on" : ""} onClick={() => setFrom(true)}>From an earlier step</button>
                          <button type="button" role="radio" aria-checked={!d.pickFrom} className={!d.pickFrom ? "on" : ""} onClick={() => setFrom(false)}>Typed here</button>
                        </div>
                      </div>
                      {d.pickFrom
                        ? <>
                          <div className="jb-fld"><span>Pick from</span><Select label="Pick from" value={d.from} onChange={(from) => put(i, { from, waitsOn: [...new Set([...d.waitsOn, from])] })} options={[{ value: "", label: words.length ? "An earlier step that writes" : "No step above writes words yet" }, ...words.map((x) => ({ value: x.key, label: `${x.n}. ${x.title}` }))]} /></div>
                          {src && <div className="jb-outbox">Each line step {src.n} hands on becomes a choice, up to {PICK_FROM.choices}. You’re sent the real ones when the job runs.</div>}
                        </>
                        : <label>Choices, one a line<textarea value={d.options} rows={3} onChange={(e) => put(i, { options: e.target.value })} /><span className="jb-sub">For choices that are the same every run, like yes or no.</span></label>}
                    </>;
                  })()}
                  {d.ask === "number" && <label>Unit<input value={d.unit} maxLength={20} onChange={(e) => put(i, { unit: e.target.value })} placeholder="bags" /></label>}
                </>}
                <div className="jb-lab2">Comes out</div>
                {d.kind === "model"
                  ? <div className="jb-seg" role="radiogroup" aria-label="Comes out">{SHAPES.map((x) => <button key={x} type="button" role="radio" aria-checked={d.shape === x} className={d.shape === x ? "on" : ""} onClick={() => put(i, { shape: x })}>{SHAPE_WORDS[x]}</button>)}</div>
                  : null}
                {d.kind === "picture"
                  ? <div className="jb-row wrap"><span className="jb-chip ink">{d.count} {d.count === 1 ? "picture" : "pictures"}</span><span className="jb-sub">{pictureCostWords(d.picModel, d.size, d.count, (() => { const im = imageModel(d.picModel); return im && takesPictures(im) ? Math.min(FILE_CAPS.refs, d.desk.length + steps.slice(0, i).reduce((n, x, k) => n + (d.waitsOn.includes(keyOf(x, k)) && givesPictures(fromDraft(x) as unknown as JobStep) ? (x.kind === "picture" ? x.count : 1) : 0), 0)) : 0; })())}</span></div>
                  : d.kind === "video"
                  ? <div className="jb-row wrap"><span className="jb-chip ink">1 video</span><span className="jb-sub">{videoCostWords(d.vidModel, d.seconds)}</span></div>
                  : <div className="jb-outbox">{outWords(fromDraft(d) as unknown as JobStep, labels)}</div>}
                {d.kind === "model" && (
                  <label className="jb-check"><input type="checkbox" checked={d.check} onChange={(e) => put(i, { check: e.target.checked })} />
                    <span><b>Check it first</b><span className="jb-sub">Its words wait for your OK before the next step uses them. Off: it runs on its own.</span></span></label>
                )}
                {(d.kind === "model" || d.kind === "action") && (() => {
                  // If something's missing (jobs unblock slice 2, the approved mockup's step editor setting)
                  const m = missingOf({ kind: d.kind, missing: d.missing || undefined });
                  const lines = (kept[keyOf(d, i)] ?? []).filter((l) => !d.instructions.includes(l));
                  const sug = suggested[keyOf(d, i)];
                  const better = sug && sug.directions.trim() !== d.instructions.trim() ? sug : null;
                  return (<>
                    <div className="jb-lab2">If something’s missing</div>
                    <div className="jb-seg" role="radiogroup" aria-label="If something’s missing">{(["carry", "ask"] as const).map((x) => <button key={x} type="button" role="radio" aria-checked={m === x} className={m === x ? "on" : ""} onClick={() => put(i, { missing: x })}>{MISSING_WORDS[x]}</button>)}</div>
                    <span className="jb-sub">{m === "carry" ? "The step finishes Done, with gaps, says what’s missing, and the job moves on." : "The step stops and asks you whether to carry on without it."} Model steps start on Carry on; tool steps on Stop and ask me.</span>
                    {lines.length > 0 && <div className="jb-kept"><span className="jb-lab2">From your answers</span>{lines.map((l) => (
                      <div key={l} className="jb-row wrap"><span className="jb-sub jb-keptl">“{l}”</span><button type="button" className="jb-btn" onClick={() => put(i, { instructions: `${d.instructions.trimEnd()}\n${l}`.trim() })}>Add to directions</button></div>
                    ))}<span className="jb-sub">It goes into the map when you save.</span></div>}
                    {better && <div className="jb-kept jb-coord"><span className="jb-lab2">The coordinator suggests (its words)</span>
                      <span className="jb-sub">{better.why}</span>
                      <span className="jb-sub jb-keptl">“{better.directions}”</span>
                      <div className="jb-row wrap"><button type="button" className="jb-btn dark" onClick={() => put(i, { instructions: better.directions })}>Use this</button><span className="jb-sub">It replaces this step’s directions when you save.</span></div></div>}
                  </>);
                })()}
                {d.kind !== "code" && d.kind !== "picture" && d.kind !== "video" && d.kind !== "compare" && d.kind !== "claude" && !(d.kind === "you" && (d.ask === "file" || d.ask === "choose")) && <label>Done when{d.kind === "action" ? " (optional)" : ""}<input value={d.doneWhen} maxLength={300} onChange={(e) => put(i, { doneWhen: e.target.value })} placeholder={d.kind === "action" ? ACTION_DONE : d.kind === "you" ? "You’ve ticked it" : "Every product has a draft of 60 to 90 words"} /></label>}
          </>);
          if (!rows) return (
            <div key={i} className="jb-step" id={`step-${i + 1}`}>
              <div className="jb-rail"><span className="jb-n wait">{i + 1}</span>{i < steps.length - 1 && <span className="jb-line" />}</div>
              <div className="jb-glass jb-card jb-form">{inner}</div>
            </div>
          );
          const st = fromDraft(d) as unknown as JobStep;
          const tag = d.key ? embed?.fresh[d.key] : undefined;
          const ms = embed ? [] : marksOf(d);
          const on = open === i;
          return (
            <li key={i} id={d.key ? `jc-step-${d.key}` : undefined} className={`jc-es${tag ? " fresh jc-flash" : ""}${on ? " open" : ""}`}>
              <button type="button" className="jc-eshead" aria-expanded={on} onClick={() => setOpen(on ? null : i)}>
                <span className={`jc-n w-${whoOf(st)}`}>{i + 1}</span>
                <span className="jc-st"><b>{d.title || `Step ${i + 1}`}</b><span>{stepSub(st, labels)}</span></span>
                {tag && <span className="jc-tag">{tag}</span>}
                {ms.length > 0 && <span className="jb-fmarks">{ms.slice(0, 3).map((m) => <Mark key={m.name} m={m} size="m" />)}</span>}
                <span className="jc-chev" aria-hidden="true">⌄</span>
              </button>
              {on && <>
                <button type="button" className="jc-scrim" aria-label="Close the step" onClick={() => setOpen(null)} />
                <section ref={swipeStep} className="jc-esbody jb-form" aria-label={`Edit step ${i + 1}`}>
                  <div className="jc-sheethead"><span className="jc-grip" aria-hidden="true" /><span className={`jc-n w-${whoOf(st)}`}>{i + 1}</span><b>{embed ? `Step ${i + 1}` : `Step ${i + 1} of ${steps.length}`}</b>
                    {!embed && <><button type="button" className="jc-x" onClick={() => { move(i, -1); setOpen(i - 1); }} disabled={i === 0} aria-label="Move up">↑</button><button type="button" className="jc-x" onClick={() => { move(i, 1); setOpen(i + 1); }} disabled={i === steps.length - 1} aria-label="Move down">↓</button></>}
                    <button type="button" className="jc-x" aria-label="Close" onClick={() => setOpen(null)}>×</button></div>
                  {inner}
                  {embed
                    ? <button type="button" className="jb-btn dark jc-done" onClick={() => setOpen(null)}>Done</button>
                    : <div className="jb-sheetfoot"><button type="button" className="jb-btn ghost jb-red" onClick={() => { setSteps((xs) => xs.filter((_, k) => k !== i)); setOpen(null); }} disabled={steps.length === 1}>Remove step</button><button type="button" className="jb-btn dark" onClick={() => setOpen(null)}>Done</button></div>}
                </section>
              </>}
            </li>
          );
        });
        return rows ? <ol className={`jc-esl${embed ? "" : " jb-psteps"}`} aria-label="Steps">{list}</ol> : <section className="jb-steps">{list}</section>; })()}
      {!embed && id && (rows
        ? <details className="jb-glass rc-pdet"><summary>Recap: what a run shows</summary><RecapPanel steps={current().steps as unknown as JobStep[]} layout={recap} onChange={setRecap} nums={recapNums} lastRun={lastRun} /></details>
        : <RecapPanel steps={current().steps as unknown as JobStep[]} layout={recap} onChange={setRecap} nums={recapNums} lastRun={lastRun} />)}
      {banner?.left && banner.left.length > 0 && <section className="lb-left" aria-label="Left out of the draft"><b>Left out of the draft</b>{banner.left.map((l, i) => <span key={i}>{l}</span>)}</section>}
      {rows && <button type="button" className="jc-add" onClick={() => { setSteps((xs) => [...xs, { ...blank(firstModel, firstPic), waitsOn: xs.length ? [keyOf(xs[xs.length - 1], xs.length - 1)] : [] }]); setOpen(steps.length); }} disabled={steps.length >= JOBMAP_CAPS.steps}>+ Add a step</button>}
      {embed && <div className="jc-legend" aria-label="Colors"><span><i className="w-ai" /> AI does it</span><span><i className="w-check" /> AI drafts, you check</span><span><i className="w-you" /> You do it</span><span><i className="w-code" /> Code works it out</span></div>}
      {!rows && <div className="jb-row wrap">
        <button type="button" className="jb-btn" onClick={() => setSteps((xs) => [...xs, { ...blank(firstModel, firstPic), waitsOn: xs.length ? [keyOf(xs[xs.length - 1], xs.length - 1)] : [] }])} disabled={steps.length >= JOBMAP_CAPS.steps}>+ Add a step</button>
        <span className="jb-grow" />
        {id && <button type="button" className="jb-btn ghost" onClick={archive} disabled={busy}>Archive job</button>}
        <button type="button" className="jb-btn dark tall" onClick={() => save()} disabled={busy}>{busy ? "Saving…" : "Save map"}</button>
      </div>}
      {!embed && phone && id && <button type="button" className="jb-btn ghost jb-arch" onClick={archive} disabled={busy}>Archive job</button>}
      {!embed && <p className="jb-sub">Saving gives each model, picture and tool step its own doer with only the tools you ticked. A tool action always starts at Ask me: an approval card you tap.</p>}
      {!embed && phone && <div className="jb-runfoot phone-only"><button type="button" className="jb-btn tall" onClick={() => save(true)} disabled={busy}>Practice run</button><button type="button" className="jb-btn dark tall" onClick={() => save()} disabled={busy}>{busy ? "Saving…" : "Save map"}</button></div>}
      <Toast t={toast} onDone={() => setToast(null)} />
    </div>
  );
}

// ---- Movement on a running job (step editor slice): while a run goes and the page is visible, ask /live/job every
// PULSE_MS what its working steps are doing (a GET, so it never waits in the line of the person's own taps, docs/speed.md
// rule 18). The lines show under those steps; the page is drawn again, through the refresh gate, only when a step's state changed.
const PulseCtx = createContext<Record<string, string>>({});
export function JobPulse({ runId, sig, children }: { runId: string; sig: string; children: ReactNode }) {
  const router = useRouter();
  const [lines, setLines] = useState<Record<string, string>>({});
  useEffect(() => {
    let dead = false, busy = false;
    const gone = pagePoller();
    const tick = async () => {
      if (dead || busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const res = await fetch(`/live/job?run=${encodeURIComponent(runId)}`, { cache: "no-store" });
        if (!res.ok) return;
        const p = ((await res.json()) as { pulse?: { sig: string; going: boolean; lines: Record<string, string> } | null }).pulse;
        if (dead || !p) return;
        setLines(p.lines);
        if (p.sig !== sig || !p.going) {
          dead = true;
          askRefresh(() => router.refresh()); // refresh-ok: a job step changed state, seen by the pulse poll
        }
      } catch { /* offline or signed out: try again on the next tick */ } finally { busy = false; }
    };
    void tick();
    const h = setInterval(tick, PULSE_MS);
    return () => { dead = true; gone(); clearInterval(h); };
  }, [runId, sig, router]);
  return <PulseCtx.Provider value={lines}>{children}</PulseCtx.Provider>;
}
/** The live line under a working step: what it is doing now, in code's words. */
export function PulseLine({ stepKey }: { stepKey: string }) {
  const line = useContext(PulseCtx)[stepKey];
  return <span className="jb-pulse" aria-live="polite"><i aria-hidden="true" />{line ?? "Working"}</span>;
}

/**
 * When a step gets stuck (jobs unblock slice 3, mockup "OPERATOR job coordinator", Edit map): the coordinator on, with its
 * model, or Stop and show me. Saved with the map, owner only.
 */
function CoordPick({ value, onChange, models }: { value: CoordSetting; onChange: (v: CoordSetting) => void; models: EditorMenu["models"] }) {
  const opts: SelectOption[] = [{ value: "", label: "The cheapest model of each step’s own maker" }, ...models.filter((m) => m.ready || m.id === value.model).map((m) => ({ value: m.id, label: m.label }))];
  return (
    <section className="jb-glass jb-box jb-form" aria-label="When a step gets stuck">
      <div className="jb-lab2">When a step gets stuck</div>
      <span className="jb-sub">Used only when OPERATOR can’t name the fix itself.</span>
      <div className="jb-seg" role="radiogroup" aria-label="When a step gets stuck">
        <button type="button" role="radio" aria-checked={value.on} className={value.on ? "on" : ""} onClick={() => onChange({ ...value, on: true })}>Let the coordinator try</button>
        <button type="button" role="radio" aria-checked={!value.on} className={!value.on ? "on" : ""} onClick={() => onChange({ ...value, on: false })}>Stop and show me</button>
      </div>
      {value.on ? <>
        <span className="jb-sub">It reads the stuck step once, with no tools, and tries again with a note, carries on, asks you, suggests new directions or stops. At most {COORD_CAPS.perStepRun} looks a step and {COORD_CAPS.perRun} a run, ${COORD_CAPS.turnUsd.toFixed(2)} each, inside this job’s budget.</span>
        <Select label="Coordinator model" value={value.model ?? ""} onChange={(v) => onChange({ ...value, model: v || null })} options={opts} />
      </> : <span className="jb-sub">The step stops with what it said, and you decide.</span>}
    </section>
  );
}
