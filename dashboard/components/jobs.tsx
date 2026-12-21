// Jobs (docs/job-maps.md, slice 1): the Jobs home and a job's live map, ported from the approved mockup
// (Jobs mockup, boards "Jobs home", "A job's live map" and "Practice run"). Server components; the taps are in jobsClient.tsx.
import Link from "next/link";
import type { ReactNode } from "react";
import type { JobRow, RunRow, StepHandoff, StepRow } from "@/core/jobmaps";
import { LEVEL_WORDS, TRUST } from "@/core/trust-rules";
import { ASK_WORDS, givesPictures, moneyWords, CALC_WORDS, RUN_WORDS, byDept, STATE_WORDS, inWords, startWords, outWords, pickChoices, runStateOf, waitsWords, type JobStep, type RunState, type StepState } from "@/core/jobmap-rules";
import { jobFileFor } from "@/core/job-catalog-rules";
import { OPERATOR_VERSION } from "@/core/version";
import { AnswerStep, CheckStep, ClampWhy, ClearLine, ComparePick, CompareCard, ExportJob, JobPulse, MarkTiles, PulseLine, RetryStep, AskBox, PauseRun, FeedComposer, StartRun, StepFold, StepLevel, StepOffer, StopRun, TopRunMenu, type FoldHead } from "./jobsClient";
import { Mark } from "./mark";
import type { MarkData } from "@/core/connection-marks";
import { stepMarks, type StepMarks } from "@/dashboard/step-marks";
import { BLOCK_WHO, CHECK_CLEAN, FIX_WORDS, SENT_BACK, TASKS_HREF, blockOf, pulseKey, type BlockFix, type checkClean } from "@/core/jobmap-rules";
import { BUSY, UNSTICK_CAPS, busyWaits } from "@/core/unstick-why";
import { jobLine, overviewOf, type ReadyStep, type ThenNow } from "@/core/overview-rules";
import { JobMeta, OverviewMap } from "./overview";
import { InClaude } from "./inClaude";
import type { FileView } from "@/core/job-files";
import type { DeskView } from "@/core/job-desk";
import { DESK_CAPS, deskBadge, deskFromWords, deskRoomWords, isDeskId } from "@/core/job-desk-rules";
import { DeskUpload, JobTabs, PutOnDesk, TakeOff } from "@/dashboard/components/jobDesk";
import { imageModel } from "@/core/image-rules";
import { sizeWords } from "@/core/job-file-rules";
import { videoModel } from "@/core/video-rules";
import { draftsOf, scoreWords, shortName, type Score } from "@/core/compare-rules";
import { RunRecap } from "@/dashboard/components/recap";
import type { Recap, RecapCard } from "@/core/recap-rules";
import { RecapLine, RecapThumb } from "@/dashboard/components/recapThumb";
import { changeCounts, changesLine, type ChangeTone, type StepChange } from "@/core/step-changes-rules";
import { MOVE_WORDS, readAgain, type StepCoord } from "@/core/coordinator-rules";
import { NOTE_CAPS, checklistOf, feedOf, firstTab, liveLine, needsLine, noteTargets, pausedWords, type FeedCall } from "@/core/run-feed-rules";
import { FeedCards, RunAsks, RunFeed, type FeedView } from "@/dashboard/components/runFeed";
import { FEED_TALK_CAPS, askLeftWords, askSuggestions, type RunAsk } from "@/core/run-ask-rules";
import type { ApprovalItem } from "@/dashboard/data";

