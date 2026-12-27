import { savedArtifacts } from "@/core/claude-artifact-rules";
import { notFound } from "next/navigation";
import { runAsksOf } from "@/core/run-ask";
import { getTz, requireSession } from "@/dashboard/data";
import { checkRecords, compareScores, filesOfRun, getJob, stepHandoffs } from "@/core/jobmaps";
import { loadCaps } from "@/core/gateway";
import { teammateNames } from "@/core/teammates";
import { taskNames } from "@/core/claude-tasks";
import { sessionsOf, type ClaudeSession } from "@/core/claude-agents";
import { JobPage } from "@/dashboard/components/jobs";
import { atLeast } from "@/core/roles";
import { MODEL_LIST } from "@/integrations/models";
import { TOOL_LIST } from "@/core/tools/catalog";
import { stepsMarks } from "@/dashboard/step-marks";
import { deskOf, onDeskFrom } from "@/core/job-desk";
import { recapCards, recapReads, runsNumbers } from "@/core/recaps";
import { TREND } from "@/core/recap-layout-rules";
import { hasRecap, recapOf } from "@/core/recap-rules";
import { stepChanges } from "@/core/step-changes";
import { coordsOf } from "@/core/coordinator";
import { feedCalls } from "@/core/run-feed";
import { approvalsOf } from "@/dashboard/data";
import { startedCard, waitingLine } from "@/dashboard/job-starts";
import { deptJobCount, jobRuleCount, runRulesRead } from "@/core/rule-pages";

// A job's live map (docs/job-maps.md, slice 1): its steps with what each is doing in the run picked (?run=, else the latest),
// the owner's own steps answered in place, a blocked step's Run again, the job's recent runs, and the run told as a feed
// (run feed slice 1). One read round.
const MODELS = Object.fromEntries(MODEL_LIST.map((m) => [m.id, m.label]));
const TOOLS = Object.fromEntries(TOOL_LIST.map((t) => [t.id, t.label]));