const money = moneyWords;
const when = (iso: string, tz: string) => new Date(iso).toLocaleString("en-US", { timeZone: tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** The state a run shows: its own row's (done, stopped), else worked out from its steps. */
const TALK_ICON = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /></svg>;

export function runShows(run: RunRow | null, steps: readonly StepRow[]): RunState | "new" {
  if (!run) return "new";
  if (run.state === "stopped") return "stopped";
  if (run.state === "done") return "done";
  return runStateOf({ title: "", why: "", budgetUsd: run.budget_usd, steps: run.steps }, steps.map((s) => ({ key: s.key, idx: s.idx, state: s.state, value: s.value })));
}
const CHIP: Readonly<Record<RunState | "new", { label: string; cls: string }>> = {
  new: { label: "Not started", cls: "grey" }, running: { label: RUN_WORDS.running, cls: "blue" }, yours: { label: RUN_WORDS.yours, cls: "you" },
  blocked: { label: RUN_WORDS.blocked, cls: "red" }, done: { label: RUN_WORDS.done, cls: "green" }, stopped: { label: RUN_WORDS.stopped, cls: "grey" },
};
const DOT: Readonly<Record<StepState, string>> = { waiting: "todo", queued: "now", doing: "now", holding: "you", yours: "you", blocked: "block", done: "done" };

/** cards: each job's last run's recap as a row, by run id (run recaps slice 3); only ended runs have one. */
export function JobsHome({ jobs, runs, steps, tz, owner, approver = false, now: nowMs = 0, me = "", waiting = new Map(), missing, view, more, cards = {} }: { jobs: JobRow[]; runs: Map<string, RunRow>; steps: Map<string, StepRow[]>; tz: string; owner: boolean; /** may start runs: Run on a job started by hand */ approver?: boolean; /** the page's clock, for when each job last ran */ now?: number; /** the member looking ("by you") */ me?: string; /** starts waiting in line per job */ waiting?: ReadonlyMap<string, number>; missing?: string; view: "map" | "list"; more?: { allow: ReadonlySet<string>; time: ThenNow; ready: ReadyStep[] }; cards?: Readonly<Record<string, RecapCard>> }) {
  const recaps = Object.fromEntries(jobs.flatMap((j) => { const r = runs.get(j.id); return r && cards[r.id] ? [[j.id, cards[r.id]]] : []; }));
  const waits = jobs.flatMap((j) => {
    const run = runs.get(j.id);
    if (!run || run.state !== "running") return [];
    // a Claude task step holding is the session's to finish, not the owner's (decided 2026-12-14)
    return (steps.get(run.id) ?? []).filter((s) => s.state === "yours" || s.state === "blocked" || (s.state === "holding" && run.steps.find((x) => x.key === s.key)?.kind !== "claude")).map((s) => {
      const st = run.steps.find((x) => x.key === s.key);
      const kind = s.state === "blocked" ? "Fix" : s.state === "holding" ? "You approve" : st?.kind === "you" ? ASK_WORDS[st.ask] : st?.kind === "model" ? "Check it" : "You decide";
      return { id: s.id, what: st?.title ?? s.key, where: `${j.title}${run.practice ? " · practice run" : ""} · step ${s.idx + 1} of ${run.steps.length}`, kind, go: s.state === "blocked" ? "Fix" : s.state === "holding" ? "Review" : "Open", href: `/jobs/${j.id}?run=${run.id}`, red: s.state === "blocked" };
    });
  });
  const groups = byDept(jobs);
  return (
    <div className={`dp jb ov-page ${view}`}>
      <div className="jb-head">
        <div className="jb-title"><h1>Overview</h1><p>{view === "map" ? "Every job is a bundle of steps. Each square is one step, grouped by department." : "Every job you’ve mapped, the step it’s on, and what’s waiting on you."}</p></div>
        <ViewSwitch view={view} where="head" />
        {owner && <Link href="/jobs/new" className="jb-btn dark ov-new">New job</Link>}
        {/* on a phone the list's New job is the round + at the end of the Map / List row (decided 2026-12-14) */}
        {owner && view === "list" && <NewJobPlus />}
      </div>
      {missing && <p className="jb-note">{missing}</p>}
      {!jobs.length && !missing && <div className="jb-glass jb-empty"><b>No jobs yet.</b><span>Map one job you do by hand: each step, what goes in, who does it, what comes out and when it’s done. Then try a practice run: nothing is sent.</span>{owner && <Link href="/jobs/new" className="jb-btn dark">New job</Link>}</div>}
      {view === "map" && jobs.length > 0 && <OverviewMap ov={overviewOf(jobs, runs, steps, more?.allow, { now: nowMs, tz, me }, approver, waiting)} time={more?.time ?? null} ready={more?.ready ?? []} owner={owner} viewSwitch={<ViewSwitch view="map" where="bar" />} newJob={owner ? <NewJobPlus /> : null} marks={overviewMarks(jobs, runs)} recaps={recaps} />}
      {view === "list" && waits.length > 0 && (
        <section className="jb-glass jb-waits" aria-label="Waiting on you">
          <div className="jb-row"><b>Waiting on you</b><span className="jb-chip you">{waits.length}</span><span className="jb-sub">Each one holds a job until you do it.</span></div>
          {waits.map((w) => (
            <div key={w.id} className="jb-wait">
              <span className="jb-dot" style={{ background: w.red ? "#E5484D" : "#F26B4E" }} />
              <div className="jb-grow"><b>{w.what}</b><span>{w.where}</span></div>
              <span className="jb-chip grey">{w.kind}</span>
              <Link href={w.href} className="jb-btn">{w.go}</Link>
            </div>
          ))}
        </section>
      )}
      {view === "list" && jobs.length > 0 && <section aria-label="All jobs" className="jb-list">
        <div className="jb-row"><b>All jobs</b><span className="jb-sub">Each dot is a step. Filled means done, ringed means it’s yours.</span></div>
        {groups.map((g) => (
          <div key={g.name ?? ""} className="jb-group" role="group" aria-label={g.name ?? "Jobs"}>
            {g.name !== null || groups.length > 1 ? <h2 className="jb-dept">{g.name ?? "No department"}<span>{g.jobs.length}</span></h2> : null}
        {g.jobs.map((j) => {
          const run = runs.get(j.id) ?? null;
          const rows = run ? steps.get(run.id) ?? [] : [];
          const shows = runShows(run, rows);
          const at = rows.find((r) => r.state === "yours" || r.state === "blocked" || r.state === "doing" || r.state === "queued" || r.state === "holding");
          const atStep = at && run ? run.steps.find((s) => s.key === at.key) : null;
          const now = !run ? "Map ready · try a practice run first"
            : shows === "done" ? `Done ${run.ended_at ? when(run.ended_at, tz) : ""}`
            : shows === "stopped" ? "Stopped"
            : at && atStep ? `${run.practice ? "Practice run · " : ""}Step ${at.idx + 1} of ${run.steps.length}: ${atStep.title} · ${STATE_WORDS[at.state].toLowerCase()}` : "Running";
          const chip = run?.practice && shows !== "done" && shows !== "stopped" ? { label: "Practice", cls: "blue" } : CHIP[shows];
          const line = jobLine(j, run, { now: nowMs, tz, me }, approver, waiting.get(j.id) ?? 0);
          return (
            <div key={j.id} className="jb-glass jb-job">
              {/* the whole row opens the job; the line's run link and Run sit above that (decided 2026-12-19) */}
              <div className="jb-name"><Link href={`/jobs/${j.id}`} className="jb-cover"><b>{j.title}</b></Link><JobMeta line={line} className="jb-meta-line" /></div>
              <div className="jb-grow jb-col">
                <div className="jb-dots">{(run ? run.steps : j.steps).map((s) => { const r = rows.find((x) => x.key === s.key); return <i key={s.key} className={`jb-d ${r ? DOT[r.state] : "todo"}`} />; })}</div>
                <span className="jb-now">{now}</span>
                {recaps[j.id] && <RecapLine card={recaps[j.id]} size="s" />}
              </div>
              <span className="jb-handed">{j.steps.filter((s) => s.kind === "you").length} of {j.steps.length} steps are yours</span>
              <span className={`jb-chip ${chip.cls}`}>{chip.label}</span>
              {line.canRun && <span className="jb-run-up"><StartRun jobId={j.id} practice={false} stay={{ title: j.title }} /></span>}
            </div>
          );
        })}
          </div>
        ))}
      </section>}
    </div>
  );
}

const DOER_CHIP: Readonly<Record<JobStep["kind"], string>> = { model: "blue", action: "green", code: "grey", you: "you", picture: "blue", compare: "blue", video: "blue", claude: "claude" };
function doerWords(s: JobStep, models: Readonly<Record<string, string>>, tools: Readonly<Record<string, string>>, tasks: Readonly<Record<string, string>> = {}): string {
  if (s.kind === "model") return `Model · ${models[s.model] ?? s.model}`;
  if (s.kind === "action") return tools[s.action] ?? s.action;
  if (s.kind === "code") return "Code";
  if (s.kind === "picture") return `Pictures · ${imageModel(s.model)?.label ?? s.model}`;
  if (s.kind === "video") return `Video · ${videoModel(s.model)?.label ?? s.model}`;
  if (s.kind === "compare") return `Compare · ${shortName(models[s.model] ?? s.model)} and ${shortName(models[s.modelB] ?? s.modelB)}`;
  if (s.kind === "claude") return `Claude task · ${tasks[s.task] ?? "not on Connections"}`;
  return ASK_WORDS[s.ask];
}
/** Who decides a step that isn't a tool step (slice 3): yours, checked first, or on its own. */
const levelWords = (s: JobStep) => (s.kind === "you" ? "Yours" : s.kind === "compare" ? "You pick" : s.kind === "model" && s.check ? "Check it first" : "Runs on its own");
/** Each Overview square's connections, by "<job id>/<step key>", for the saved map and its run's (decided 2026-12-15). */
function overviewMarks(jobs: readonly { id: string; steps: JobStep[] }[], runs: ReadonlyMap<string, { steps: JobStep[] }>) {
  const out: Record<string, MarkData[]> = {};
  for (const j of jobs) for (const s of [...j.steps, ...(runs.get(j.id)?.steps ?? [])]) out[`${j.id}/${s.key}`] ??= stepMarks(s).tools;
  return out;
}
const NO_MARKS: StepMarks = { tools: [], byTool: {}, model: null };
/** The short "who" on a phone row: the model's short name, You, Code, or the Claude task (decided 2026-12-15). */
function whoShort(s: JobStep, models: Readonly<Record<string, string>>, tasks: Readonly<Record<string, string>>, mates: Readonly<Record<string, string>>): string {
  const mate = (s.kind === "model" || s.kind === "action") && s.teammate && mates[s.teammate] ? ` by ${mates[s.teammate]}` : "";
  if (s.kind === "model" || s.kind === "action") return (shortName(models[s.model] ?? s.model) || "A model") + mate;
  if (s.kind === "you") return "You";
  if (s.kind === "code") return "Code";
  if (s.kind === "picture") return imageModel(s.model)?.label ?? s.model;
  if (s.kind === "video") return videoModel(s.model)?.label ?? s.model;
  if (s.kind === "compare") return `${shortName(models[s.model] ?? s.model)} and ${shortName(models[s.modelB] ?? s.modelB)}`;
  return tasks[s.task] ?? "Claude task";
}
function doneWords(s: JobStep): string {
  if (s.doneWhen) return s.doneWhen;
  if (s.kind === "you") return s.ask === "file" ? "your file is uploaded and checked" : s.ask === "choose" ? "you pick one" : "you mark it";
  if (s.kind === "code") return "the number is worked out (in code)";
  return "—";
}
function calcWords(s: Extract<JobStep, { kind: "code" }>, titles: ReadonlyMap<string, string>) {
  const side = (o: typeof s.a) => ("value" in o ? String(o.value) : `“${titles.get(o.step) ?? o.step}”`);
  return `${side(s.a)} ${CALC_WORDS[s.op]} ${side(s.b)}`;
}

export function JobPage({ job, runs, run, steps, tz, canAct, owner, models, tools, missing, handoffs = {}, checks = {}, undoMinutes = 10, mates = {}, files = {}, scores = {}, tasks = {}, inClaude = {}, marks = {}, desk, onDesk, recap = null, runCards = {}, changes = {}, coords = {}, feedCalls = {}, feedCards = {}, notesOk = false, asks = [], asksOk = false, line = [], started = null }: {
  /** Run feed slice 2: whether notes and Pause can be saved (its migration is applied). */
  notesOk?: boolean;
  /** questions asked about this run (run feed slice 3); asksOk is false until its migration is applied */
  asks?: readonly RunAsk[]; asksOk?: boolean;
  /** Job starts slice 1: the starts waiting in line for this job, and the card of what started this run. */
  line?: readonly { id: string; label: string }[]; started?: { rows: { k: string; v: string }[]; note: string | null } | null;
  /** The run feed (run feed slice 1): each step run's tool calls by agent run id, and the run's approval cards by action id. */
  feedCalls?: Readonly<Record<string, readonly FeedCall[]>>;
  feedCards?: Readonly<Record<string, ApprovalItem>>;
  /** What each tool step changed, by step key (changes list, decided 2026-12-17): its cards as they stand and what wasn't made. */
  changes?: Readonly<Record<string, readonly StepChange[]>>;
  /** The coordinator's looks at each step of this run (jobs unblock slice 3), by step key. */
  coords?: Readonly<Record<string, StepCoord>>;
  job: JobRow; runs: RunRow[]; run: RunRow | null; steps: StepRow[]; tz: string; canAct: boolean; owner: boolean;
  models: Readonly<Record<string, string>>; tools: Readonly<Record<string, string>>; missing?: string;
  /** Each tool step's level and OPERATOR's suggestion, by step key (slice 3). */
  handoffs?: Readonly<Record<string, StepHandoff>>;
  /** Each ended run's recap as a row, by run id (run recaps slice 3). */
  runCards?: Readonly<Record<string, RecapCard>>;
  /** Each checked writing step's record of Looks good, by step key (slice 3). */
  checks?: Readonly<Record<string, ReturnType<typeof checkClean>>>;
  undoMinutes?: number;
  /** Teammate names by doer id (slice 3b), for the "by Copywriter" chip. */
  mates?: Readonly<Record<string, string>>;
  /** The run's pictures and files by step key, with short signed links (jobs slice 5a). */
  files?: Readonly<Record<string, readonly FileView[]>>;
  /** Each compare step's score from the person's picks, by step key (jobs slice 5b). */
  scores?: Readonly<Record<string, Score>>;
  /** Claude task names by id, and this run's Claude sessions by step key (decided 2026-12-14). */
  tasks?: Readonly<Record<string, string>>;
  inClaude?: Readonly<Record<string, { url: string; firedAt: string; finishedAt: string | null }>>;
  /** Each step's connection marks and its model's mark, by step key, from code profiles (decided 2026-12-15). */
  marks?: Readonly<Record<string, StepMarks>>;
  /** The job's desk with short signed links (picture references slice 2), or why it can't be read; left out, no desk shows. */
  desk?: { files: readonly DeskView[] } | { missing: string };
  /** What of this run is on the desk already: its files by id, and the steps whose words were kept (with the file's name). */
  onDesk?: { files: readonly string[]; words: Readonly<Record<string, string>> };
  /** A finished run's recap (run recaps slice 1), made in code from its steps; null while it runs or before a run. */
  recap?: Recap | null;
}) {
  const map = run ? run.steps : job.steps;
  const deskFiles = desk && "files" in desk ? desk.files : [];
  const deskName = new Map(deskFiles.map((f) => [f.id, f.name]));
  // Put on desk shows only for the owner, on a run, once the desk is set up (picture references slice 2)
  const putting = owner && !!run && !!desk && "files" in desk ? { jobId: job.id, runId: run.id, on: new Set(onDesk?.files ?? []) } : null;
  const titles = new Map(map.map((s) => [s.key, s.title]));
  const shows = runShows(run, steps);
  const going = run?.state === "running";
  // Pause after this step (run feed slice 2): the run shows Pausing while steps still work, then Paused
  const paused = going && !!run?.pause_after;
  const chip = paused ? { label: pausedWords(steps), cls: "grey" } : run?.practice && going ? { label: "Practice run", cls: "blue" } : CHIP[shows];
  const mapForWords = { title: job.title, why: job.why ?? "", budgetUsd: job.budget_usd, steps: map };
  // OPERATOR's suggestions (slice 3): only words and a button; nothing moves until a person taps
  const offers = job.steps.filter((s) => s.kind === "action" && handoffs[s.key]?.offer);
  const checkOff = job.steps.filter((s) => s.kind === "model" && s.check && checks[s.key]?.suggest);
  // the step a phone opens first (decided 2026-12-15): one that needs you or is stuck, else the one running, else none
  const openKey = (steps.find((x) => x.state === "yours" || x.state === "holding" || x.state === "blocked") ?? steps.find((x) => x.state === "doing" || x.state === "queued"))?.key ?? null;
  const uses = [...new Map(map.flatMap((s) => (marks[s.key] ?? NO_MARKS).tools).map((m) => [m.name, m])).values()];
  // what a step needs from a person (run feed slice 1, decided 2026-12-18): the same widgets and actions in the Steps list
  // and inline in the feed, so a choice made in either is the same tap; in the feed a card waiting to be approved shows inline
  const choice = (s: JobStep, r: StepRow | null, i: number, where: "steps" | "feed"): ReactNode => {
    const st: StepState | null = r?.state ?? null;
    const mine = st === "yours";
    return (
      <>
        {st === "holding" && s.kind !== "claude" && (where === "feed" && r ? <FeedCards items={r.action_ids.flatMap((id) => (feedCards[id] ? [feedCards[id]] : []))} canAct={canAct} /> : <div className="jb-inner"><span>Its approval card is in your Inbox. The job moves on once it’s approved and applied.</span><Link href="/inbox" className="jb-btn">Open the Inbox</Link></div>)}
        {st === "blocked" && r && <BlockBox jobId={job.id} stepId={r.id} why={r.why} kind={s.kind} canAct={canAct && going} owner={owner} />}
        {mine && r?.ask && !r.ask.answer && (s.kind === "model" || s.kind === "action") && (canAct
          ? <AskBox jobId={job.id} stepId={r.id} n={i + 1} question={r.ask.question} options={r.ask.options} why={r.ask.why} from={r.ask.from} owner={owner} />
          : <span className="jb-sub">Waiting on an approver to answer: {r.ask.question}</span>)}
        {mine && r && !r.ask && s.kind === "model" && (canAct ? <CheckStep jobId={job.id} stepId={r.id} output={r.output ?? ""} note={r.why?.startsWith(SENT_BACK) ? r.why.slice(r.why.indexOf("Their note: ") + 12) : null} /> : <span className="jb-sub">Waiting on an approver to check it.</span>)}
        {mine && r && s.kind === "compare" && (canAct
          ? <ComparePick jobId={job.id} stepId={r.id} drafts={draftsOf(r.previews).map((d) => ({ side: d.side, label: models[d.model] ?? d.model, text: d.text }))} score={scores[s.key]?.picks ? scoreWords(scores[s.key], (id) => models[id] ?? id) : null} note={r.why?.startsWith(SENT_BACK) ? r.why.slice(r.why.indexOf("Their note: ") + 12) : null} />
          : <span className="jb-sub">Waiting on an approver to pick one.</span>)}
        {mine && r && s.kind === "you" && (canAct ? <AnswerStep jobId={job.id} stepId={r.id} ask={s.ask} options={pickChoices(s, steps)} from={s.ask === "pick" && s.from ? `${map.findIndex((x) => x.key === s.from) + 1}, ${titles.get(s.from) ?? ""}` : null} unit={s.unit} title={s.title} pictures={s.ask === "choose" && s.from ? (files[s.from] ?? []).filter((f) => f.kind === "picture").map((f) => ({ id: f.id, name: f.name, url: f.url })) : []} /> : <span className="jb-sub">Waiting on an approver.</span>)}
      </>
    );
  };
  const stepsList = (
        <section id="steps" aria-label="Steps" className={`jb-steps${going ? " live" : ""}`}>
          <div className="jb-shead"><span>Steps</span>{uses.length > 0 && <span className="jb-uses">Uses {uses.map((m) => <Mark key={m.name} m={m} size="s" />)}</span>}</div>
          <div className="jb-slist">
          {map.map((s, i) => {
            const r = steps.find((x) => x.key === s.key) ?? null;
            const st: StepState | null = r?.state ?? null;
            const mine = st === "yours";
            const cls = st === "done" ? "done" : mine || st === "holding" ? "you" : st === "blocked" ? "block" : st === "doing" || st === "queued" ? "now" : "wait";
            const sm = marks[s.key] ?? NO_MARKS;
            const lvl = s.kind === "action" ? (handoffs[s.key] && handoffs[s.key].level !== "draft" ? "Allow" : "Ask me") : s.kind === "code" ? "Worked out in code" : levelWords(s);
            const asks = s.kind === "you" || s.kind === "compare" || (s.kind === "action" && lvl === "Ask me") || (s.kind === "model" && !!s.check);
            const stWords = st ? (st === "waiting" ? waitsWords(mapForWords, s) : st === "holding" && s.kind === "claude" ? "In Claude" : STATE_WORDS[st]) : null;
            const ins = s.kind === "code" ? [] : s.waitsOn.map((k) => ({ k, n: map.findIndex((x) => x.key === k) + 1 })).filter((x) => x.n > 0);
            const reads = s.kind === "model" || s.kind === "action" ? s.tools : [];
            // the phone row (job pages on phone, decided 2026-12-15): number, name, the model's mark, who and level, the
            // connections it uses, and a chevron; a tap opens what it reads, hands on and when it's done. Drawn in the
            // browser from plain data.
            const head: FoldHead = { n: i + 1, cls, title: s.title, model: sm.model, you: s.kind === "you", who: whoShort(s, models, tasks, mates), level: stWords ?? lvl, levelCls: stWords ? cls : asks ? "you" : "", marks: sm.tools.slice(0, 3) };
            return (
              <StepFold key={s.key} id={`step-${s.key}`} open={s.key === openKey} card={`jb-glass jb-card ${cls}`} head={head}
                rail={<div className="jb-rail"><span className={`jb-n ${cls}`}>{i + 1}</span>{i < map.length - 1 && <span className={`jb-line${st === "done" ? " done" : ""}`} />}</div>}>
                  <div className="jb-fbody">
                  <div className="jb-row wrap jb-drow">
                    <b className="jb-st">{s.title}</b>
                    {sm.tools.length > 0 && <MarkTiles marks={sm.tools} className="jb-dmarks" />}
                    <span className={`jb-chip ${DOER_CHIP[s.kind]}`}>{doerWords(s, models, tools, tasks)}</span>
                    {(s.kind === "model" || s.kind === "action") && s.teammate && mates[s.teammate] && <Link href={`/team/${s.teammate}`} className="jb-chip mate">by {mates[s.teammate]}</Link>}
                    {s.kind === "action" && handoffs[s.key]
                      ? <StepLevel jobId={job.id} stepKey={s.key} allow={handoffs[s.key].level !== "draft"} owner={owner} canAct={canAct} undoMinutes={undoMinutes} />
                      : s.kind === "action" ? <span className="jb-chip grey">Ask me</span>
                      : s.kind !== "code" && <span className={`jb-chip ${s.kind === "model" && s.check ? "you" : "grey"}`}>{levelWords(s)}</span>}
                    <span className="jb-grow" />
                    <span className={`jb-state ${cls}`}>{st ? (st === "waiting" ? waitsWords(mapForWords, s) : st === "holding" && s.kind === "claude" ? "In Claude" : STATE_WORDS[st]) : waitsWords(mapForWords, s)}</span>
                  </div>
                  <div className="jb-io">
                    <span><span className="jb-sub">Goes in · </span>{s.kind === "code" ? calcWords(s, titles) : inWords(mapForWords, s, tools).join(" · ") || s.goesIn || "Nothing: it starts the job"}</span>
                    <span><span className="jb-sub">Comes out · </span>{outWords(s, tools)}</span>
                  </div>
                  <div className="jb-fgrid">
                    <span className="jb-fk">Reads</span>
                    <span className="jb-fv jb-rchips">
                      {ins.map((x) => <span key={x.k} className="jb-rchip"><i>{x.n}</i>Step {x.n}</span>)}
                      {reads.map((id) => <span key={id} className="jb-rchip">{sm.byTool[id] ? <Mark m={sm.byTool[id]!} size="s" /> : null}{tools[id] ?? id}</span>)}
                      {s.kind === "code" ? <span>{calcWords(s, titles)}</span> : !ins.length && !reads.length ? <span className="jb-sub">{s.goesIn || "Nothing: it starts the job"}</span> : null}
                    </span>
                    <span className="jb-fk">Hands on</span><span className="jb-fv">{outWords(s, tools)}</span>
                    <span className="jb-fk">Done when</span><span className={`jb-fv${st === "done" ? " ok" : ""}`}>{st === "done" ? "✓ " : ""}{doneWords(s)}</span>
                    {s.kind === "action" && handoffs[s.key] && <><span className="jb-fk">Level</span><span className="jb-fv"><StepLevel jobId={job.id} stepKey={s.key} allow={handoffs[s.key].level !== "draft"} owner={owner} canAct={canAct} undoMinutes={undoMinutes} /></span></>}
                  </div>
                  {r?.note && <span className="jb-sub">Your note to this step{st === "waiting" ? " (it gets it when it starts)" : ""}: “{r.note.text}”</span>}
                  {going && (st === "doing" || st === "queued") && <PulseLine stepKey={s.key} />}
                  {going && st === "queued" && r?.why?.startsWith(BUSY) && <div className="jb-inner"><span className="jb-chip grey">{BLOCK_WHO.us}</span><span>The browser was busy (too many open at once). Waiting, then trying again by itself. Try {busyWaits(r.why)} of {UNSTICK_CAPS.busyWaits}.</span></div>}
                  <span className={`jb-done ${st === "done" ? "ok" : ""}`}>{st === "done" ? "✓ " : ""}Done when: {doneWords(s)}</span>
                  {r?.output && st !== "yours" && (
                    <details className="jb-out" open={!recap && st === "done" && r.output.length < 600}>
                      <summary>{s.kind === "model" || s.kind === "action" ? "What it handed on (the model’s words)" : s.kind === "claude" ? (run?.practice ? "Result" : "What it handed on (the Claude session’s words)") : s.kind === "compare" ? `What it handed on (your pick${r.value === 2 ? ", B" : r.value === 1 ? ", A" : ""})` : "Result"}</summary>
                      <p>{r.output}</p>
                    </details>
                  )}
                  {(s.kind === "picture" || (s.kind === "video" && s.fromDesk) || (s.kind === "model" && s.reads?.length)) && (() => {
                    // what it looks at: earlier steps' pictures and desk pictures (picture references slice 2); what a model step
                    // reads: the files it was given (slice 3)
                    const keys = s.kind === "picture" ? s.waitsOn : s.kind === "model" ? (s.reads ?? []).filter((k) => !isDeskId(k)) : [];
                    const steps_ = keys.flatMap((k) => { const n = map.findIndex((x) => x.key === k); return n >= 0 && givesPictures(map[n]) ? [`${n + 1}. ${map[n].title}`] : []; });
                    const ids = s.kind === "picture" ? s.desk ?? [] : s.kind === "model" ? (s.reads ?? []).filter(isDeskId) : s.fromDesk ? [s.fromDesk] : [];
                    const fromDesk = ids.map((id) => `Desk · ${deskName.get(id) ?? "a file that's gone"}`);
                    const all = [...steps_, ...fromDesk];
                    const word = s.kind === "video" ? "Starts from" : s.kind === "model" ? (st === "done" ? "Read" : "Reads") : st === "done" ? "Looked at" : "Looks at";
                    return all.length ? <span className="jb-sub jd-looked">{word}: {all.join(" · ")}</span> : null;
                  })()}
                  {files[s.key]?.length ? <StepFiles files={files[s.key]} put={putting} /> : null}
                  {putting && st === "done" && r?.output && (s.kind === "model" || s.kind === "compare" || s.kind === "claude" || (s.kind === "you" && s.ask === "text")) && (
                    <div className="jd-wordsput"><PutOnDesk jobId={job.id} runId={putting.runId} stepKey={s.key} on={!!onDesk?.words[s.key]} as={onDesk?.words[s.key]} /></div>
                  )}
                  {mine && s.kind === "you" && s.ask !== "choose" && (() => {
                    // your step gets what the steps before handed on, ready to download (mockup: "picture and caption ready")
                    const ins = s.waitsOn.flatMap((k) => files[k] ?? []);
                    return ins.length ? <div className="jb-inner"><span className="jb-lab">Ready to download</span><StepFiles files={ins} /></div> : null;
                  })()}
                  {s.kind === "action" && run?.practice && r?.previews?.some((p) => !p.refused) ? (() => {
                    const pv = r.previews!.filter((p) => !p.refused);
                    return (
                      <div className="jb-inner">
                        <span className="jb-lab">Preview · would have been {pv.length === 1 ? "1 card" : `${pv.length} cards`}, nothing was sent</span>
                        {pv.map((p, k) => <div key={k} className="jb-prev"><b>{p.title}</b>{p.lines.map((l, m) => <span key={m}>{l}</span>)}</div>)}
                      </div>
                    );
                  })() : null}
                  {s.kind === "action" && changes[s.key]?.length ? <StepChanges rows={changes[s.key]} tz={tz} /> : null}
                  {s.kind === "claude" && inClaude[s.key] && (st === "holding" || st === "done" || st === "blocked") && (
                    <InClaude task={tasks[s.task] ?? "The Claude task"} url={inClaude[s.key].url} firedAt={inClaude[s.key].firedAt} finishedAt={inClaude[s.key].finishedAt} going={st === "holding"} />
                  )}
                  {s.kind === "claude" && r?.previews?.length ? (
                    <details className="jb-out"><summary>{run?.practice ? "What OPERATOR would send it (practice: not started)" : "What OPERATOR sent it"}</summary><pre className="jb-note-pre">{r.previews[0].lines.join("\n")}</pre></details>
                  ) : null}
                  {coords[s.key]?.looks.length ? <CoordBox coord={coords[s.key]} jobId={job.id} n={i + 1} now={s.kind === "model" || s.kind === "action" ? s.instructions : ""} going={st === "queued" || st === "doing"} again={readAgain(r?.why)} owner={owner} models={models} /> : null}
                  {st === "done" && r?.gaps?.length ? (
                    <div className="jb-inner jb-gaps">
                      <span className="jb-chip gap">Done, with gaps</span>
                      <span className="jb-lab">What it couldn’t give (the model’s words)</span>
                      <ul>{r.gaps.map((g) => <li key={g}>{g}</li>)}</ul>
                      <span className="jb-sub">Handed on to the next step marked as gaps.{r.ask?.from === "gap" && r.ask.answer ? " You chose to carry on without it." : ""}</span>
                    </div>
                  ) : null}
                  {choice(s, r, i, "steps")}
                  {r && r.cost_usd > 0 && <span className="jb-sub">{money(r.cost_usd)}{r.agent_run_id ? <> · <Link href={`/runs/${r.agent_run_id}`}>the run</Link></> : null}</span>}
                  </div>
              </StepFold>
            );
          })}
          </div>
          {job.steps.flatMap((s) => (s.kind === "compare" && scores[s.key]?.card ? [{ s, c: scores[s.key].card! }] : [])).map(({ s, c }) => {
            const w = shortName(models[c.winner] ?? c.winner);
            return <CompareCard key={s.key} jobId={job.id} stepKey={s.key} picks={scores[s.key].picks} winner={w} owner={owner}
              title={`${w} won ${c.won} of the last ${c.of} picks on “${s.title}”`}
              line={`Counted in code from your picks on this step. Keep comparing, or let ${w} write it alone${c.saveUsd >= 0.01 ? ` and save about $${c.saveUsd.toFixed(2)} a run` : ""}.`} />;
          })}
        </section>
  );
  // the run feed (run feed slice 1): made in code from this run's rows; each step that needs a person carries its choice
  const feed: FeedView | null = run ? {
    runId: run.id,
    items: feedOf({ run, rows: steps, calls: feedCalls, coords, labels: tools, tasks, tz, started,
      models: { ...models, ...Object.fromEntries(map.flatMap((s) => (s.kind === "picture" ? [[s.model, imageModel(s.model)?.label ?? s.model]] : s.kind === "video" ? [[s.model, videoModel(s.model)?.label ?? s.model]] : []))) },
      files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.length])) }),
    checklist: checklistOf(map, steps), needs: needsLine(map, steps), live: going ? liveLine(map, steps, paused) : null, recap: !!recap,
    asked: asksOk ? { n: asks.length, usd: Math.round(asks.reduce((t, q) => t + q.usd, 0) * 100) / 100 } : null,
  } : null;
  const slots: Record<string, ReactNode> = Object.fromEntries(map.flatMap((s, i) => {
    const r = steps.find((x) => x.key === s.key) ?? null;
    return r && (r.state === "yours" || r.state === "blocked" || (r.state === "holding" && s.kind !== "claude")) ? [[s.key, choice(s, r, i, "feed")]] : [];
  }));
  // the feed's foot (run feed slice 2): Carry on while paused, and the note box for steps that haven't started
  const targets = going && canAct && notesOk ? noteTargets(map, steps).map((t) => ({ ...t, note: steps.find((r) => r.key === t.key)?.note?.text ?? null })) : [];
  // ...and Ask about this run (run feed slice 3): earlier questions and answers, then one box for asking and for notes
  const refused = Object.values(changes).flat().filter((c) => c.tone === "notmade").length;
  const feedFoot = run ? <>
    {going && paused && canAct && notesOk && (
      <div className="rf-paused"><b>{pausedWords(steps)}.</b><span>Steps working now finish; nothing new starts until you carry on.</span><span className="rf-apbtns"><PauseRun jobId={job.id} runId={run.id} paused dark /><StopRun jobId={job.id} runId={run.id} /></span></div>
    )}
    {asksOk && asks.length > 0 && <RunAsks asks={asks} jobId={job.id} runId={run.id} titles={map.map((s) => s.title)} models={models} tz={tz} owner={owner} canAct={canAct} going={going} paused={paused} noteOpen={targets.length > 0} />}
    <FeedComposer key={`${run.id}:${asks.length}`} ended={!going} jobId={job.id} runId={run.id} targets={targets} noteMax={NOTE_CAPS.chars} ask={canAct && asksOk ? { suggest: askSuggestions(map, steps, refused), left: askLeftWords(asks.length), short: `${Math.max(0, FEED_TALK_CAPS.perRun - asks.length)} left`, can: asks.length < FEED_TALK_CAPS.perRun, max: FEED_TALK_CAPS.qChars } : null} />
  </> : null;
  // Practice run and Run it: in the header, and on a phone under the steps (the approved mockup, decided 2026-12-14)
  const runButtons = <>
    {canAct && !going && <StartRun jobId={job.id} practice />}
    {canAct && !going && <StartRun jobId={job.id} practice={false} />}
    {canAct && going && run && notesOk && <PauseRun jobId={job.id} runId={run.id} paused={paused} />}
    {canAct && going && run && <StopRun jobId={job.id} runId={run.id} />}
  </>;
  // the full header: name, what the job is for, Talk to OPERATOR and Edit map (on Steps, Recap, Desk and Runs)
  const head = <>
      <nav aria-label="Breadcrumb" className="jb-crumb"><Link href="/?view=list">Jobs</Link> / {job.title}</nav>
      <div className="jb-head">
        <div className="jb-title">
          <h1>{job.title}</h1>
          <div className="jb-row"><span className={`jb-chip ${chip.cls}`}>{chip.label}</span>
            <span className="jb-meta">{run ? `${run.practice ? "Practice run" : "Run"} · started ${when(run.started_at, tz)} · ${money(run.spent_usd)} of ${money(run.budget_usd)} · ${map.length} steps` : `${map.length} steps · budget ${money(job.budget_usd)} a run · ${startWords(job.start)}`}</span></div>
          {job.why && <ClampWhy text={job.why} />}
        </div>
        {owner && <Link href={`/jobs/new?job=${job.id}`} className="jb-btn dark tall jb-talk">{TALK_ICON}Talk to OPERATOR</Link>}
        {owner && <Link href={`/jobs/${job.id}/edit`} className="jb-btn tall">Edit map</Link>}
        <span className="jb-runs">{runButtons}</span>
      </div>
      {missing && <p className="jb-note">{missing}</p>}
      {run && !run.practice && (() => {
        const sum = changesLine(changeCounts(Object.values(changes).flat()));
        return sum ? (
          <section className="jb-changed" aria-label="What this run changed">
            <b>{sum.line}</b>
            <span className="jb-changed-chips">{sum.chips.map((c) => <span key={c.label} className={`jb-chip ${TONE_CHIP[c.tone]}`}>{c.label}</span>)}</span>
          </section>
        ) : null;
      })()}
      {job.start_note && <p className="jb-note">{job.start_note}</p>}
      {run?.practice && (
        <div className="jb-banner"><b>Practice run.</b> Real data and real models, but every send or write only shows as a preview, and your steps are answered here. Nothing leaves the business.</div>
      )}
      {run && run.version !== job.version && <p className="jb-note">This run uses the map as it was when it started (version {run.version}); the map has changed since.</p>}
  </>;
  // the feed's own small header (decided 2026-12-18): one line with the name and state, one with the run's numbers
  const runMeta = run ? `${run.practice ? "Practice run" : "Run"} · ${when(run.started_at, tz)} · ${money(run.spent_usd)} of ${money(run.budget_usd)}` : "";
  const feedHead = run ? (
    <header className="rf-head">
      <Link href="/?view=list" className="rf-back desk-only" aria-label="Back to jobs">‹</Link>
      <span className="rf-headt"><b>{job.title}</b><span>{runMeta}</span></span>
      <span className={`jb-chip ${chip.cls}`}>{chip.label}</span>
      {canAct && going && <span className="rf-headbtn desk-only"><StopRun jobId={job.id} runId={run.id} /></span>}
    </header>
  ) : null;
  return (
    <div className="dp jb">
      {/* keyed by run: Start moves to ?run=<new> on the same route, and the new run must open on its own first tab */}
      <JobTabs key={run?.id ?? "none"} head={head} feedHead={feedHead} pill={run ? { title: job.title, sub: `${chip.label} · ${money(run.spent_usd)} of ${money(run.budget_usd)}` } : undefined} topRun={canAct && run ? <TopRunMenu going={going} paused={paused}>{runButtons}</TopRunMenu> : null} desk={desk && "files" in desk ? desk.files.length : null} recap={!!recap} feed={!!feed} first={firstTab(run, !!recap)}>
        <Live runId={going && run ? run.id : null} sig={pulseKey(steps)}>
        {feed && <RunFeed feed={feed} slots={slots} sig={feed.items.map((x) => (x.kind === "step" ? `${x.id}:${x.look}:${x.acts.length}` : x.id)).join(",")} foot={feedFoot} />}
        {recap && run && <div className="jb-recapwrap"><RunRecap recap={recap} practice={run.practice} jobId={job.id} /></div>}
        {stepsList}
        <aside className="jb-side">
          {offers.map((s) => (
            <div key={s.key} className="jb-glass jb-box jb-hand">
              <span className="jb-lab">Hand off a step</span>
              <b>“{s.title}” came back clean {handoffs[s.key].offer!.clean} of its last {TRUST.window} cards</b>
              <span className="jb-sub">Move it from Ask me to {LEVEL_WORDS[handoffs[s.key].offer!.to]}? {undoMinutes > 0 ? `You can stop each one for ${undoMinutes} minutes after it’s made.` : "Its cards go ahead at once."} Caps and checks still hold.</span>
              {owner ? <StepOffer jobId={job.id} stepKey={s.key} /> : <span className="jb-sub">The owner decides.</span>}
            </div>
          ))}
          {checkOff.map((s) => (
            <div key={s.key} className="jb-glass jb-box jb-hand">
              <span className="jb-lab">Hand off a step</span>
              <b>You said “Looks good” to “{s.title}” {checks[s.key].clean} of the last {CHECK_CLEAN.window} times</b>
              <span className="jb-sub">Turn off Check it first and let it run on its own? Only your save of the map changes it.</span>
              {owner && <Link href={`/jobs/${job.id}/edit`} className="jb-btn">Edit map</Link>}
            </div>
          ))}
          {desk && <DeskBox jobId={job.id} desk={desk} owner={owner} steps={job.steps} runs={runs} tz={tz} />}
          <div className="jb-glass jb-box jd-runsbox">
            <span className="jb-lab">Runs</span>
            {/* starts waiting in line for this job (job starts slice 1): code's line for each event, oldest first */}
            {line.length > 0 && (
              <div className="js-line"><span><b>{line.length} waiting in line:</b> {line.slice(0, 3).map((l) => l.label).join(", ")}{line.length > 3 ? `, and ${line.length - 3} more` : ""}</span>{canAct && <ClearLine jobId={job.id} />}</div>
            )}
            {!runs.length && <span className="jb-sub">Not run yet. A practice run sends nothing: start there.</span>}
            {runs.map((x) => (
              <Link key={x.id} href={`/jobs/${job.id}?run=${x.id}`} className={`jb-runrow ${run?.id === x.id ? "on" : ""}${runCards[x.id] ? " rcrow" : ""}`}>
                {/* an ended run shows its recap: a thumbnail and its headline (run recaps slice 3) */}
                {runCards[x.id] ? <>
                  <RecapThumb card={runCards[x.id]} />
                  <span className="jb-runrow-t"><span className="jb-runrow-top"><span>{x.practice ? "Practice" : "Run"} · {when(x.started_at, tz)}</span><span className="jb-sub">{x.state} · {money(x.spent_usd)}</span></span><span className="rc-run-line">{runCards[x.id].line}</span>{x.start_label && <span className="js-runby">{x.start_label}</span>}</span>
                </> : <>
                  <span>{x.practice ? "Practice" : "Run"} · {when(x.started_at, tz)}{x.start_label && <span className="js-runby">{x.start_label}</span>}</span><span className="jb-sub">{x.state === "running" ? "going" : x.state} · {money(x.spent_usd)}</span>
                </>}
              </Link>
            ))}
          </div>
          <div className="jb-glass jb-box">
            <span className="jb-lab">How this job runs</span>
            <span className="jb-sub">A step starts once the steps it waits on are done. Done is checked in code; a step that can’t finish goes to Blocked with one fix. A card holds its step until it’s applied, unless you set that step to Allow. Each model step runs on its own, inside this job’s budget, unless you turned on Check it first.</span>
          </div>
          {owner && (() => {
            const file = jobFileFor({ title: job.title, why: job.why ?? "", department: job.department ?? "", budgetUsd: job.budget_usd, steps: job.steps as unknown as Record<string, unknown>[] }, { appVersion: OPERATOR_VERSION });
            return (
              <div className="jb-glass jb-box">
                <span className="jb-lab">Share this job</span>
                <span className="jb-sub">Export it as a file and send it to Operator-A/packs as a pull request. It leaves out who does each step and the schedule. Set your name and take out anything that names your business first.</span>
                <ExportJob name={`${String(file.id)}.json`} body={`${JSON.stringify(file, null, 2)}\n`} />
              </div>
            );
          })()}
        </aside>
        </Live>
      </JobTabs>
      {canAct && <div className="jb-runfoot phone-only">{runButtons}</div>}
    </div>
  );
}

/** A running run's page asks what its working steps are doing, for the Steps list and the feed alike. */
function Live({ runId, sig, children }: { runId: string | null; sig: string; children: ReactNode }) {
  return runId ? <JobPulse runId={runId} sig={sig}>{children}</JobPulse> : <>{children}</>;
}

/** A step's pictures, videos and files (jobs slices 5a, 5c): pictures as a grid, a video to play, any file as a download, each on a short signed link. */
function StepFiles({ files, put = null }: { files: readonly FileView[]; put?: { jobId: string; runId: string; on: ReadonlySet<string> } | null }) {
  // the owner's Put on desk under each file (picture references slice 2): a copy kept for this job until taken off
  const putBtn = (f: FileView) => (put ? <PutOnDesk jobId={put.jobId} runId={put.runId} fileId={f.id} on={put.on.has(f.id)} /> : null);
  return (
    <div className="jb-pics">
      {files.map((f, i) => f.kind === "video"
        ? <div key={f.id} className="jb-vid">{f.url ? <video src={f.url} controls playsInline preload="metadata" aria-label={f.name} /> : <span className="jb-pic-ph">Video {i + 1}</span>}<a className="jb-pic-name" href={f.url ?? undefined} download={f.name} target="_blank" rel="noopener noreferrer">{f.name} · {sizeWords(f.bytes)} · Download</a>{putBtn(f)}</div>
        : f.kind === "picture"
        ? <div key={f.id} className="jd-picwrap"><a className="jb-pic" href={f.url ?? undefined} download={f.name} target="_blank" rel="noopener noreferrer">{/* eslint-disable-next-line @next/next/no-img-element -- a short signed link to a private picture, not a static asset */}
{f.url ? <img src={f.url} alt={f.name} loading="lazy" /> : <span className="jb-pic-ph">Picture {i + 1}</span>}<span className="jb-pic-name">{f.name}</span></a>{putBtn(f)}</div>
        : <div key={f.id} className="jd-picwrap"><a className="jb-file" href={f.url ?? undefined} download={f.name} target="_blank" rel="noopener noreferrer"><b>{f.name}</b><span>PDF · {sizeWords(f.bytes)}</span></a>{putBtn(f)}</div>)}
    </div>
  );
}