export default async function Job({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ run?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const [me, tz, got] = await Promise.all([requireSession(), getTz(), getJob(id, sp.run ?? null)]);
  if (!got) notFound();
  if ("missing" in got) return <div className="dp jb"><p className="jb-note">{got.missing}</p></div>;
  // who decides each step (slice 3): tool steps' levels and suggestions, checked steps' records, the undo window, and the
  // run's pictures and files with short signed links (slice 5a), and each compare step's score (slice 5b): one round
  const checked = got.job.steps.filter((s) => s.kind === "model" && s.check).map((s) => s.key);
  const mateIds = got.job.steps.flatMap((s) => ((s.kind === "model" || s.kind === "action") && s.teammate ? [s.teammate] : []));
  // Claude task steps (decided 2026-12-14): each task's name, and this run's sessions (link, when it started)
  const usesTasks = (got.run?.steps ?? got.job.steps).some((s) => s.kind === "claude");
  const sessionRuns = got.steps.flatMap((r) => (r.agent_run_id && (got.run?.steps ?? []).some((s) => s.key === r.key && s.kind === "claude") ? [r.agent_run_id] : []));
  // the job's desk and what of this run is on it already (picture references slice 2), in the same round
  // a finished run's recap (run recaps slices 1 and 2): its steps' tool numbers and cards, and the numbers of the job's runs
  // before it for trends, and each recent run's recap as a row of the Runs list (slice 3), in the same round
  const recapping = hasRecap(got.run);
  // what each tool step changed (changes list, decided 2026-12-17): its cards as they stand, and what wasn't made
  const actionKeys = new Set((got.run?.steps ?? []).filter((s) => s.kind === "action").map((s) => s.key));
  // the run feed (run feed slice 1): its step runs' tool calls and its holding steps' approval cards, in the same round
  const feedRuns = got.steps.flatMap((r) => (r.agent_run_id && r.state !== "waiting" ? [r.agent_run_id] : []));
  const holding = got.steps.flatMap((r) => (r.state === "holding" ? r.action_ids : []));
  // what started the run and the starts waiting in line (job starts slice 1), in the same round
  const [handoffs, checks, caps, mates, files, scores, tasks, sessions, desk, onDesk, reads, past, rowsOf, changes, coordBy, calls, cards, line, started, asked, ruleN, deptJobs, read] = await Promise.all([stepHandoffs(got.job.steps).catch(() => ({})), checkRecords(got.job.id, checked).catch(() => ({})), loadCaps().catch(() => null), mateIds.length ? teammateNames(mateIds) : Promise.resolve({}), got.run ? filesOfRun(got.run.id) : Promise.resolve({}), compareScores(got.job.id, got.job.steps).catch(() => ({})), usesTasks ? taskNames().catch(() => ({})) : Promise.resolve({}), sessionsOf(sessionRuns).catch(() => ({})), deskOf(got.job.id).catch(() => ({ missing: "The desk couldn't be read." })), got.run ? onDeskFrom(got.run.id).catch(() => undefined) : Promise.resolve(undefined), recapping ? recapReads(got.steps).catch(() => null) : Promise.resolve(null), recapping && got.run ? runsNumbers(got.job.id, { before: got.run.started_at, limit: TREND.runs - 1 }).catch(() => []) : Promise.resolve([]), recapCards(got.runs, { [got.job.id]: got.job.recap }).catch(() => ({})), actionKeys.size ? stepChanges(got.steps.filter((r) => actionKeys.has(r.key))).catch(() => ({})) : Promise.resolve({}), coordsOf(got.steps.map((r) => r.id)).catch(() => new Map()), got.run ? feedCalls(feedRuns).catch(() => ({})) : Promise.resolve({}), holding.length ? approvalsOf(holding).catch(() => ({})) : Promise.resolve({}), waitingLine(got.job.id).catch(() => []), got.run?.start_event ? startedCard(got.run.start_event).catch(() => null) : Promise.resolve(null), got.run ? runAsksOf(got.run.id).catch(() => ({ ok: false, asks: [] })) : Promise.resolve({ ok: false, asks: [] }), jobRuleCount(got.job.id).catch(() => 0), deptJobCount(got.job.department).catch(() => null), got.run ? runRulesRead(got.run.id, got.job.id).catch(() => null) : Promise.resolve(null)]);
  // the coordinator's looks (jobs unblock slice 3), by step key, in the same round
  const coords = Object.fromEntries(got.steps.flatMap((r) => (coordBy.has(r.id) ? [[r.key, coordBy.get(r.id)!] as const] : [])));
  const recap = recapping && got.run ? recapOf({ map: got.run.steps, rows: got.steps, practice: got.run.practice, spentUsd: got.run.spent_usd, startedAt: got.run.started_at, endedAt: got.run.ended_at,
    metrics: reads?.metrics ?? {}, artifacts: reads?.artifacts ?? {}, cards: reads?.cards ?? {}, files, models: MODELS, layout: got.job.recap, summary: got.run.summary,
    history: past.map((h) => ({ at: h.at, numbers: Object.fromEntries(h.numbers.map((x) => [x.key, x.value])) })) }) : null;
  const inClaude = Object.fromEntries(got.steps.flatMap((r) => { const x = r.agent_run_id ? (sessions as Record<string, ClaudeSession>)[r.agent_run_id] : null; return x ? [[r.key, { url: x.url, firedAt: x.fired_at, finishedAt: x.finished_at ?? null, artifacts: savedArtifacts(x.artifacts) }]] : []; }));
  return <JobPage job={got.job} runs={got.runs} run={got.run} steps={got.steps} tz={tz} canAct={atLeast(me.role, "approver")} owner={atLeast(me.role, "owner")} models={MODELS} tools={TOOLS} marks={stepsMarks(got.run?.steps ?? got.job.steps)}
    handoffs={handoffs} checks={checks} mates={mates} files={files} scores={scores} desk={desk} onDesk={onDesk} recap={recap} runCards={rowsOf} undoMinutes={caps?.undo_window_minutes.value ?? 10} tasks={tasks} inClaude={inClaude} changes={changes} coords={coords} feedCalls={calls} feedCards={cards} notesOk={got.notesOk} asks={asked.asks} asksOk={asked.ok} line={line} started={started} rules={ruleN} deptJobs={deptJobs} read={read} />;
}