const DOC_ICON = <svg width="30" height="36" viewBox="0 0 24 28" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M4 1h11l6 6v19H4z" /><path d="M15 1v6h6" /></svg>;

/**
 * The job's desk (picture references slice 2, boards "Job page with desk" and "Phone desk"): reference material kept for this
 * job until the owner takes it off. Desktop: a grid of tiles, a note and a list with Take off. Phone (its own tab): cards with
 * Take off and a dashed Upload to desk tile. Everyone in the business sees it; only the owner changes it.
 */
function DeskBox({ jobId, desk, owner, steps, runs, tz }: { jobId: string; desk: { files: readonly DeskView[] } | { missing: string }; owner: boolean; steps: readonly JobStep[]; runs: readonly RunRow[]; tz: string }) {
  if ("missing" in desk) return <div className="jb-glass jb-box jd-desk"><span className="jb-lab">Desk</span><span className="jb-sub">{desk.missing}</span></div>;
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" });
  const runDay = (id: string | null) => { const r = id ? runs.find((x) => x.id === id) : null; return r ? day(r.started_at) : null; };
  const meta = (f: DeskView) => deskFromWords(f, sizeWords(f.bytes), runDay(f.fromRun), f.stepKey ? steps.findIndex((x) => x.key === f.stepKey) + 1 || null : null);
  const thumb = (f: DeskView) => f.kind === "picture" && f.url
    ? <span className="jd-thumb">
        {/* eslint-disable-next-line @next/next/no-img-element -- a short signed link to a private picture, not a static asset */}
        <img src={f.url} alt="" loading="lazy" />
      </span>
    : <span className={`jd-thumb jd-${f.kind}`}>{f.kind === "file" ? DOC_ICON : null}<b>{deskBadge(f)}</b></span>;
  const n = desk.files.length;
  return (
    <div className="jb-glass jb-box jd-desk" id="desk">
      <div className="jd-head"><span className="jb-lab">Desk · {n} of {DESK_CAPS.perJob}</span>{owner && n < DESK_CAPS.perJob && <DeskUpload jobId={jobId} />}</div>
      <p className="jd-note phone-only">Reference material kept for this job until you take it off. Steps use the files you tick on Edit map.</p>
      {n > 0 && (
        <div className="jd-grid">
          {desk.files.map((f) => (
            <div key={f.id} className="jd-tile">
              <a href={f.url ?? undefined} target="_blank" rel="noopener noreferrer" download={f.name} className="jd-tlink">{thumb(f)}<span className="jd-name" title={f.name}>{f.name}</span></a>
              <span className="jd-meta">{meta(f)}</span>
              {owner && <span className="jd-tilebtn"><TakeOff jobId={jobId} id={f.id} name={f.name} button /></span>}
            </div>
          ))}
          {owner && n < DESK_CAPS.perJob && <span className="jd-tileadd"><DeskUpload jobId={jobId} tile /></span>}
        </div>
      )}
      {!n && <span className="jb-sub">Nothing on the desk yet. {owner ? "Upload a photo, logo, PDF or text file, or put a run’s picture or a step’s words here." : "The owner adds reference files here."}</span>}
      {!n && owner && <span className="jd-tileadd phone-only"><DeskUpload jobId={jobId} tile /></span>}
      <span className="jd-note desk-only">Pictures, PDFs, text and a step’s words, kept until you take them off. Steps use the ones you tick on Edit map. Only you can change the desk.</span>
      {n > 0 && (
        <div className="jd-list">
          {desk.files.map((f) => <div key={f.id} className="jd-row"><span className="jd-rowt">{f.name} · {meta(f)}</span>{owner && <TakeOff jobId={jobId} id={f.id} name={f.name} />}</div>)}
        </div>
      )}
      <span className="jd-room phone-only">{deskRoomWords(n)}</span>
    </div>
  );
}

/** A blocked step, in words a person can act on (decided 2026-12-13): who acts, what happened, what to do, one fix. */
function BlockBox({ jobId, stepId, why, kind, canAct, owner }: { jobId: string; stepId: string; why: string | null; kind: JobStep["kind"]; canAct: boolean; owner: boolean }) {
  const b = blockOf(why, kind);
  const edit = `/jobs/${jobId}/edit`;
  const btn = (f: BlockFix, dark: boolean) => {
    const cls = `jb-btn tall${dark ? " dark" : ""}`;
    if (f === "retry") return canAct ? <RetryStep key={f} jobId={jobId} stepId={stepId} dark={dark} /> : null;
    if (f === "card") return <Link key={f} href="/inbox" className={cls}>{FIX_WORDS.card}</Link>;
    if (f === "task") return owner ? <Link key={f} href={TASKS_HREF} className={cls}>{FIX_WORDS.task}</Link> : null;
    if (f === "reconnect" || f === "signin" || f === "key") return owner && b.href ? <Link key={f} href={b.href} className={cls}>{FIX_WORDS[f]}</Link> : null;
    return owner ? <Link key={f} href={edit} className={cls}>{FIX_WORDS[f]}</Link> : null;
  };
  const btns = [b.fix && btn(b.fix, true), b.alt && btn(b.alt, false)].filter(Boolean);
  return (
    <div className="jb-inner block jb-blk">
      <span className={`jb-chip ${b.who === "you" ? "you" : "grey"}`}>{BLOCK_WHO[b.who]}</span>
      <span className="jb-lab">What happened</span>
      <p>{b.what}{b.quote && <> In its words: <q>{b.quote}</q></>}</p>
      <span className="jb-lab">What you can do</span>
      <p>{b.todo}{!owner && (b.fix === "save" || b.fix === "budget" || b.fix === "edit") ? " Only the owner can change the map." : ""}{!owner && (b.fix === "reconnect" || b.fix === "signin" || b.fix === "key") ? " Only the owner can do this." : ""}</p>
      {b.found && <span className="jb-sub">{b.found}</span>}
      {btns.length > 0 && <div className="jb-row wrap">{btns}</div>}
      {b.then && <span className="jb-sub">{b.then}</span>}
      {why && <details className="jb-why"><summary>Details</summary><code>{why}</code></details>}
    </div>
  );
}

/** Map / List. Words on desktop; icons on a phone, where on the map it shares the lens row (decided 2026-12-13). */
// the phone's New job (decided 2026-12-14, the approved mockup): one round + at the end of the Overview's control row
export function NewJobPlus() {
  return <Link href="/jobs/new" className="ov-plus" aria-label="New job"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></Link>;
}

function ViewSwitch({ view, where }: { view: "map" | "list"; where: "head" | "bar" }) {
  const ic = { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round" as const, "aria-hidden": true };
  return (
    <nav aria-label="View" className={`jb-glass ov-view ov-view-${where}`}>
      <Link href="/" aria-current={view === "map" ? "page" : undefined} className={view === "map" ? "on" : ""} aria-label="Map">
        <svg {...ic} className="ov-vic"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg><span className="ov-vtx">Map</span>
      </Link>
      <Link href="/?view=list" aria-current={view === "list" ? "page" : undefined} className={view === "list" ? "on" : ""} aria-label="List">
        <svg {...ic} className="ov-vic"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" /></svg><span className="ov-vtx">List</span>
      </Link>
    </nav>
  );
}

// What a tool step changed (changes list, decided 2026-12-17): each card as it stands now, read from the card, and what the
// safety check refused before a card was made. Titles and reasons are data; the words beside them are code's.
const TONE_CHIP: Readonly<Record<ChangeTone | "notmade", string>> = { live: "green", waiting: "you", no: "grey", bad: "red", notmade: "red" };
function StepChanges({ rows, tz }: { rows: readonly StepChange[]; tz: string }) {
  const waiting = rows.some((r) => r.tone === "waiting");
  const notMade = rows.some((r) => r.tone === "notmade");
  return (
    <div className="jb-inner jb-chg">
      <span className="jb-lab">What this step changed</span>
      <ul className="jb-chg-list">
        {rows.map((c, k) => {
          const head = (
            <>
              <span className="jb-chg-t"><b>{c.title}</b><span>{c.what}</span></span>
              <span className={`jb-chip ${TONE_CHIP[c.tone]}`}>{c.words}</span>
              {c.at && <span className="jb-chg-at">{when(c.at, tz)}</span>}
            </>
          );
          return (
            <li key={k}>
              {c.fields.some((f) => f.before !== null || f.after) ? (
                <details><summary>{head}</summary>
                  <div className="jb-chg-ba">{c.fields.map((f) => (
                    <div key={f.label} className="jb-chg-f"><span className="jb-lab">{f.label}</span>
                      {f.before !== null && <p><span className="jb-chg-k">Before</span>{f.before || "(empty)"}</p>}
                      <p><span className="jb-chg-k">After</span>{f.after}</p>
                    </div>
                  ))}</div>
                </details>
              ) : <div className="jb-chg-row">{head}</div>}
            </li>
          );
        })}
      </ul>
      {notMade && <span className="jb-sub">Not made: the safety check refused these before a card was made, so nothing changed. The next batch or run tries them again.</span>}
      {waiting && <Link href="/inbox" className="jb-btn">Open the Inbox</Link>}
    </div>
  );
}

/**
 * The coordinator's looks at one step (jobs unblock slice 3, mockup "OPERATOR job coordinator"): what it did, in its own
 * words, labelled as such, with its model and cost. A suggestion for new directions shows beside the old ones, with Use this
 * on Edit map for the owner: it goes in only when they save.
 */
function CoordBox({ coord, jobId, n, now, going, again, owner, models }: { coord: StepCoord; jobId: string; n: number; now: string; going: boolean; again: string | null; owner: boolean; models: Readonly<Record<string, string>> }) {
  const last = coord.looks.at(-1)!;
  const usd = coord.looks.reduce((t, l) => t + l.usd, 0);
  const suggest = coord.suggest && coord.suggest.directions.trim() !== now.trim() ? coord.suggest : null;
  return (
    <div className="jb-inner jb-coord">
      <span className="jb-lab">Coordinator · its words · {shortName(models[last.model] ?? last.model)}{usd > 0 ? ` · ${money(usd)}` : ""}</span>
      {coord.looks.map((l, k) => (
        <span key={k} className="jb-coord-line"><b>{MOVE_WORDS[l.move]}{l.case === "refused" ? " (refused changes)" : ""}:</b> “{l.words}”</span>
      ))}
      {going && again ? <span className="jb-sub">Trying again with its note now. The safety check still looks at every change.</span> : null}
      {suggest ? (
        <div className="jb-coord-diff">
          <div><span className="jb-lab">Now</span><p>{now || "(no directions)"}</p></div>
          <div><span className="jb-lab">Suggested</span><p>{suggest.directions}</p></div>
        </div>
      ) : null}
      {suggest && owner ? <div className="jb-row wrap"><Link href={`/jobs/${jobId}/edit#step-${n}`} className="jb-btn dark">Use this on Edit map</Link><span className="jb-sub">It goes in only when you save.</span></div> : null}
    </div>
  );
}
