import "server-only";
import { givenOf, type Given, type GivenCall } from "@/core/step-math-rules";
import { startedNote, type StartFacts } from "@/core/job-start-rules";
// Jobs (docs/job-maps.md, slice 1): saving a map, starting a run (real or practice), moving it step by step, and the
// `jobmap_step` work-queue job that runs one model or tool step. The rules are in core/jobmap-rules.ts.
//
// Each model or tool step runs as its own hidden doer (an agents row with shown = false and id s_…), through withRun with
// that doer's tools, Can do levels and daily budget, inside the job's budget. A tool step only proposes: the gateway makes
// its approval card at the doer's level (a new write tool starts at Ask me), and the step holds until the card is applied.
// A practice run's steps are previews (trigger "preview", nothing delivered): no card is made and nothing is sent.
// Outputs, previews and answers are a model's or a person's words and data: they never pick a recipient, URL, product or
// category, and the gateway and integrations never read them (lint).
import { cleanRecap, type RecapLayout } from "@/core/recap-layout-rules";
import { db } from "@/core/db";
import { changedSince, overviewSig, stepId, whoCounts, type DayRow } from "./overview-rules";
import { saveSpecVersion, activateSpecVersion, RUN_LIMITS, type AgentSpec } from "@/core/agent-spec";
import { MAX_ACTIONS, runExplore } from "@/core/runner";
import { withRun } from "@/core/runs";
import { enqueue, kick } from "@/core/jobs";
import { queueRunSummary } from "@/core/run-summary";
import { queuedLine } from "@/core/job-rules";
import { orgTz } from "@/core/tz";
import { dayTitle, localDate } from "@/core/time";
import { TOOLS, TOOL_LIST } from "@/core/tools/catalog";
import { customMenu, hostedMenu } from "@/core/tools/custom";
import { MODEL_LIST } from "@/integrations/models";
import { imageClient, videoClient } from "@/integrations/llm";
import { IMAGE_MODELS, costOf, imageModel } from "@/core/image-rules";
import { FILE_CAPS, PICTURE_QUALITY, fileLine, fileName, madePictures, picturePrompt, pictureCost, sniff, takesPictures, uploadProblem, type JobFile, type Sniffed } from "@/core/job-file-rules";
import { VIDEO_CAPS, madeVideo, pictureSize, ratioFor, videoCost, videoModel, videoPrompt } from "@/core/video-rules";
import { deskFilesById, deskKinds } from "@/core/job-desk";
import { READ_CAPS, deskIdsOf, deskLine, isDeskId, fenceFile, nameLine, pdfPages, readAs, readLine, readProblem, readTokens, type ReadAs } from "@/core/job-desk-rules";
import { FILES_MISSING, fileBytes, fileLink, filesInRun, keepFile, oneFile, pickFile, runFiles, stepFiles, takeUpload, uploadSlot, type FileView } from "@/core/job-files";
import { audit } from "@/core/audit";
import { checkPage, defaultJobPage, reachPages } from "@/core/job-pages";
import { NOTION_REPORT, pagesToCheck } from "@/core/job-report-rules";
import { unstickFacts } from "@/core/unstick";
import { cleanNote, noteFence, noteKinds, readNote, type StepNote } from "@/core/run-feed-rules";
import { rememberLine, ANSWERED, ASK_YOU, GAP_OPTIONS, JOB_ASK_CAPS, NEEDS_YOU, NO_ANSWER, SKIPPED, answerNote, askExpired, askRules, cleanAnswer, cleanAsk, gapAsk, gapsWords, missingOf, readAsk, readGaps, type StepAsk } from "@/core/job-ask-rules";
import type { ToolDef } from "@/core/tools/types";
import { UNSTICK_CAPS, busyWaits, busyWhy, fixWhy, resumable, stuckOf, triesAgain } from "@/core/unstick-rules";
import { modelClient } from "@/integrations/llm";
import { modelDef } from "@/integrations/models";
import { costUsd } from "@/integrations/anthropic";
import { maxOutFor, tokensIn } from "@/core/revise-rules";
import { COMPARE_CAPS, PICK_VALUE, cleanDraft, comparePrompt, draftPreviews, draftsOf, keepOnly, readPick, scoreOf, sideOfValue, type CompareDraft, type PastPick, type Score, type Side } from "@/core/compare-rules";
import { resolveTeammates } from "@/core/teammates";
import { enableTasks, taskIds } from "@/core/claude-tasks";
import { fireTask, sessionsOf, type ClaudeSession } from "@/core/claude-agents";
import { notMadeOf } from "@/core/step-changes-rules";
import { lookAt } from "@/core/coordinator";
import { COORD_START, againNote, againWhy, lookable, readAgain, readCoordSetting, type CoordCase, type CoordSetting, type Move } from "@/core/coordinator-rules";
import { practiceStepWords, stepFireNote } from "@/core/routine-rules";
import { rulesForStep, suggestRule } from "@/core/rule-pages";
import { RULE_CAPS, SUGGEST_RULE, SUGGEST_RULE_WORDS } from "@/core/rule-page-rules";
import { acceptOffer, declineOffer, listTrust, setLevel, standingsOf } from "@/core/trust";
import { LEVEL_WORDS, TRUST, effectiveLevel, levelFor, type Level } from "@/core/trust-rules";
import type { ToolName } from "@/core/gateway/policy";
import { givesNumber,
  BY_HAND, DOER_DAILY_USD, DOER_PREFIX, readCheck, sentBackWhy, TOO_MUCH_TO_READ, TOO_LONG_TO_HAND_ON, checkClean, SENT_BACK, JOBMAP_CAPS, handOn, JOBMAP_TRIGGER, PRACTICE_TRIGGER, calc, holdOf, operandValue, preflight, previewOf, readAnswer, readDone, readNothing, NOTHING_WORDS, BATCHES_FULL, batchOf, nextBatch, nextBatchWhy,
  claimable, deptChoices, pulseKey, readDept, pulseLine, readMap, readStart, startsBetween, runStateOf, startable, stepCap, stepPrompt, pickChoices, PICK_NONE, type ActionStep, type Catalog, type JobMap, type JobStep, type ModelStep, type YouStep, type PreflightFacts,
  CLAUDE_BLOCK, claudeStepOutcome, type ClaudeStep, givesPictures, type PictureStep, type CompareStep, type VideoStep, type JobStart, type Preview, type Problem, type PulseStep, type RunState, type RunStepRow, type StepState,
} from "@/core/jobmap-rules";

/** The catalog a map is checked against: every tool's kind (an action only when any agent may be given it) and the models. */
export function jobCatalog(): Catalog {
  const tools = Object.fromEntries(TOOL_LIST.filter((t) => t.group !== "desk").map((t) => [t.id, { kind: t.kind === "action" && t.agents !== "granted" ? "action_fixed" : t.kind, label: t.label }]));
  return { tools, models: new Set(MODEL_LIST.map((m) => m.id)), images: new Set(IMAGE_MODELS.map((m) => m.id)) };
}

/**
 * The catalog with the reads the owner turned on now (a hosted server's own tools, a server they added): a step may pick
 * one, and the owner's save grants it to the step's doer like any read. Read from the saved rows, never the request.
 */
export async function jobCatalogNow(): Promise<Catalog> {
  const cat = jobCatalog();
  const on = await Promise.all([customMenu().catch(() => []), hostedMenu().catch(() => [])]);
  const added = Object.fromEntries(on.flat().flatMap((s) => s.tools.map((t) => [t.id, { kind: "read", label: t.label }] as const)));
  return { ...cat, tools: { ...cat.tools, ...added } };
}

const MISSING = "Jobs need the migration 20270225090000_job_maps.sql applied first.";
const missing = (m: string) => (/job_map|relation .* does not exist|shown/i.test(m) ? MISSING : m);
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

export interface JobRow { id: string; title: string; why: string | null; steps: JobStep[]; version: number; budget_usd: number; updated_at: string; start: JobStart; last_fired_at: string | null; start_note: string | null; from_chain: string | null; department: string | null; recap: RecapLayout | null; coordinator: CoordSetting }
export interface RunRow { id: string; job_id: string; version: number; practice: boolean; state: "running" | "done" | "stopped"; steps: JobStep[]; budget_usd: number; spent_usd: number; started_by: string; started_at: string; ended_at: string | null;
  /** Run feed slice 2: when an approver asked it to pause after the steps working now; read apart (notesOf). */
  pause_after?: string | null;
  /** Job starts slice 1: the kept event that started it and code's line for it (undefined before 20270320090000_job_event_starts.sql). */
  start_event?: string | null; start_label?: string | null;
  /** Clearer run cards slice 2: the run's short summary, read in code (readStoredSummary; undefined before 20270327090000_run_summaries.sql). */
  summary?: unknown }
export interface StepRow { id: string; run_id: string; key: string; idx: number; state: StepState; output: string | null; value: number | null; previews: Preview[] | null; action_ids: string[]; agent_run_id: string | null; attempts: number; why: string | null; cost_usd: number; answered_by: string | null; started_at: string | null; ended_at: string | null;
  /** Jobs unblock slice 2: the step's question and its gaps, read apart (asksOf) so pages work before that migration. */
  ask?: StepAsk | null; gaps?: string[];
  /** Run feed slice 2: the owner's note to the step before it started, read apart (notesOf). */
  note?: StepNote | null }

/**
 * Each step's question and gaps (jobs unblock slice 2), in one read apart from the step columns, so every page keeps
 * working before 20270317090000_job_step_ask.sql is applied (then it is empty). `ok` says whether the columns are there.
 */
export async function asksOf(ids: readonly string[]): Promise<{ ok: boolean; by: Map<string, { ask: StepAsk | null; gaps: string[] }> }> {
  const by = new Map<string, { ask: StepAsk | null; gaps: string[] }>();
  if (!ids.length) return { ok: true, by };
  const { data, error } = await db().from("job_map_steps").select("id, ask, gaps").in("id", [...ids].slice(0, 500));
  if (error) return { ok: false, by };
  for (const r of data ?? []) by.set(r.id as string, { ask: readAsk(r.ask), gaps: readGaps(r.gaps) });
  return { ok: true, by };
}
/**
 * Each step's note and the run's pause (run feed slice 2, decided 2026-12-18), in one read each apart from the usual columns,
 * so every page keeps working before 20270319090000_run_feed_notes.sql is applied. `ok` says whether the columns are there.
 */
export async function notesOf(runId: string): Promise<{ ok: boolean; notes: Map<string, StepNote>; pauseAfter: string | null }> {
  const none = { ok: false, notes: new Map<string, StepNote>(), pauseAfter: null };
  if (!isUuid(runId)) return none;
  const [r, s] = await Promise.all([
    db().from("job_map_runs").select("pause_after").eq("id", runId).maybeSingle(),
    db().from("job_map_steps").select("id, note").eq("run_id", runId).not("note", "is", null),
  ]);
  if (r.error || s.error) return none;
  const notes = new Map<string, StepNote>();
  for (const x of s.data ?? []) { const n = readNote(x.note); if (n) notes.set(x.id as string, n); }
  return { ok: true, notes, pauseAfter: ((r.data as { pause_after?: string | null } | null)?.pause_after) ?? null };
}
const withAsks = async (rows: StepRow[]): Promise<StepRow[]> => {
  const { by } = await asksOf(rows.filter((r) => r.state !== "waiting").map((r) => r.id)).catch(() => ({ by: new Map() }));
  return rows.map((r) => (by.has(r.id) ? { ...r, ...by.get(r.id)! } : r));
};

// every column, so the pages keep working before 20270227090000_job_starts.sql adds start, last_fired_at, start_note, from_chain
const J_COLS = "*";
// every column too, so runs read before 20270320090000_job_event_starts.sql adds start_event and start_label
const R_COLS = "*";
const S_COLS = "id, run_id, key, idx, state, output, value, previews, action_ids, agent_run_id, attempts, why, cost_usd, answered_by, started_at, ended_at";
const asJob = (r: Record<string, unknown>): JobRow => ({ ...(r as unknown as JobRow), steps: (r.steps as JobStep[]) ?? [], budget_usd: num(r.budget_usd), start: readStart(r.start).start, last_fired_at: (r.last_fired_at as string) ?? null, start_note: (r.start_note as string) ?? null, from_chain: (r.from_chain as string) ?? null, department: readDept(r.department) || null, recap: cleanRecap(r.recap, (r.steps as JobStep[]) ?? []), coordinator: readCoordSetting(r.coordinator) });
const asRun = (r: Record<string, unknown>): RunRow => ({ ...(r as unknown as RunRow), steps: (r.steps as JobStep[]) ?? [], budget_usd: num(r.budget_usd), spent_usd: num(r.spent_usd) });
const asStep = (r: Record<string, unknown>): StepRow => ({ ...(r as unknown as StepRow), value: r.value == null ? null : num(r.value), cost_usd: num(r.cost_usd), action_ids: (r.action_ids as string[]) ?? [] });
const mapOf = (r: { title: string; why: string | null; budget_usd: number; steps: JobStep[]; start?: JobStart }): JobMap => ({ title: r.title, why: r.why ?? "", budgetUsd: r.budget_usd, steps: r.steps, start: r.start });

// ---- Reading

/** One saved step that uses tools: which job, which step, what it reads and the one action it proposes. */
export interface ToolStepUse { jobId: string; job: string; key: string; step: string; tools: string[]; action: string | null; doer: string | null }

/**
 * Every saved job's tool steps (Connections lists, per tool, the jobs and steps that use it). Reads the saved maps only:
 * a step's tools are what the owner's save granted its doer.
 */
export async function toolStepUses(): Promise<ToolStepUse[]> {
  const { data, error } = await db().from("job_maps").select("id, title, steps").eq("state", "ready").order("title").limit(200);
  if (error) return [];
  return ((data ?? []) as { id: string; title: string; steps: JobStep[] | null }[]).flatMap((j) => (j.steps ?? []).flatMap((s): ToolStepUse[] =>
    s.kind === "model" || s.kind === "action"
      ? [{ jobId: j.id, job: j.title, key: s.key, step: s.title, tools: [...(s.tools ?? [])], action: s.kind === "action" ? s.action : null, doer: s.doer ?? null }]
      : []));
}

/** Every job with its latest run and that run's steps, in two reads side by side, then one for the steps. */
export async function listJobs(): Promise<{ jobs: JobRow[]; runs: Map<string, RunRow>; steps: Map<string, StepRow[]>; waiting: Map<string, number> } | { missing: string }> {
  const [j, r, q] = await Promise.all([
    db().from("job_maps").select(J_COLS).eq("state", "ready").order("updated_at", { ascending: false }).limit(100),
    db().from("job_map_runs").select(R_COLS).order("started_at", { ascending: false }).limit(300),
    // starts waiting in line per job (job starts slice 1), for the Overview's line; none when the table can't be read
    db().from("job_start_queue").select("job_id").limit(2000),
  ]);
  const waiting = new Map<string, number>();
  for (const x of q.error ? [] : q.data ?? []) waiting.set(x.job_id as string, (waiting.get(x.job_id as string) ?? 0) + 1);
  if (j.error || r.error) return { missing: missing((j.error ?? r.error)!.message) };
  const runs = new Map<string, RunRow>();
  for (const x of (r.data ?? []).map((x) => asRun(x as Record<string, unknown>))) if (!runs.has(x.job_id)) runs.set(x.job_id, x);
  const ids = [...runs.values()].map((x) => x.id);
  const { data: s, error } = ids.length ? await db().from("job_map_steps").select(S_COLS).in("run_id", ids).order("idx") : { data: [], error: null };
  if (error) return { missing: missing(error.message) };
  const steps = new Map<string, StepRow[]>();
  for (const row of (s ?? []).map((x) => asStep(x as Record<string, unknown>))) steps.set(row.run_id, [...(steps.get(row.run_id) ?? []), row]);
  return { jobs: (j.data ?? []).map((x) => asJob(x as Record<string, unknown>)), runs, steps, waiting };
}

/**
 * The Overview's Feed (Overview feed slice 2): runs started since `since` or still running, newest first, at most `limit`,
 * with their steps. Two reads, each one query for every run at once. Reads only.
 */
export async function feedRuns(since: string, limit: number): Promise<{ runs: RunRow[]; steps: Map<string, StepRow[]> } | { missing: string }> {
  const r = await db().from("job_map_runs").select(R_COLS).or(`started_at.gte."${since}",state.eq.running`).order("started_at", { ascending: false }).limit(limit);
  if (r.error) return { missing: missing(r.error.message) };
  const runs = (r.data ?? []).map((x) => asRun(x as Record<string, unknown>));
  const ids = runs.map((x) => x.id);
  const { data: s, error } = ids.length ? await db().from("job_map_steps").select(S_COLS).in("run_id", ids).order("idx") : { data: [], error: null };
  if (error) return { missing: missing(error.message) };
  const steps = new Map<string, StepRow[]>();
  // each step's gaps too (clearer run cards, decided 2026-12-22): a done run that left gaps says so on its card
  for (const row of await withAsks((s ?? []).map((x) => asStep(x as Record<string, unknown>)))) steps.set(row.run_id, [...(steps.get(row.run_id) ?? []), row]);
  return { runs, steps };
}

/**
 * Who stopped each stopped run (clearer run cards, decided 2026-12-22), from the audit log's stop_job rows: "you" when it was
 * the reader, "other" for anyone else. Only a person stops a run (stopRun), so a stopped run with no row reads as unknown.
 */
export async function stoppedByOf(runIds: readonly string[], me: string): Promise<Record<string, "you" | "other">> {
  const ids = runIds.filter(isUuid).slice(0, 100);
  if (!ids.length) return {};
  const { data, error } = await db().from("audit_log").select("actor, detail").eq("action", "stop_job").in("detail->>run", ids).limit(200);
  if (error) throw new Error(error.message);
  const out: Record<string, "you" | "other"> = {};
  for (const r of data ?? []) {
    const run = (r.detail as { run?: unknown } | null)?.run;
    if (typeof run === "string") out[run] = String(r.actor).toLowerCase() === me.toLowerCase() ? "you" : "other";
  }
  return out;
}

/** One job, its recent runs, and the steps of the run asked for (else the latest). */
export async function getJob(id: string, runId?: string | null): Promise<{ job: JobRow; runs: RunRow[]; run: RunRow | null; steps: StepRow[]; notesOk: boolean } | null | { missing: string }> {
  if (!isUuid(id)) return null;
  const [j, r] = await Promise.all([
    db().from("job_maps").select(J_COLS).eq("id", id).maybeSingle(),
    db().from("job_map_runs").select(R_COLS).eq("job_id", id).order("started_at", { ascending: false }).limit(10),
  ]);
  if (j.error || r.error) return { missing: missing((j.error ?? r.error)!.message) };
  if (!j.data) return null;
  const runs = (r.data ?? []).map((x) => asRun(x as Record<string, unknown>));
  const job = asJob(j.data as Record<string, unknown>);
  // the run asked for, else the latest; but not an ended run of an older version (fix 2026-12-21): after a save the page
  // shows the map as saved now, and the old run stays one tap away under Runs
  const latest = runs[0] && (runs[0].state === "running" || !changedSince(job, runs[0])) ? runs[0] : null;
  const run = (runId && runs.find((x) => x.id === runId)) || latest;
  const { data: s, error } = run ? await db().from("job_map_steps").select(S_COLS).eq("run_id", run.id).order("idx") : { data: [], error: null };
  if (error) return { missing: missing(error.message) };
  const [steps, n] = await Promise.all([withAsks((s ?? []).map((x) => asStep(x as Record<string, unknown>))), run ? notesOf(run.id).catch(() => null) : Promise.resolve(null)]);
  return { job, runs, run: run && n ? { ...run, pause_after: n.pauseAfter } : run, steps: n ? steps.map((x) => (n.notes.has(x.id) ? { ...x, note: n.notes.get(x.id)! } : x)) : steps, notesOk: !!n?.ok };
}
/** The Overview map's poll (docs/overview.md): the steps of every running run, as one signature, so the map is drawn again
 *  only when a step changed. Reads only. */
export async function overviewPulse(): Promise<string | null> {
  const { data: r, error } = await db().from("job_map_runs").select("id").eq("state", "running").limit(100);
  if (error) return null;
  const ids = (r ?? []).map((x) => (x as { id: string }).id);
  if (!ids.length) return overviewSig([]);
  const { data: s, error: e2 } = await db().from("job_map_steps").select("run_id, key, state").in("run_id", ids);
  return e2 ? null : overviewSig((s ?? []) as { run_id: string; key: string; state: string }[]);
}

/** What a running job is doing right now, for the page's movement (step editor slice): every step's state, and for each
 *  working step a line from its run's own steps (its latest tool call, by label). Reads only; code writes every line. */
export async function jobPulse(runId: string): Promise<{ sig: string; going: boolean; lines: Record<string, string> } | null> {
  if (!isUuid(runId)) return null;
  const [r, s] = await Promise.all([
    db().from("job_map_runs").select("state, steps").eq("id", runId).maybeSingle(),
    db().from("job_map_steps").select("id, key, state, agent_run_id").eq("run_id", runId).order("idx"),
  ]);
  if (r.error || s.error || !r.data) return null;
  const rows = (s.data ?? []) as { id: string; key: string; state: string; agent_run_id: string | null }[];
  // a queued step's job that no worker has claimed yet: how long it has waited (queuedLine)
  const queued = rows.filter((x) => x.state === "queued").map((x) => x.id);
  const { data: qj } = queued.length ? await db().from("jobs").select("payload, created_at").eq("kind", "jobmap_step").in("payload->>stepId", queued).is("claimed_at", null).is("done_at", null).is("failed_at", null) : { data: [] };
  const waitedMs = new Map<string, number>();
  for (const j of (qj ?? []) as { payload: { stepId?: string }; created_at: string }[]) if (j.payload?.stepId) waitedMs.set(j.payload.stepId, Date.now() - Date.parse(j.created_at));
  const working = rows.filter((x) => (x.state === "doing" || x.state === "queued") && x.agent_run_id);
  const ids = working.map((x) => x.agent_run_id as string);
  const { data: rs } = ids.length ? await db().from("run_steps").select("run_id, kind, tool").in("run_id", ids).order("idx").limit(400) : { data: [] };
  const byRun = new Map<string, PulseStep[]>();
  for (const x of (rs ?? []) as { run_id: string; kind: string; tool: string | null }[]) byRun.set(x.run_id, [...(byRun.get(x.run_id) ?? []), { kind: x.kind, tool: x.tool }]);
  const map = ((r.data as { steps: JobStep[] }).steps ?? []);
  const acts = new Set(map.flatMap((x) => (x.kind === "action" ? [x.action] : [])));
  const labels = Object.fromEntries(TOOL_LIST.map((t) => [t.id, t.label]));
  const lines: Record<string, string> = {};
  for (const x of rows) if (x.state === "queued") lines[x.key] = queuedLine(waitedMs.get(x.id) ?? null); else if (x.state === "doing") lines[x.key] = pulseLine(x.agent_run_id ? byRun.get(x.agent_run_id) ?? [] : [], labels, acts);
  return { sig: pulseKey(rows), going: (r.data as { state: string }).state === "running", lines };
}
const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);

// ---- Saving a map

/** The hidden doer's spec: the step's own how. Only the owner's save writes it (the save is the grant). */
function doerSpec(s: ModelStep | ActionStep | PictureStep | CompareStep | VideoStep, side: Side = "a"): AgentSpec {
  // a video step's doer holds no tools: it only makes one clip on the business's own Runway key (jobs slice 5c)
  if (s.kind === "video") return { name: s.title, mandate: `One step of a job: ${s.title}`.slice(0, 200), directive: s.instructions, goodResult: s.doneWhen, model: s.model, effort: "low", tools: [], notionPages: [], limits: { maxSteps: 1, maxCostUsd: VIDEO_CAPS.usd }, outputName: s.title.slice(0, 80), reportPage: null };
  // a compare step's two doers hold no tools: each only writes one draft (jobs slice 5b)
  if (s.kind === "compare") return { name: `${s.title} (${side === "a" ? "A" : "B"})`.slice(0, 80), mandate: `One step of a job: ${s.title}`.slice(0, 200), directive: s.instructions, goodResult: s.doneWhen, model: side === "a" ? s.model : s.modelB, effort: "low", tools: [], notionPages: [], limits: { maxSteps: 1, maxCostUsd: JOBMAP_CAPS.stepUsd }, outputName: s.title.slice(0, 80), reportPage: null };
  // a picture step's doer holds no tools: it only makes pictures, kept in OPERATOR (jobs slice 5a)
  if (s.kind === "picture") return { name: s.title, mandate: `One step of a job: ${s.title}`.slice(0, 200), directive: s.instructions, goodResult: s.doneWhen, model: s.model, effort: "low", tools: [], notionPages: [], limits: { maxSteps: 1, maxCostUsd: JOBMAP_CAPS.stepUsd }, outputName: s.title.slice(0, 80), reportPage: null };
  return {
    name: s.title, mandate: `One step of a job: ${s.title}`.slice(0, 200), directive: s.instructions, goodResult: s.doneWhen, model: s.model, effort: "medium",
    tools: s.kind === "action" ? [...s.tools, s.action] : [...s.tools], notionPages: [], limits: { maxSteps: RUN_LIMITS.maxSteps.default, maxCostUsd: JOBMAP_CAPS.stepUsd },
    // Write a Notion page goes under the step's own page, saved with the map; without one, the default, read when it runs
    outputName: s.title.slice(0, 80), reportPage: s.page ? { id: s.page.id, label: s.page.label } : null,
  };
}

const randomDoer = () => `${DOER_PREFIX}${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;

/** Makes or updates each model and tool step's hidden doer; returns the steps with their doer ids. */
async function settleDoers(steps: JobStep[], by: string, mates: ReadonlySet<string> = new Set()): Promise<JobStep[]> {
  const out: JobStep[] = [];
  for (const s of steps) {
    if (s.kind === "compare") {
      // two doers, one per model; each is made or updated like any step's doer
      out.push({ ...s, doer: await settleOne(s.doer, doerSpec(s, "a"), by), doerB: await settleOne(s.doerB, doerSpec(s, "b"), by) });
      continue;
    }
    if (s.kind !== "model" && s.kind !== "action" && s.kind !== "picture" && s.kind !== "video") { out.push(s); continue; }
    // a teammate's how is changed only on its own page, never by one job's save
    if ((s.kind === "model" || s.kind === "action") && s.teammate && s.doer && mates.has(s.doer)) { out.push(s); continue; }
    const spec = doerSpec(s);
    const known = s.doer ? (await db().from("agents").select("id").eq("id", s.doer).maybeSingle()).data : null;
    if (known && s.doer) {
      await db().from("agents").update({ name: spec.name, model: spec.model }).eq("id", s.doer);
      // a picture or video doer's model isn't a chat model, which an agent spec doesn't list: its row keeps the name and model
      if (s.kind === "picture" || s.kind === "video") { out.push(s); continue; }
      const v = await saveSpecVersion(s.doer, spec, "Saved with its job's map", by);
      await activateSpecVersion(s.doer, v);
      out.push(s);
      continue;
    }
    const id = randomDoer();
    const a = await db().from("agents").insert({ id, name: spec.name, model: spec.model, enabled: true, daily_budget_usd: DOER_DAILY_USD, shown: false });
    if (a.error) throw new Error(missing(a.error.message));
    const d = await db().from("agent_defs").insert({ agent_id: id, version: 1, spec, note: "A job step's doer", created_by: by, active: true });
    if (d.error) throw new Error(d.error.message);
    out.push({ ...s, doer: id });
  }
  return out;
}

/** One doer for a spec: updated when the step had it, else made. Returns its id. */
async function settleOne(had: string | undefined, spec: AgentSpec, by: string): Promise<string> {
  const known = had ? (await db().from("agents").select("id").eq("id", had).maybeSingle()).data : null;
  if (known && had) {
    await db().from("agents").update({ name: spec.name, model: spec.model }).eq("id", had);
    await activateSpecVersion(had, await saveSpecVersion(had, spec, "Saved with its job's map", by));
    return had;
  }
  const id = randomDoer();
  const a = await db().from("agents").insert({ id, name: spec.name, model: spec.model, enabled: true, daily_budget_usd: DOER_DAILY_USD, shown: false });
  if (a.error) throw new Error(missing(a.error.message));
  const d = await db().from("agent_defs").insert({ agent_id: id, version: 1, spec, note: "A job step's doer", created_by: by, active: true });
  if (d.error) throw new Error(d.error.message);
  return id;
}

/** Department names to offer in the editor: the old departments' names and the labels already on jobs (decided 2026-12-13). */
export async function deptNames(): Promise<string[]> {
  const [d, j] = await Promise.all([db().from("departments").select("name").limit(200), db().from("job_maps").select("department").eq("state", "ready").limit(200)]);
  const names = (r: { data: unknown; error: unknown }, k: string) => (r.error ? [] : ((r.data ?? []) as Record<string, unknown>[]).map((x) => x[k] as string));
  return deptChoices(names(d, "name"), names(j, "department"));
}

/** Saves a new map or a new version of one (owner only; the caller checks). Problems come back in plain words. */
export async function saveJob(id: string | null, raw: unknown, me: { email: string }): Promise<{ ok: true; id: string } | { ok: false; text: string }> {
  // a step may pick only one of this business's own Claude tasks (decided 2026-12-14)
  const [cat, tasks] = await Promise.all([jobCatalogNow(), taskIds().catch(() => new Set<string>())]);
  const { map, problems } = readMap(raw, { ...cat, tasks });
  if (problems.length) return { ok: false, text: problems.slice(0, 6).join(" ") };
  // a step's own Notion page is checked with Notion now, and its title read from there (never the request's words)
  const own = pagesToCheck(map.steps.map((s) => (s.kind === "model" || s.kind === "action" ? { tools: s.tools, page: s.page } : {})), null);
  const pages = new Map<string, { id: string; label: string }>();
  for (const id of own) {
    const c = await checkPage(id);
    if (!c.ok) return { ok: false, text: `A step's Notion page: ${c.why}` };
    pages.set(id, c.page);
  }
  const withPages = pages.size ? map.steps.map((s) => ((s.kind === "model" || s.kind === "action") && s.page ? { ...s, page: pages.get(s.page.id) ?? s.page } : s)) : map.steps;
  try {
    let before: JobRow | null = null;
    if (id) {
      if (!isUuid(id)) return { ok: false, text: "That job isn't here." };
      const { data, error } = await db().from("job_maps").select(J_COLS).eq("id", id).maybeSingle();
      if (error) return { ok: false, text: missing(error.message) };
      if (!data) return { ok: false, text: "That job isn't here." };
      before = asJob(data as Record<string, unknown>);
    }
    // a step keeps its doer only when the same step had it before (never one named in the request), and a step done by a
    // teammate (slice 3b) takes the teammate's doer and how, checked in code; a teammate's doer never goes to a plain step
    const tm = await resolveTeammates(withPages);
    if (tm.problems.length) return { ok: false, text: tm.problems.slice(0, 6).join(" ") };
    const mates = new Set(tm.steps.flatMap((s) => ((s.kind === "model" || s.kind === "action") && s.teammate ? [s.teammate] : [])));
    const wasMate = new Set((before?.steps ?? []).flatMap((s) => ((s.kind === "model" || s.kind === "action") && s.teammate ? [s.teammate] : [])));
    const had = new Map((before?.steps ?? []).flatMap((s) => ("doer" in s && s.doer && !wasMate.has(s.doer) ? [[s.key, s.doer] as const] : [])));
    const hadB = new Map((before?.steps ?? []).flatMap((s) => (s.kind === "compare" && s.doerB ? [[s.key, s.doerB] as const] : [])));
    const steps = await settleDoers(tm.steps.map((s) => (s.kind === "model" || s.kind === "action" ? (s.teammate ? s : { ...s, doer: had.get(s.key) }) : s.kind === "picture" || s.kind === "video" ? { ...s, doer: had.get(s.key) } : s.kind === "compare" ? { ...s, doer: had.get(s.key), doerB: hadB.get(s.key) } : s)), me.email, mates);
    // saving is the grant: a Claude task a step names is switched on so its starts run (never by a request, only this save)
    await enableTasks(steps.flatMap((s) => (s.kind === "claude" ? [s.task] : [])));
    // the recap layout (run recaps slice 2): the editor sends it; a save that names none (a chat's Save changes) keeps the
    // saved one, cleaned against the new steps. Written only once there is one, so a save works before its migration.
    const sent = !!raw && typeof raw === "object" && "recap" in raw;
    const recap = cleanRecap(sent ? map.recap : before?.recap, steps);
    // the coordinator setting (jobs unblock slice 3): written once it differs from where every job starts, or was saved
    // before, so a save works before its migration; a save that names none keeps the saved one
    const coordinator = map.coordinator ?? before?.coordinator ?? COORD_START;
    const coordSaved = !!before && JSON.stringify(before.coordinator) !== JSON.stringify(COORD_START);
    const coordCols = coordSaved || JSON.stringify(coordinator) !== JSON.stringify(COORD_START) ? { coordinator } : {};
    const row = { title: map.title, why: map.why || null, ...(map.department || before?.department ? { department: map.department || null } : {}), ...(recap || before?.recap ? { recap } : {}), ...coordCols, steps, budget_usd: map.budgetUsd, updated_at: new Date().toISOString(), start: map.start ?? BY_HAND };
    if (before) {
      const { error } = await db().from("job_maps").update({ ...row, version: before.version + 1 }).eq("id", before.id).eq("version", before.version);
      if (error) return { ok: false, text: missing(error.message) };
      await audit(me, "save_job", before.id, { title: map.title, steps: steps.length, version: before.version + 1 });
      return { ok: true, id: before.id };
    }
    const { data, error } = await db().from("job_maps").insert({ ...row, created_by: me.email }).select("id").single();
    if (error || !data) return { ok: false, text: missing(error?.message ?? "Not saved.") };
    await audit(me, "save_job", data.id as string, { title: map.title, steps: steps.length, version: 1 });
    return { ok: true, id: data.id as string };
  } catch (e) {
    return { ok: false, text: (e instanceof Error ? e.message : String(e)).slice(0, 300) };
  }
}

/** Takes a job off the list (its runs stay readable). */
export async function archiveJob(id: string, me: { email: string }): Promise<{ ok: boolean; text: string }> {
  if (!isUuid(id)) return { ok: false, text: "That job isn't here." };
  const { error } = await db().from("job_maps").update({ state: "archived", updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return { ok: false, text: missing(error.message) };
  await audit(me, "archive_job", id, {});
  return { ok: true, text: "Archived." };
}

/** One of the business's saved jobs still on the list (merge jobs, decided 2026-12-27: the job a chat folds in), or null. */
export async function readyJob(id: string): Promise<JobRow | null> {
  if (!isUuid(id)) return null;
  const { data, error } = await db().from("job_maps").select(J_COLS).eq("id", id).eq("state", "ready").maybeSingle();
  return error || !data ? null : asJob(data as Record<string, unknown>);
}

/** The business's other saved jobs, newest saved first, for a chat that may name one to merge (merge jobs slice 2). Reads only. */
export async function otherJobs(not: string, limit: number): Promise<JobRow[]> {
  const { data, error } = await db().from("job_maps").select(J_COLS).eq("state", "ready").neq("id", not).order("updated_at", { ascending: false }).limit(limit);
  return error ? [] : (data ?? []).map((r) => asJob(r as Record<string, unknown>));
}

/** Puts an archived job back on the list, as it was (merge jobs, decided 2026-12-27: Bring it back). Audited. */
export async function restoreJob(id: string, me: { email: string }): Promise<{ ok: boolean; text: string }> {
  if (!isUuid(id)) return { ok: false, text: "That job isn't here." };
  const { data, error } = await db().from("job_maps").update({ state: "ready", updated_at: new Date().toISOString() }).eq("id", id).eq("state", "archived").select("id");
  if (error) return { ok: false, text: missing(error.message) };
  if (!data?.length) return { ok: false, text: "That job isn’t archived any more." };
  await audit(me, "restore_job", id, {});
  return { ok: true, text: "Brought back." };
}

// ---- Scheduled starts (slice 2, part 2)

/**
 * Claims each job whose schedule came due in the last hour, once (only when later than its last claimed start), and
 * returns them. The caller starts each through startRun, which runs preflight like a start by hand.
 */
export async function claimDueStarts(now: number, tz: string): Promise<{ id: string; title: string; at: number }[]> {
  const { data, error } = await db().from("job_maps").select("id, title, start, last_fired_at").eq("state", "ready").eq("start->>type", "schedule").limit(100);
  if (error) return []; // before the migration there are no scheduled jobs
  const out: { id: string; title: string; at: number }[] = [];
  for (const j of (data ?? []) as { id: string; title: string; start: unknown; last_fired_at: string | null }[]) {
    const at = startsBetween(readStart(j.start).start, now - 60 * 6e4, now, tz).filter((t) => claimable(t, j.last_fired_at)).at(-1);
    if (!at) continue;
    const iso = new Date(at).toISOString();
    let q = db().from("job_maps").update({ last_fired_at: iso }).eq("id", j.id);
    q = j.last_fired_at ? q.eq("last_fired_at", j.last_fired_at) : q.is("last_fired_at", null);
    const { data: got } = await q.select("id");
    if (got?.length) out.push({ id: j.id, title: j.title, at });
  }
  return out;
}

/** Saves why a scheduled start didn't go (or clears it), for the job's page. */
export async function noteStart(jobId: string, note: string | null): Promise<void> {
  await db().from("job_maps").update({ start_note: note ? note.slice(0, 600) : null }).eq("id", jobId);
}

// ---- Starting and moving a run

/** Starts a run after preflight. Problems come back one per step, each with its fix; nothing starts then. */
export async function startRun(jobId: string, practice: boolean, facts: PreflightFacts, me: { email: string }, origin: string,
  /** An event start (job starts slice 1): the kept event and code's line for it, written on the run. */
  from?: { event: string; label: string }): Promise<{ ok: true; runId: string } | { ok: false; text: string; problems?: Problem[] }> {
  const got = await getJob(jobId);
  if (!got) return { ok: false, text: "That job isn't here." };
  if ("missing" in got) return { ok: false, text: got.missing };
  const map = mapOf(got.job);
  // the desk files its steps look at (picture references slice 2): read here, so every start checks them, by hand or on schedule
  const usesDesk = map.steps.some((s) => deskIdsOf(s).length > 0);
  const desk = usesDesk ? await deskKinds(jobId) : null;
  // the Notion pages its steps write under (every connector tool in jobs slice 2): checked with Notion before a real start
  const writesPages = !practice && map.steps.some((s) => (s.kind === "model" || s.kind === "action") && s.tools.includes(NOTION_REPORT));
  const notionDefault = writesPages ? await defaultJobPage().catch(() => null) : undefined;
  const notionReach = writesPages ? await reachPages(pagesToCheck(map.steps.map((s) => (s.kind === "model" || s.kind === "action" ? { tools: s.tools, page: s.page } : {})), notionDefault ?? null)) : undefined;
  const problems = preflight(map, { ...facts, ...(usesDesk ? { desk: desk ?? new Map() } : {}), ...(writesPages ? { notionDefault, notionReach } : {}) }, practice, await jobCatalogNow());
  if (problems.length) return { ok: false, text: "Fix these first, then start again.", problems };
  const { count, error: ce } = await db().from("job_map_runs").select("id", { count: "exact", head: true }).eq("state", "running");
  if (ce) return { ok: false, text: missing(ce.message) };
  if ((count ?? 0) >= JOBMAP_CAPS.activeRuns) return { ok: false, text: `At most ${JOBMAP_CAPS.activeRuns} job runs go at once. Stop one or let one finish.` };
  if (got.runs.some((r) => r.state === "running" && r.practice === practice)) return { ok: false, text: practice ? "A practice run of this job is already going." : "This job is already running." };
  const { data: run, error } = await db().from("job_map_runs").insert({ job_id: jobId, version: got.job.version, practice, steps: got.job.steps, budget_usd: got.job.budget_usd, started_by: me.email, ...(from ? { start_event: from.event, start_label: from.label } : {}) }).select("id").single();
  if (error || !run) return { ok: false, text: missing(error?.message ?? "Not started.") };
  const { error: se } = await db().from("job_map_steps").insert(map.steps.map((s, idx) => ({ run_id: run.id, key: s.key, idx })));
  if (se) { await db().from("job_map_runs").delete().eq("id", run.id); return { ok: false, text: se.message }; }
  await audit(me, practice ? "start_job_practice" : "start_job", jobId, { run: run.id, steps: map.steps.length, ...(from ? { event: from.event } : {}) });
  await advance(run.id as string, origin);
  return { ok: true, runId: run.id as string };
}

/** The note every step of a run an event or another app started gets (job starts slices 1 and 2); null once the event row is gone (30 days). */
async function startedOf(eventId: string): Promise<string | null> {
  const { data } = await db().from("inbound_events").select("facts").eq("id", eventId).maybeSingle();
  const f = data?.facts as StartFacts | undefined;
  return f && typeof f === "object" && f.type && f.ids && f.numbers ? startedNote(f) : null;
}

async function loadRun(runId: string): Promise<{ run: RunRow; rows: StepRow[] } | null> {
  const [r, s] = await Promise.all([
    db().from("job_map_runs").select(R_COLS).eq("id", runId).maybeSingle(),
    db().from("job_map_steps").select(S_COLS).eq("run_id", runId).order("idx"),
  ]);
  if (r.error || s.error || !r.data) return null;
  return { run: asRun(r.data as Record<string, unknown>), rows: (s.data ?? []).map((x) => asStep(x as Record<string, unknown>)) };
}
const rowsOf = (rows: readonly StepRow[]): RunStepRow[] => rows.map((r) => ({ key: r.key, idx: r.idx, state: r.state, value: r.value }));
const now = () => new Date().toISOString();

/**
 * Moves a run on: settles steps holding on cards, starts every step that may start (the owner's steps wait for them, code
 * steps work out their number at once, model and tool steps are queued as work), and ends the run when every step is done.
 * Safe to call again: every change is conditional on the state it saw.
 */
export async function advance(runId: string, origin: string): Promise<RunState | null> {
  // Pause after this step (run feed slice 2): steps working now finish and cards still settle, but nothing new starts
  const paused = await pausedRun(runId);
  for (let pass = 0; pass < JOBMAP_CAPS.steps + 2; pass++) {
    const got = await loadRun(runId);
    if (!got) return null;
    const { run, rows } = got;
    if (run.state !== "running") return run.state === "done" ? "done" : "stopped";
    const map = mapOf({ title: "", why: null, budget_usd: run.budget_usd, steps: run.steps });
    let changed = await settleHolding(rows, run.steps);
    const values = new Map(rows.map((r) => [r.key, r.value]));
    for (const key of paused ? [] : startable(map, rowsOf(rows))) {
      const s = map.steps.find((x) => x.key === key)!;
      const row = rows.find((r) => r.key === key)!;
      if (s.kind === "you") {
        // a pick from an earlier step's lines (decided 2026-12-15): nothing to pick from blocks it, in plain words
        const none = s.ask === "pick" && s.from && !pickChoices(s, rows).length;
        changed = (await move(row.id, "waiting", none
          ? { state: "blocked", why: `${PICK_NONE} ${(map.steps.findIndex((x) => x.key === s.from) + 1) || ""}`.trim(), started_at: now(), ended_at: now() }
          : { state: "yours", started_at: now() })) || changed;
      } else if (s.kind === "code") {
        const v = calc(s.op, operandValue(s.a, values), operandValue(s.b, values));
        changed = (await move(row.id, "waiting", v === null
          ? { state: "blocked", why: "An earlier number is missing, or it would divide by 0.", started_at: now(), ended_at: now() }
          : { state: "done", value: v, output: `${v}${s.unit ? ` ${s.unit}` : ""}`, started_at: now(), ended_at: now() })) || changed;
      } else if (await move(row.id, "waiting", { state: "queued", started_at: now() })) {
        changed = true;
        const jobId = await enqueue("jobmap_step", { stepId: row.id }, `jobmap:${row.id}:${Date.now()}`);
        if (jobId) await kick(origin, jobId);
      }
    }
    if (!changed) {
      const state = runStateOf(map, rowsOf(rows));
      if (state === "done") {
        const { data: ended } = await db().from("job_map_runs").update({ state: "done", ended_at: now() }).eq("id", run.id).eq("state", "running").select("id");
        // the run's one short summary for its cards (clearer run cards slice 2), only from the call that ended it
        if (ended?.length) await queueRunSummary(run.id, origin);
      }
      return state;
    }
  }
  return null;
}

async function move(stepId: string, from: StepState, patch: Record<string, unknown>): Promise<boolean> {
  const { data } = await db().from("job_map_steps").update(patch).eq("id", stepId).eq("state", from).select("id");
  return !!data?.length;
}

/**
 * Steps holding on cards: done once every card is applied, blocked when one is turned down, expired, refused or failed.
 * A Claude task step holds on its session: done with the result finish_run saved, blocked when it failed or sent nothing.
 */
async function settleHolding(rows: readonly StepRow[], steps: readonly JobStep[] = []): Promise<boolean> {
  const claude = new Set(steps.filter((s) => s.kind === "claude").map((s) => s.key));
  const inClaude = rows.filter((r) => r.state === "holding" && claude.has(r.key) && r.agent_run_id);
  let moved = false;
  if (inClaude.length) {
    const sessions = await sessionsOf(inClaude.map((r) => r.agent_run_id!)).catch(() => ({} as Record<string, ClaudeSession>));
    for (const r of inClaude) {
      const t = claudeStepOutcome(sessions[r.agent_run_id!] ?? null);
      if (t.state === "holding") continue;
      moved = (await move(r.id, "holding", t.state === "done" ? { state: "done", output: t.output, ended_at: now() } : { state: "blocked", why: t.why, ended_at: now() })) || moved;
    }
  }
  const holding = rows.filter((r) => r.state === "holding" && r.action_ids.length);
  if (!holding.length) return moved;
  const { data } = await db().from("agent_actions").select("id, status").in("id", holding.flatMap((r) => r.action_ids));
  const status = new Map((data ?? []).map((a) => [a.id as string, a.status as string]));
  let changed = false;
  for (const r of holding) {
    const h = holdOf(r.action_ids.map((id) => status.get(id) ?? "missing").filter((s) => s !== "missing"));
    if (h.state === "holding") continue;
    changed = (await move(r.id, "holding", h.state === "done" ? { state: "done", ended_at: now() } : { state: "blocked", why: h.why, ended_at: now() })) || changed;
  }
  return changed || moved;
}

// ---- One model or tool step (the jobmap_step job)

export const readStepPayload = (p: unknown): { stepId: string } | null => {
  const o = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
  return isUuid(o.stepId) ? { stepId: o.stepId } : null;
};

/** Runs one queued model or tool step through withRun as its hidden doer, checks it's done, and moves the run on. */
export async function runJobStep(stepId: string, origin: string): Promise<{ failed?: boolean; outcome: string; runId?: string }> {
  const { data: claimed } = await db().from("job_map_steps").update({ state: "doing" }).eq("id", stepId).eq("state", "queued").select(S_COLS);
  if (!claimed?.length) return { outcome: "That step isn't waiting to run any more." };
  const row = asStep(claimed[0] as Record<string, unknown>);
  const got = await loadRun(row.run_id);
  if (!got || got.run.state !== "running") { await move(stepId, "doing", { state: "blocked", why: "The run stopped.", ended_at: now() }); return { outcome: "The run stopped." }; }
  const { run, rows } = got;
  const attempts = row.attempts + 1;
  const idx = run.steps.findIndex((s) => s.key === row.key);
  const s = run.steps[idx];
  const block = async (why: string, patch: Record<string, unknown> = {}) => {
    await db().from("job_map_steps").update({ state: "blocked", why: why.slice(0, 400), attempts, ended_at: now(), ...patch }).eq("id", stepId).eq("state", "doing");
    await advance(run.id, origin);
    return { failed: true, outcome: why.slice(0, 300) };
  };
  // a Claude task step (decided 2026-12-14) has no hidden doer: its task's own row is the run's agent
  if (s?.kind === "claude") return runClaudeStep(run, row, s, idx, attempts, rows, block, origin);
  if (!s || (s.kind !== "model" && s.kind !== "action" && s.kind !== "picture" && s.kind !== "compare" && s.kind !== "video") || !s.doer || (s.kind === "compare" && !s.doerB)) return block("This step has no doer. Save the job's map again.");
  const cap = stepCap(run.budget_usd, run.spent_usd);
  if (cap === null) return block(`The job's $${run.budget_usd.toFixed(2)} budget is spent. Raise it on Edit map, then run the step again.`);
  const titles = new Map(run.steps.map((x) => [x.key, x.title]));
  // files the steps it waits on handed on (jobs slice 5a): a model step gets each one's line, never the file
  const files = await stepFiles(run.id, s.waitsOn.filter((k) => { const x = run.steps.find((y) => y.key === k); return !!x && givesPictures(x); }));
  const linesOf = (k: string) => files.filter((f) => f.stepKey === k).map(fileLine).join("\n");
  const inputs = s.waitsOn.map((k) => rows.find((r) => r.key === k)).filter((r): r is StepRow => !!r && r.state === "done" && !!(r.output || linesOf(r.key))).map((r) => ({ title: titles.get(r.key) ?? r.key, output: [r.output ?? "", linesOf(r.key)].filter(Boolean).join("\n") }));
  if (s.kind === "video") return runVideoStep(run, row, s as VideoStep & { doer: string }, attempts, cap, inputs, files, block, origin);
  if (s.kind === "picture") return runPictureStep(run, row, s as PictureStep & { doer: string }, attempts, cap, inputs, files, block, origin);
  const tz = await orgTz();
  const d = localDate(tz, 0);
  if (s.kind === "compare") return runCompareStep(run, row, s as CompareStep & { doer: string; doerB: string }, { n: idx + 1, today: `${dayTitle(d)}, ${d} (${tz} time)` }, attempts, cap, inputs, block, origin);
  const own = doerSpec(s);
  // a step that writes a Notion page and names none writes under the default on Connections › Notion, read now
  const reportPage = own.reportPage ?? (own.tools.includes(NOTION_REPORT) ? await defaultJobPage().catch(() => null) : null);
  const spec: AgentSpec = { ...own, reportPage, limits: { maxSteps: RUN_LIMITS.maxSteps.default, maxCostUsd: cap } };
  // files it reads (picture references slice 3): read, counted and priced in code before the run
  const reading = s.kind === "model" && s.reads?.length ? await readsFor(run, s, idx + 1, files) : null;
  if (typeof reading === "string") return block(reading);
  if (reading && reading.usd > cap) return block(`Reading its files would cost about $${reading.usd.toFixed(2)}, more than the $${cap.toFixed(2)} this step may spend.`);
  // a tool step goes on in batches by itself when it has more cards than one run may stage (decided 2026-12-16): the
  // cards earlier batches staged are kept on the row (previews, and action_ids on a real run), written by code
  const earlier: Preview[] = s.kind === "action" ? (row.previews ?? []).filter((p) => !p.refused) : [];
  const batch = batchOf(earlier.length, MAX_ACTIONS, row.why);
  const already = new Set(earlier.flatMap((p) => (p.target ? [p.target] : [])));
  // gaps and questions (jobs unblock slice 2): one question a try, at most JOB_ASK_CAPS.perStepRun for the step in this run;
  // the answer comes back fenced as the owner's words. ask_you only holds the question: code saves it after a finished run.
  const asks = await asksOf([stepId]).catch(() => ({ ok: false, by: new Map() }));
  const prior: StepAsk | null = asks.by.get(stepId)?.ask ?? null;
  const canAsk = asks.ok && (prior?.n ?? 0) < JOB_ASK_CAPS.perStepRun;
  // the coordinator's note from its last look (jobs unblock slice 3) goes into this try fenced, like an owner's answer
  const coordNote = readAgain(row.why);
  // the owner's note to this step before it started (run feed slice 2), fenced as their words
  // and the owner's saved rules for the job's department and the job (saved rules slice 1), fenced as their words
  const [ownerNote, rules] = await Promise.all([stepNoteOf(stepId), rulesForStep(run.job_id, stepId).catch(() => null)]);
  const answer = row.why?.startsWith(ANSWERED) && prior?.answer ? answerNote(prior) : coordNote ? againNote(coordNote) : null;
  let asked: { question: string; options: string[]; why: string | null } | null = null;
  const askTool: ToolDef = {
    id: ASK_YOU, label: "Ask the owner one question", kind: "report", group: "desk", trusted: true, needs: [], costUsd: 0,
    detail: `Asks the owner one short question (at most ${JOB_ASK_CAPS.questionChars} characters) about a fact only they have. Give 2 to ${JOB_ASK_CAPS.maxOptions} short options split with |, or none for a typed answer. Never for a password, card number, key or code. Saved after you finish; their answer comes in your next try`,
    params: [
      { name: "question", type: "text", maxLength: JOB_ASK_CAPS.questionChars, description: "The question, short enough to read on a phone." },
      { name: "options", type: "text", maxLength: JOB_ASK_CAPS.maxOptions * (JOB_ASK_CAPS.optionChars + 3), optional: true, description: "2 to 4 short answers split with |, or leave out for a typed answer." },
      { name: "why", type: "text", maxLength: JOB_ASK_CAPS.whyChars, optional: true, description: "Why the step needs it, in a sentence." },
    ],
    collect: (input, held) => {
      if (held.length || asked) return { problem: "one question a try" };
      const q = cleanAsk(input);
      if ("problem" in q) return q;
      asked = q;
      return { row: { question: q.question } };
    },
    deliver: async () => "held for the owner",
  };
  // a finished model step of a real run may suggest one rule (saved rules slice 3): held here, saved by code only once the step
  // is done, on the job's department page (or its own) for the owner's Keep. Words only: it changes nothing until kept.
  const canSuggest = s.kind === "model" && !run.practice;
  let suggested: { text: string; why: string } | null = null;
  const suggestTool: ToolDef = {
    id: SUGGEST_RULE, label: "Suggest a rule for next time", kind: "report", group: "desk", trusted: true, needs: [], costUsd: 0,
    detail: SUGGEST_RULE_WORDS,
    params: [
      { name: "rule", type: "text", maxLength: RULE_CAPS.ruleChars, description: "The rule, one short line in the owner's voice." },
      { name: "why", type: "text", maxLength: 200, description: "What in this run showed it, in a sentence." },
    ],
    collect: (input, held) => {
      if (held.length || suggested) return { problem: "one suggestion a run" };
      const text = String(input.rule ?? "").trim();
      if (!text) return { problem: "say the rule" };
      suggested = { text, why: String(input.why ?? "") };
      return { row: { rule: text.slice(0, RULE_CAPS.ruleChars) } };
    },
    deliver: async () => "held for the owner's Keep",
  };
  const askingRules = askRules({ missing: missingOf(s), canAsk });
  // what started the run (job starts slice 1): the event's named fields, read from its kept row, fenced as data
  const started = run.start_event ? await startedOf(run.start_event) : null;
  // the numbers those steps got in this run (their tools', a calculation's, the owner's), so do_math can compare them
  const given = await givenFor(run.steps, rows.filter((r) => s.waitsOn.includes(r.key) && r.state === "done"));
  const prompt = (reading?.before ?? "") + stepPrompt({ started, rules, given, asking: askingRules, answer, note: ownerNote ? noteFence(ownerNote) : null, job: (await jobTitle(run.job_id)) ?? "this job", step: s, n: idx + 1, of: run.steps.length, today: `${dayTitle(d)}, ${d} (${tz} time)`, inputs, practice: run.practice, again: row.attempts || row.why?.startsWith(SENT_BACK) ? row.why : null, feedsPick: run.steps.some((x) => x.kind === "you" && x.ask === "pick" && x.from === s.key), ...(s.kind === "action" ? { perRun: MAX_ACTIONS, batch: { n: batch, earlier: earlier.map((p) => p.title) } } : {}) });
  let out: Awaited<ReturnType<typeof runExplore>> | null = null;
  try {
    const res = await withRun(s.doer, run.practice ? PRACTICE_TRIGGER : JOBMAP_TRIGGER, async (runId) => {
      await db().from("job_map_steps").update({ agent_run_id: runId }).eq("id", stepId);
      // a practice run delivers nothing (its actions stay staged, shown as previews); a real one proposes at the gateway
      const extra = [...(canAsk ? [ASK_YOU] : []), ...(canSuggest ? [SUGGEST_RULE] : [])];
      const r = await runExplore(extra.length ? { ...spec, tools: [...new Set([...spec.tools, ...extra])] } : spec, { agentId: s.doer!, runId, prompt, deliver: !run.practice, trying: run.practice, chat: true, brief: false, resultChars: JOBMAP_CAPS.outputChars, ...(extra.length ? { tools: { ...TOOLS, ...(canAsk ? { [ASK_YOU]: askTool } : {}), ...(canSuggest ? { [SUGGEST_RULE]: suggestTool } : {}) } } : {}), ...(already.size ? { already } : {}), ...(given.length ? { given } : {}), ...(reading?.attach.length ? { attach: reading.attach } : {}) });
      // no brief here: a brief rewrites finish's result into one summary line, so the DONE line and the list the next
      // step needs would be lost (found in the first real practice run, 2026-12-13)
      out = r;
      return { status: r.status, summary: r.summary, tokensIn: r.tokensIn, tokensOut: r.tokensOut, costUsd: r.costUsd, metrics: r.metrics, ...(r.brief ? { brief: r.brief } : {}) };
    });
    let cost = res.costUsd ?? 0;
    await addSpend(run.id, cost);
    const r = out as Awaited<ReturnType<typeof runExplore>> | null;
    const jobName = (await jobTitle(run.job_id)) ?? "this job";
    // the coordinator's one look (jobs unblock slice 3, decided 2026-12-17): only for a step that isn't done, or a tool step
    // whose proposals the safety check refused, with nothing code can fix. Its move is read in code; null = no look ran.
    const look = async (c: CoordCase, said: string, o: { canAsk: boolean; canGaps: boolean; refused?: readonly { title: string; why: string }[] }) => {
      const got = await lookAt({ jobId: run.job_id, job: jobName, runId: run.id, stepId, doer: s.doer!, stepModel: s.model, cap: Math.max(0, (stepCap(run.budget_usd, run.spent_usd + cost) ?? 0)), step: { title: s.title, instructions: s.instructions, kind: s.kind }, n: idx + 1, of: run.steps.length, case: c, said, calls: (r?.steps ?? []).filter((x) => x.kind === "tool").map((x) => ({ tool: x.tool, ok: x.ok, output: x.output })), refused: o.refused ?? [], canAsk: o.canAsk, canGaps: o.canGaps }).catch(() => null);
      if (!got) return null;
      if (got.usd > 0) { await addSpend(run.id, got.usd); cost += got.usd; }
      return got.move;
    };
    // a look's Try again: the step goes back in the queue with the note, which its next try gets fenced
    const again = async (m: Extract<Move, { move: "again" }>, patch: Record<string, unknown>) => {
      await db().from("job_map_steps").update({ state: "queued", why: againWhy(m.note), attempts, ...patch, cost_usd: row.cost_usd + cost }).eq("id", stepId).eq("state", "doing");
      const jobId = await enqueue("jobmap_step", { stepId }, `jobmap:${stepId}:coord:${Date.now()}`);
      if (jobId) await kick(origin, jobId);
      return { outcome: `The coordinator sent it back with a note: ${m.note.slice(0, 200)}`, runId: res.runId };
    };
    if (res.status !== "ok" || !r || !r.finished) {
      const why = `The run ${res.status === "skipped" ? "was skipped" : "didn't finish"}: ${res.summary.slice(0, 240)}`;
      const m = res.status === "ok" ? await look("stuck", `${why}
${r?.result ?? ""}`, { canAsk: false, canGaps: false }) : null;
      if (m?.move === "again") return again(m, {});
      return block(why, { cost_usd: row.cost_usd + cost, agent_run_id: res.runId });
    }
    // an action step with truly nothing to propose: done with its why, only when it staged nothing at all
    const none = s.kind === "action" && !r.actions.length ? readNothing(r.result) : null;
    // this run's cards, added to the earlier batches' (a real run's ids come from the gateway's rows for this run)
    const mine = s.kind === "action" ? r.actions.map((a) => previewOf(a, TOOLS[a.tool]?.label ?? a.tool)) : [];
    // what the safety check refused before a card was made, kept beside the cards so the step can say so: each batch
    // replaces the last one's, since it tries them again (changes list, decided 2026-12-17)
    const refusedNow: Preview[] = s.kind === "action" ? notMadeOf(r.steps, (t) => TOOLS[t]?.kind === "action", (t) => TOOLS[t]?.label ?? t).map((n) => ({ tool: s.action, title: n.title, lines: [], refused: n.why })) : [];
    const allPreviews = [...[...earlier, ...mine].slice(0, JOBMAP_CAPS.batches * MAX_ACTIONS), ...refusedNow];
    // a card the gateway found already open for the same thing (an earlier run's) counts too: the step holds on it
    const myIds = s.kind === "action" && !run.practice ? [...((await db().from("agent_actions").select("id").eq("run_id", res.runId).limit(MAX_ACTIONS * 2)).data ?? []).map((a) => a.id as string), ...r.actions.flatMap((a) => (a.status === "duplicate" && a.actionId ? [a.actionId] : []))] : [];
    const allIds = [...new Set([...row.action_ids, ...myIds])];
    const kept = s.kind === "action" ? { previews: allPreviews, action_ids: allIds } : {};
    if (none && earlier.length) {
      // a later batch with nothing left: the step is done with the cards the earlier batches made
      r.result = `DONE\n${none.why}`;
    } else if (none) {
      await db().from("job_map_steps").update({ state: "done", output: NOTHING_WORDS(none.why), attempts, why: null, cost_usd: row.cost_usd + cost, ended_at: now() }).eq("id", stepId).eq("state", "doing");
      await advance(run.id, origin);
      return { outcome: NOTHING_WORDS(none.why), runId: res.runId };
    }
    let done = readDone(r.result);
    // a result longer than a step may hand on isn't cut silently before the next step: the run was asked for a shorter one
    // (runner.ts resultChars), and one more try asks again. A tool step's cards are its work, so its words are only cut, marked
    const tooLong = s.kind === "model" && done.done && done.output.length > JOBMAP_CAPS.outputChars;
    if (tooLong) done = { done: false, why: `your result was ${done.output.length.toLocaleString("en-US")} characters, and the most a step may hand on is ${JOBMAP_CAPS.outputChars.toLocaleString("en-US")}. Keep every item, in shorter lines.`, output: done.output };
    const earlierWords = earlier.length ? `\n\nEarlier batches of this step staged ${earlier.length} ${earlier.length === 1 ? "card" : "cards"}:\n${earlier.map((p) => `- ${p.title}`).join("\n")}` : "";
    const gaps = done.done ? done.gaps ?? [] : [];
    const output = handOn(done.output, gapsWords(gaps) + earlierWords);
    // the step waits on the owner's answer (jobs unblock slice 2): saved with its state in one write, so before the
    // migration the write fails and the step goes on as before
    const hold = async (q: { question: string; options: string[]; why: string | null }, from: StepAsk["from"]) => {
      if (!(await askRoom())) return null;
      const ask: StepAsk = { ...q, at: now(), n: (prior?.n ?? 0) + 1, from };
      const { error } = await db().from("job_map_steps").update({ state: "yours", why: `${NEEDS_YOU} ${q.question}`.slice(0, 400), ask, ...(gaps.length ? { gaps } : {}), output, attempts, ...kept, cost_usd: row.cost_usd + cost }).eq("id", stepId).eq("state", "doing");
      if (error) return null;
      await advance(run.id, origin);
      return { outcome: `${NEEDS_YOU} ${q.question}`, runId: res.runId };
    };
    // more to read than one run may (docs/result-pages.md): another try reads the same, so it blocks now, not your fault
    if (!done.done && r.readCapHit) return block(`${TOO_MUCH_TO_READ} ${done.why}`, { output, cost_usd: row.cost_usd + cost });
    // it staged cards and has more (at the card cap or out of turns): the next batch starts by itself, with a fresh try
    const go = s.kind === "action" ? nextBatch({ staged: r.actions.length, perRun: MAX_ACTIONS, done: done.done, batch }) : null;
    if (go === "full") return block(BATCHES_FULL(allPreviews.length), { output, ...kept, cost_usd: row.cost_usd + cost });
    if (go === "more") {
      if (!run.practice) {
        const { data: acts } = await db().from("agent_actions").select("status").in("id", allIds.length ? allIds : ["00000000-0000-0000-0000-000000000000"]);
        const h = holdOf((acts ?? []).map((a) => a.status as string));
        if (h.state === "blocked") return block(h.why, { output, ...kept, cost_usd: row.cost_usd + cost });
      }
      await db().from("job_map_steps").update({ state: "queued", why: nextBatchWhy(batch + 1), attempts: 0, output, ...kept, cost_usd: row.cost_usd + cost }).eq("id", stepId).eq("state", "doing");
      const jobId = await enqueue("jobmap_step", { stepId }, `jobmap:${stepId}:b${batch + 1}:${Date.now()}`);
      if (jobId) await kick(origin, jobId);
      return { outcome: `Staged ${r.actions.length} cards; batch ${batch + 1} of this step starts next.`, runId: res.runId };
    }
    if (!done.done) {
      // what actually stopped it, read from the run before the model's words (jobs unblock slice 1, decided 2026-12-17):
      // a fix code can name blocks with that fix; a busy browser waits for the scheduler's next round, at most twice
      const facts = await unstickFacts();
      const cause = stuckOf({ calls: r.steps, conns: facts.conns, sites: facts.sites });
      if (cause?.kind === "busy" && busyWaits(row.why) < UNSTICK_CAPS.busyWaits) {
        const n = busyWaits(row.why) + 1;
        await db().from("job_map_steps").update({ state: "queued", why: busyWhy(n), attempts, output, ...kept, cost_usd: row.cost_usd + cost }).eq("id", stepId).eq("state", "doing");
        await enqueue("jobmap_step", { stepId }, `jobmap:${stepId}:busy${n}:${Date.now()}`, Date.now() + UNSTICK_CAPS.busyWaitMs);
        return { outcome: busyWhy(n), runId: res.runId };
      }
      if (cause) return block(fixWhy(cause, done.why), { output, ...kept, cost_usd: row.cost_usd + cost });
      // it asked the owner a question: the step waits on the answer instead of blocking
      const q = asked as { question: string; options: string[]; why: string | null } | null;
      if (q) { const held = await hold(q, "step"); if (held) return held; }
      const notDone = tooLong ? `${TOO_LONG_TO_HAND_ON} ${done.why}` : `Not done: ${done.why}`;
      // the coordinator looks once: try again with a note, carry on with gaps, ask, suggest new directions, or stop
      const m = lookable(notDone) || tooLong ? await look("stuck", r.result || done.why, { canAsk, canGaps: s.kind === "model" }) : null;
      if (m?.move === "again") return again(m, { output, ...kept });
      if (m?.move === "ask") { const held = await hold({ question: m.question, options: m.options, why: m.why }, "step"); if (held) return held; }
      if (m?.move === "gaps") {
        if (missingOf(s) === "ask") { const held = await hold(gapAsk(m.gaps), "gap"); if (held) return held; }
        else {
          const withGaps = handOn(output, gapsWords(m.gaps));
          await db().from("job_map_steps").update({ state: s.kind === "model" && s.check ? "yours" : "done", output: withGaps, attempts, why: null, cost_usd: row.cost_usd + cost, ...(s.kind === "model" && s.check ? {} : { ended_at: now() }) }).eq("id", stepId).eq("state", "doing");
          await db().from("job_map_steps").update({ gaps: m.gaps }).eq("id", stepId).then(() => null, () => null);
          await advance(run.id, origin);
          return { outcome: `Done, with gaps (the coordinator's call): ${m.gaps.join("; ").slice(0, 200)}`, runId: res.runId };
        }
      }
      if (m) return block(notDone, { output, ...kept, cost_usd: row.cost_usd + cost });
      // one more try only when code has a new note for it (too long, no DONE line): never the same thing again
      if (triesAgain(done.why, tooLong) && attempts <= JOBMAP_CAPS.retries) {
        await db().from("job_map_steps").update({ state: "queued", why: done.why, attempts, output, ...kept, cost_usd: row.cost_usd + cost }).eq("id", stepId).eq("state", "doing");
        const jobId = await enqueue("jobmap_step", { stepId }, `jobmap:${stepId}:${Date.now()}`);
        if (jobId) await kick(origin, jobId);
        return { outcome: `Not done yet, trying once more: ${done.why.slice(0, 200)}`, runId: res.runId };
      }
      return block(tooLong ? `${TOO_LONG_TO_HAND_ON} ${done.why}` : `Not done: ${done.why}`, { output, ...kept, cost_usd: row.cost_usd + cost });
    }
    // done with gaps on a step set to Stop and ask me: the owner says whether to carry on without them
    if (gaps.length && missingOf(s) === "ask") { const held = await hold(gapAsk(gaps), "gap"); if (held) return held; }
    // a tool step the safety check refused some proposals of: the coordinator may send it back once with a note (its cards
    // so far stay, and the runner's already-staged check keeps it from staging them twice); the safety check decides again
    if (s.kind === "action" && refusedNow.length) {
      const m = await look("refused", r.result ?? "", { canAsk: false, canGaps: false, refused: refusedNow.map((x) => ({ title: x.title, why: x.refused ?? "" })) });
      if (m?.move === "again") return again(m, { output, ...kept });
    }
    if (s.kind === "action") {
      if (run.practice) {
        // a practice run delivers nothing, so the runner marks a finished run's staged actions "dropped" (never proposed);
        // those are the previews (found in the first real practice run, 2026-12-13: every tool step blocked here)
        const staged = r.actions.filter((a) => a.status === "staged" || a.status === "dropped");
        if (!staged.length && !earlier.length) return block("It didn't stage anything to propose.", { output, cost_usd: row.cost_usd + cost });
        const previews = [...earlier, ...staged.map((a) => previewOf(a, TOOLS[a.tool]?.label ?? a.tool))].slice(0, JOBMAP_CAPS.batches * MAX_ACTIONS);
        await db().from("job_map_steps").update({ state: "done", output, previews, attempts, why: null, cost_usd: row.cost_usd + cost, ended_at: now() }).eq("id", stepId).eq("state", "doing");
      } else {
        // every batch's cards hold the step, not only this run's
        const { data: acts } = allIds.length ? await db().from("agent_actions").select("id, status").in("id", allIds) : { data: [] };
        const ids = (acts ?? []).map((a) => a.id as string);
        const h = holdOf((acts ?? []).map((a) => a.status as string));
        if (h.state === "blocked") return block(h.why, { output, action_ids: ids, previews: allPreviews, cost_usd: row.cost_usd + cost });
        await db().from("job_map_steps").update({ state: h.state === "done" ? "done" : "holding", output, action_ids: ids, previews: allPreviews, attempts, why: null, cost_usd: row.cost_usd + cost, ...(h.state === "done" ? { ended_at: now() } : {}) }).eq("id", stepId).eq("state", "doing");
      }
    } else if (s.kind === "model" && s.check) {
      // Check it first: the words wait for a person's OK or send-back (a send-back's note stays in why until the OK)
      await db().from("job_map_steps").update({ state: "yours", output, attempts, why: row.why?.startsWith(SENT_BACK) ? row.why : null, cost_usd: row.cost_usd + cost }).eq("id", stepId).eq("state", "doing");
    } else {
      await db().from("job_map_steps").update({ state: "done", output, attempts, why: null, cost_usd: row.cost_usd + cost, ended_at: now() }).eq("id", stepId).eq("state", "doing");
    }
    // Done, with gaps: kept apart for the page and the Recap; before the migration they are only in the output
    if (gaps.length) await db().from("job_map_steps").update({ gaps }).eq("id", stepId).then(() => null, () => null);
    // its one suggested rule, saved only now the step is done; a refusal stops nothing
    const sug = suggested as { text: string; why: string } | null;
    if (canSuggest && sug) await suggestRule({ jobId: run.job_id, from: "run", text: sug.text, reason: sug.why, runId: res.runId, by: `${jobName} · ${s.title}`, tz });
    await advance(run.id, origin);
    return { outcome: res.summary.slice(0, 900), runId: res.runId };
  } catch (e) {
    return block(`The run failed: ${(e instanceof Error ? e.message : String(e)).slice(0, 240)}`);
  }
}

/**
 * A Claude task step (decided 2026-12-14): one run of the task's own row through withRun (its on-duty check, daily budget and
 * run log) that starts the owner's Claude task with a note written in code, earlier steps' outputs fenced as data. The step
 * holds until the session calls finish_run (settleHolding takes its result) or blocks after FINISH.withinHours. A practice
 * run never starts it: the step shows the note it would send. It costs the job's budget nothing: it runs on the owner's
 * Claude plan.
 */
async function runClaudeStep(run: RunRow, row: StepRow, s: ClaudeStep, idx: number, attempts: number, rows: readonly StepRow[], block: (why: string, patch?: Record<string, unknown>) => Promise<{ failed?: boolean; outcome: string; runId?: string }>, origin: string): Promise<{ failed?: boolean; outcome: string; runId?: string }> {
  const [{ data: task }, job, rules] = await Promise.all([db().from("agents").select("name").eq("id", s.task).eq("runs_on", "claude").maybeSingle(), jobTitle(run.job_id), rulesForStep(run.job_id, row.id).catch(() => null)]);
  if (!task) return block(CLAUDE_BLOCK.gone);
  const titles = new Map(run.steps.map((x) => [x.key, x.title]));
  const inputs = s.waitsOn.map((k) => rows.find((r) => r.key === k)).filter((r): r is StepRow => !!r && r.state === "done" && !!r.output).map((r) => ({ title: titles.get(r.key) ?? r.key, output: r.output! }));
  const name = task.name as string;
  const note = (runId: string) => stepFireNote({ task: name, job: job ?? "this job", jobId: run.job_id, step: s.title, n: idx + 1, of: run.steps.length, instructions: s.instructions, inputs, runId, origin, rules });
  if (run.practice) {
    // a practice run delivers nothing: the task is never started, and the step shows the note a real run would send
    const previews: Preview[] = [{ tool: "claude_task", title: `Would start ${name}`, lines: note("(the real run's id)").split("\n").slice(0, 40) }];
    await db().from("job_map_steps").update({ state: "done", output: practiceStepWords(name), previews, attempts, why: null, ended_at: now() }).eq("id", row.id).eq("state", "doing");
    await advance(run.id, origin);
    return { outcome: practiceStepWords(name) };
  }
  let problem: { problem: string; mayHaveStarted?: boolean } | null = null;
  let sent = "";
  try {
    const res = await withRun(s.task, JOBMAP_TRIGGER, async (runId) => {
      await db().from("job_map_steps").update({ agent_run_id: runId }).eq("id", row.id);
      sent = note(runId);
      const got = await fireTask(s.task, runId, sent);
      if ("problem" in got) { problem = got; return { status: "skipped", summary: `[Claude] Not started: ${got.problem}` }; }
      return { status: "ok", summary: `[Claude] Started in Claude: ${got.session.url}. Its result shows here when the session calls finish_run.` };
    });
    const p = problem as { problem: string; mayHaveStarted?: boolean } | null;
    if (p) return block(p.mayHaveStarted ? `${CLAUDE_BLOCK.unknown} ${p.problem.slice(0, 200)}` : `${CLAUDE_BLOCK.notStarted} ${p.problem.slice(0, 240)}`, { agent_run_id: res.runId });
    if (res.status !== "ok") return block(`The run was skipped: ${res.summary.slice(0, 240)}`, { agent_run_id: res.runId });
    // what OPERATOR sent stays on the step (the job page folds it), as words code wrote
    const previews: Preview[] = [{ tool: "claude_task", title: `Sent to ${name}`, lines: sent.split("\n").slice(0, 60) }];
    await db().from("job_map_steps").update({ state: "holding", agent_run_id: res.runId, previews, attempts, why: null }).eq("id", row.id).eq("state", "doing");
    await advance(run.id, origin);
    return { outcome: res.summary.slice(0, 900), runId: res.runId };
  } catch (e) {
    return block(`The run failed: ${(e instanceof Error ? e.message : String(e)).slice(0, 240)}`);
  }
}

/**
 * A picture step (jobs slice 5a): one run of its hidden doer through withRun, which makes each picture on the business's own
 * key for the model's provider and keeps it in OPERATOR. Earlier steps' words go in as notes; earlier pictures go in only to
 * a model that looks at them. The cost is worked out in code before (inside the step's cap) and after (from the provider's
 * own counts). Nothing is posted or sent, in a practice run or a real one.
 */
type Attach = NonNullable<Parameters<typeof runExplore>[1]["attach"]>[number];

/**
 * The files a model step reads (picture references slice 3, decided 2026-12-15): its desk files, then the files of the
 * earlier steps it names, in that order. The first READ_CAPS.perStep go in: PDFs and pictures as real files to a model in
 * FILE_READERS, text files as fenced words; every other file, and any past the cap, as its name only. Pages and tokens are
 * counted in code and priced on the model's own price before the run. Returns why it can't run, or what goes in.
 */
async function readsFor(run: RunRow, s: ModelStep, n: number, files: (JobFile & { path: string })[]): Promise<string | { attach: Attach[]; before: string; usd: number }> {
  const reads = s.reads ?? [];
  const deskIds = reads.filter((r) => isDeskId(r));
  const desk = (await deskFilesById(run.job_id, deskIds)).filter((f) => f.kind !== "video");
  if (desk.length < deskIds.length) return `Step ${n} reads a desk file that's gone. Pick another on Edit map.`;
  const titles = new Map(run.steps.map((x, i) => [x.key, `step ${i + 1}, ${x.title}`]));
  const all = [
    ...desk.map((f) => ({ name: f.name, kind: f.kind as string, type: f.type, path: f.path, from: "this job's desk" })),
    ...reads.filter((r) => !isDeskId(r)).flatMap((k) => files.filter((f) => f.stepKey === k && f.kind !== "video").map((f) => ({ name: f.name, kind: f.kind as string, type: f.type, path: f.path, from: titles.get(k) ?? "an earlier step" }))),
  ];
  const taken = all.slice(0, READ_CAPS.perStep);
  const lines: string[] = all.slice(READ_CAPS.perStep).map((f) => nameLine(f, f.from));
  const attach: Attach[] = [];
  const texts: string[] = [];
  const names: string[] = [];
  let tokens = 0;
  for (const f of taken) {
    const as: ReadAs = readAs(s.model, f);
    if (as === "name") { lines.push(nameLine(f, f.from)); tokens += readTokens({ ...f, as }); continue; }
    const bytes = await fileBytes(f.path);
    if (!bytes) return `Step ${n} reads “${f.name}”, and it couldn't be opened. Run the step again, or pick another file on Edit map.`;
    if (as === "text") {
      const words = new TextDecoder("utf-8").decode(bytes);
      texts.push(fenceFile(f.name, words));
      tokens += readTokens({ ...f, as, chars: words.length });
      continue;
    }
    const pages = f.kind === "picture" ? undefined : pdfPages(bytes);
    const problem = readProblem({ name: f.name, as, pages });
    if (problem) return problem;
    const data = Buffer.from(bytes).toString("base64");
    attach.push(f.kind === "picture"
      ? { type: "image", source: { type: "base64", media_type: f.type as "image/png" | "image/jpeg" | "image/webp", data } }
      : { type: "document", source: { type: "base64", media_type: "application/pdf", data }, title: f.name.slice(0, 200) });
    names.push(f.name);
    tokens += readTokens({ ...f, as, pages });
  }
  const price = modelDef(s.model)?.in ?? 0;
  const before = [readLine(names), ...texts, ...(lines.length ? [lines.join("\n")] : [])].filter(Boolean).join("\n\n");
  return { attach, before: before ? `${before}\n\n` : "", usd: Math.round(tokens * price * 1e4) / 1e4 };
}

/** The numbers done steps got in this job run, from rows code saved. Never a Claude session's: those are its words. */
async function givenFor(map: readonly JobStep[], done: readonly StepRow[]): Promise<Given[]> {
  const kinds = new Map(map.map((x) => [x.key, x]));
  const use = done.filter((r) => ["model", "action", "code", "you"].includes(kinds.get(r.key)?.kind ?? ""));
  const ids = use.flatMap((r) => (r.agent_run_id ? [r.agent_run_id] : []));
  // without them a step still runs; it just has fewer numbers to compare
  const { data } = ids.length ? await db().from("run_steps").select("run_id, tool, input, numbers").in("run_id", ids).eq("kind", "tool").eq("ok", true).not("numbers", "is", null).order("idx").limit(400) : { data: [] };
  const calls = (data ?? []) as (GivenCall & { run_id: string })[];
  return givenOf(use.map((r) => { const x = kinds.get(r.key)!; return { title: x.title, value: givesNumber(x) ? r.value : null, calls: calls.filter((c) => c.run_id === r.agent_run_id) }; }));
}

async function runPictureStep(run: RunRow, row: StepRow, s: PictureStep & { doer: string }, attempts: number, cap: number, inputs: { title: string; output: string }[], files: (JobFile & { path: string })[], block: (why: string, patch?: Record<string, unknown>) => Promise<{ failed?: boolean; outcome: string; runId?: string }>, origin: string): Promise<{ failed?: boolean; outcome: string; runId?: string }> {
  const m = imageModel(s.model);
  if (!m) return block("Making a picture failed: its picture model isn't offered any more. Pick another on Edit map.");
  const have = await filesInRun(run.id);
  if (typeof have === "string") return block(`Making a picture failed: ${have === FILES_MISSING ? FILES_MISSING : have}`);
  if (have + s.count > FILE_CAPS.perRun) return block(`Making a picture failed: a run keeps at most ${FILE_CAPS.perRun} files.`);
  // desk pictures it looks at (picture references slice 2) come first, then earlier steps' pictures: at most FILE_CAPS.refs together
  const desk = (await deskFilesById(run.job_id, s.desk ?? [])).filter((f) => f.kind === "picture");
  if ((s.desk ?? []).length > desk.length) return block(`Step ${run.steps.findIndex((x) => x.key === s.key) + 1} looks at a desk file that's gone. Pick another on Edit map.`);
  const looks = [...desk.map((f) => ({ path: f.path, type: f.type, name: f.name })), ...files.filter((f) => f.kind === "picture").map((f) => ({ path: f.path, type: f.type, name: f.name }))];
  const refs = takesPictures(m) ? looks.slice(0, desk.length).concat(looks.slice(desk.length).slice(-Math.max(0, FILE_CAPS.refs - desk.length))).slice(0, FILE_CAPS.refs) : [];
  // a model with no eyes gets each desk picture's name, like an earlier step's picture
  const prompt = picturePrompt(s.instructions, takesPictures(m) || !desk.length ? inputs : [...inputs, { title: "Desk", output: desk.map(deskLine).join("\n") }]);
  const most = pictureCost(s.model, s.size, s.count, refs.length, prompt.length);
  if (most > cap) return block(`The pictures would cost about $${most.toFixed(2)}, more than the $${cap.toFixed(2)} this step may spend.`);
  const pictures = (await Promise.all(refs.map(async (f) => { const b = await fileBytes(f.path); return b ? { bytes: b, type: f.type, name: f.name } : null; }))).filter((x): x is { bytes: Uint8Array; type: string; name: string } => !!x);
  const made: JobFile[] = [];
  let spent = 0;
  try {
    const res = await withRun(s.doer, run.practice ? PRACTICE_TRIGGER : JOBMAP_TRIGGER, async (runId) => {
      await db().from("job_map_steps").update({ agent_run_id: runId }).eq("id", row.id);
      const client = imageClient(m.provider);
      for (let i = 0; i < s.count; i++) {
        const got = await client.make({ model: m.id, prompt, size: s.size, ...(m.outTokens ? { quality: PICTURE_QUALITY } : {}), ...(pictures.length ? { pictures } : {}) });
        const kind: Sniffed | null = sniff(got.bytes);
        if (!kind || kind.kind !== "picture") throw new Error(`${m.label} sent back something that isn't a picture.`);
        const usd = costOf(m, got.usage, { quality: PICTURE_QUALITY, size: s.size }) + (got.usage.imageIn ?? 0) * (m.imageOut ?? 0);
        spent += usd;
        const f = await keepFile(run.id, s.key, got.bytes, kind, { name: `${s.title.slice(0, 80)} ${i + 1}.${kind.ext}`, madeBy: "model", model: m.id, costUsd: Math.round(usd * 1e4) / 1e4 });
        if (typeof f === "string") throw new Error(f);
        made.push(f);
      }
      return { status: "ok" as const, summary: madePictures(made.length, m.label, s.size), costUsd: Math.round(spent * 1e4) / 1e4 };
    });
    await addSpend(run.id, res.costUsd ?? spent);
    if (res.status !== "ok") return block(`The run ${res.status === "skipped" ? "was skipped" : "didn't finish"}: ${res.summary.slice(0, 240)}`, { cost_usd: row.cost_usd + (res.costUsd ?? 0), agent_run_id: res.runId });
    await db().from("job_map_steps").update({ state: "done", output: madePictures(made.length, m.label, s.size), attempts, why: null, cost_usd: row.cost_usd + (res.costUsd ?? spent), ended_at: now() }).eq("id", row.id).eq("state", "doing");
    await advance(run.id, origin);
    return { outcome: res.summary, runId: res.runId };
  } catch (e) {
    // pictures already kept stay with the step, and what they cost counts against the run
    if (spent > 0) await addSpend(run.id, spent);
    return block(`Making a picture failed: ${(e instanceof Error ? e.message : String(e)).slice(0, 240)}`, { cost_usd: row.cost_usd + spent });
  }
}

/** A picture this size or smaller goes to Runway inside the request; a larger one as a short signed link to it. */
const VIDEO_PICTURE_INLINE = 3 * 1024 * 1024;

/**
 * A video step (jobs slice 5c): one run of its hidden doer through withRun, which makes one clip on the business's own Runway
 * key from the last picture the step it starts from kept in this run, and keeps the clip in OPERATOR. The cost is worked out
 * in code before it runs, inside the step's cap and VIDEO_CAPS. Nothing is posted or sent, in a practice run or a real one.
 */
async function runVideoStep(run: RunRow, row: StepRow, s: VideoStep & { doer: string }, attempts: number, cap: number, inputs: { title: string; output: string }[], files: (JobFile & { path: string })[], block: (why: string, patch?: Record<string, unknown>) => Promise<{ failed?: boolean; outcome: string; runId?: string }>, origin: string): Promise<{ failed?: boolean; outcome: string; runId?: string }> {
  const m = videoModel(s.model);
  if (!m) return block("Making the video failed: its video model isn't offered any more. Pick another on Edit map.");
  const usd = videoCost(s.model, s.seconds) ?? Infinity;
  const most = Math.min(cap, VIDEO_CAPS.usd);
  if (usd > most) return block(`The clip would cost about $${usd.toFixed(2)}, more than the $${most.toFixed(2)} this step may spend.`);
  const have = await filesInRun(run.id);
  if (typeof have === "string") return block(`Making the video failed: ${have === FILES_MISSING ? FILES_MISSING : have}`);
  if (have + 1 > FILE_CAPS.perRun) return block(`Making the video failed: a run keeps at most ${FILE_CAPS.perRun} files.`);
  // a desk picture it starts from (picture references slice 2), else the last picture the step it starts from kept in this run
  const deskPic = s.fromDesk ? (await deskFilesById(run.job_id, [s.fromDesk])).find((f) => f.kind === "picture") : undefined;
  if (s.fromDesk && !deskPic) return block(`Step ${run.steps.findIndex((x) => x.key === s.key) + 1} looks at a desk file that's gone. Pick another on Edit map.`);
  const pic = deskPic ?? files.filter((f) => f.stepKey === s.from && f.kind === "picture").at(-1);
  const bytes = pic ? await fileBytes(pic.path) : null;
  if (!pic || !bytes) return block("The earlier step has no picture to start from. Run that step again, or pick another on Edit map.");
  const picture = bytes.length <= VIDEO_PICTURE_INLINE ? `data:${pic.type};base64,${Buffer.from(bytes).toString("base64")}` : await fileLink(pic.path, 10 * 60);
  if (!picture) return block("Making the video failed: the picture couldn't be handed to Runway. Run the step again.");
  const prompt = videoPrompt(s.instructions, inputs);
  let made = false;
  try {
    const res = await withRun(s.doer, run.practice ? PRACTICE_TRIGGER : JOBMAP_TRIGGER, async (runId) => {
      await db().from("job_map_steps").update({ agent_run_id: runId }).eq("id", row.id);
      const got = await videoClient().make({ model: m.id, picture, prompt, ratio: ratioFor(pictureSize(bytes)), seconds: s.seconds }, { ms: VIDEO_CAPS.waitSeconds * 1000, poll: VIDEO_CAPS.pollMs });
      made = true;
      const kind: Sniffed | null = sniff(got.bytes);
      if (!kind || kind.kind !== "video") throw new Error(`${m.label} sent back something that isn't a video.`);
      const f = await keepFile(run.id, s.key, got.bytes, kind, { name: `${s.title.slice(0, 80)}.${kind.ext}`, madeBy: "model", model: m.id, costUsd: usd });
      if (typeof f === "string") throw new Error(f);
      return { status: "ok" as const, summary: madeVideo(m.label, s.seconds), costUsd: usd };
    });
    await addSpend(run.id, res.costUsd ?? usd);
    if (res.status !== "ok") return block(`The run ${res.status === "skipped" ? "was skipped" : "didn't finish"}: ${res.summary.slice(0, 240)}`, { cost_usd: row.cost_usd + (res.costUsd ?? 0), agent_run_id: res.runId });
    await db().from("job_map_steps").update({ state: "done", output: madeVideo(m.label, s.seconds), attempts, why: null, cost_usd: row.cost_usd + usd, ended_at: now() }).eq("id", row.id).eq("state", "doing");
    await advance(run.id, origin);
    return { outcome: res.summary, runId: res.runId };
  } catch (e) {
    // a clip Runway made is paid for, kept or not
    if (made) await addSpend(run.id, usd);
    return block(`Making the video failed: ${(e instanceof Error ? e.message : String(e)).slice(0, 240)}`, { cost_usd: row.cost_usd + (made ? usd : 0) });
  }
}

/**
 * A compare step (jobs slice 5b): the same words to two models, each one run of its own hidden doer through withRun, one
 * model turn with no tools, each inside half of what the step may spend. Both drafts wait on the step's row for the owner's
 * pick; nothing is sent. A send-back (Neither) runs both again with the person's note as data.
 */
async function runCompareStep(run: RunRow, row: StepRow, s: CompareStep & { doer: string; doerB: string }, at: { n: number; today: string }, attempts: number, cap: number, inputs: { title: string; output: string }[], block: (why: string, patch?: Record<string, unknown>) => Promise<{ failed?: boolean; outcome: string; runId?: string }>, origin: string): Promise<{ failed?: boolean; outcome: string; runId?: string }> {
  const [job, rules] = await Promise.all([jobTitle(run.job_id), rulesForStep(run.job_id, row.id).catch(() => null)]);
  const prompt = comparePrompt({ rules, job: job ?? "this job", title: s.title, instructions: s.instructions, n: at.n, of: run.steps.length, today: at.today, inputs, again: row.why?.startsWith(SENT_BACK) ? row.why.slice(row.why.indexOf("Their note: ") + 12) : null });
  const system = "You write one draft for a step of a small business's job. Answer with only the words asked for.";
  const half = cap / 2;
  const sides = ([["a", s.model, s.doer], ["b", s.modelB, s.doerB]] as const).map(([side, model, doer]) => {
    const m = modelDef(model);
    return { side, model, doer, m, maxOut: m ? maxOutFor(m, tokensIn(system + prompt), half, COMPARE_CAPS.maxOut) : 0 };
  });
  const gone = sides.find((x) => !x.m);
  if (gone) return block(`A draft didn't come back: ${gone.model} isn't offered any more. Pick another model on Edit map.`);
  if (sides.some((x) => x.maxOut < 150)) {
    const most = sides.reduce((sum, x) => sum + tokensIn(system + prompt) * x.m!.in + 150 * x.m!.out, 0);
    return block(`The two drafts would cost about $${most.toFixed(2)}, more than the $${cap.toFixed(2)} this step may spend.`);
  }
  let spent = 0;
  const drafts: CompareDraft[] = [];
  let lastRun: string | undefined;
  try {
    for (const x of sides) {
      let text = "";
      let usd = 0;
      const res = await withRun(x.doer, run.practice ? PRACTICE_TRIGGER : JOBMAP_TRIGGER, async (runId) => {
        if (x.side === "a") await db().from("job_map_steps").update({ agent_run_id: runId }).eq("id", row.id);
        const got = await modelClient(x.model).turn({ model: x.model, maxOut: x.maxOut, effort: "low", tools: [], system: [{ type: "text", text: system }], messages: [{ role: "user", content: [{ type: "text", text: prompt }] }] });
        text = cleanDraft(got.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n"));
        usd = costUsd(x.model, got.usage.tokensIn, got.usage.tokensOut, 0, { write: got.usage.cacheWrite, read: got.usage.cacheRead });
        return { status: text ? "ok" : "skipped", summary: text ? `Wrote draft ${x.side.toUpperCase()} for “${s.title}”.` : "The model answered with no text.", tokensIn: got.usage.tokensIn, tokensOut: got.usage.tokensOut, costUsd: usd };
      });
      spent += res.costUsd ?? usd;
      lastRun = res.runId;
      if (res.status !== "ok" || !text) {
        await addSpend(run.id, spent);
        return block(`A draft didn't come back: ${res.summary.slice(0, 240)}`, { cost_usd: row.cost_usd + spent, agent_run_id: res.runId });
      }
      drafts.push({ side: x.side, model: x.model, text, usd: res.costUsd ?? usd });
    }
    await addSpend(run.id, spent);
    // both drafts wait for the owner's pick; a send-back's note stays in why until the pick
    await db().from("job_map_steps").update({ state: "yours", output: null, previews: draftPreviews(drafts), attempts, why: row.why?.startsWith(SENT_BACK) ? row.why : null, cost_usd: row.cost_usd + spent }).eq("id", row.id).eq("state", "doing");
    await advance(run.id, origin);
    return { outcome: `Two drafts for “${s.title}” wait for a pick.`, runId: lastRun };
  } catch (e) {
    if (spent > 0) await addSpend(run.id, spent);
    return block(`A draft didn't come back: ${(e instanceof Error ? e.message : String(e)).slice(0, 240)}`, { cost_usd: row.cost_usd + spent });
  }
}

// ---- Your file steps (jobs slice 5a): an upload, or a pick of an earlier step's picture

/** The owner's own step that waits on them in a running run, read again; never one named only by the request. */
async function yourStep(stepId: string): Promise<{ row: StepRow; run: RunRow; s: YouStep } | string> {
  if (!isUuid(stepId)) return "That step isn't here.";
  const { data } = await db().from("job_map_steps").select(S_COLS).eq("id", stepId).maybeSingle();
  if (!data) return "That step isn't here.";
  const row = asStep(data as Record<string, unknown>);
  if (row.state !== "yours") return "That step isn't waiting on you any more.";
  const got = await loadRun(row.run_id);
  const s = got?.run.steps.find((x) => x.key === row.key);
  if (!got || got.run.state !== "running" || !s || s.kind !== "you") return "That run isn't going any more.";
  return { row, run: got.run, s };
}

/** Where to send an upload: checked first (size, kind, the run's room), then a one-time link code made for this run. */
export async function startUpload(stepId: string, size: unknown, type: unknown): Promise<{ ok: true; id: string; url: string } | { ok: false; text: string }> {
  const got = await yourStep(stepId);
  if (typeof got === "string") return { ok: false, text: got };
  if (got.s.ask !== "file") return { ok: false, text: "This step doesn't take a file." };
  const bad = uploadProblem(size, type);
  if (bad) return { ok: false, text: bad };
  const have = await filesInRun(got.run.id);
  if (typeof have === "string") return { ok: false, text: have };
  if (have >= FILE_CAPS.perRun) return { ok: false, text: `A run keeps at most ${FILE_CAPS.perRun} files.` };
  const slot = await uploadSlot(got.run.id, extOfType(String(type)));
  return typeof slot === "string" ? { ok: false, text: slot } : { ok: true, ...slot };
}
const extOfType = (t: string) => (t === "image/jpeg" ? "jpg" : t === "image/png" ? "png" : t === "image/webp" ? "webp" : "pdf");

/** After the upload arrived: its bytes are read and checked (kind told from the bytes, size), then the step is done. */
export async function finishUpload(stepId: string, fileId: string, type: unknown, rawName: unknown, me: { email: string }, origin: string): Promise<{ ok: boolean; text: string }> {
  const got = await yourStep(stepId);
  if (typeof got === "string") return { ok: false, text: got };
  if (got.s.ask !== "file" || !isUuid(fileId)) return { ok: false, text: "This step doesn't take a file." };
  const ext = extOfType(String(type));
  const f = await takeUpload(got.run.id, got.s.key, fileId, ext, fileName(rawName, ext), (b) => {
    const k = sniff(b);
    if (!k || k.ext !== ext) return "That isn't the picture or PDF it said it was. Try another file.";
    return b.length > FILE_CAPS.bytes ? `That file is over ${FILE_CAPS.bytes / 1024 / 1024} MB.` : k;
  });
  if (typeof f === "string") return { ok: false, text: f };
  if (!(await move(got.row.id, "yours", { state: "done", output: `You uploaded “${f.name}”.`, answered_by: me.email, ended_at: now() }))) return { ok: false, text: "That step isn't waiting on you any more." };
  await audit(me, "upload_job_file", got.run.job_id, { step: got.s.title, run: got.run.id, bytes: f.bytes });
  await advance(got.run.id, origin);
  return { ok: true, text: "Uploaded. The job moved on." };
}

/** The owner's pick of one of an earlier step's pictures: only a picture that step made or took in this run. */
export async function choosePicture(stepId: string, fileId: string, me: { email: string }, origin: string): Promise<{ ok: boolean; text: string }> {
  const got = await yourStep(stepId);
  if (typeof got === "string") return { ok: false, text: got };
  if (got.s.ask !== "choose" || !got.s.from || !isUuid(fileId)) return { ok: false, text: "Pick one of the pictures." };
  const f = await oneFile(got.run.id, fileId);
  if (!f || f.stepKey !== got.s.from || f.kind !== "picture") return { ok: false, text: "Pick one of the pictures." };
  const kept = await pickFile(got.run.id, got.s.key, f);
  if (typeof kept === "string") return { ok: false, text: kept };
  if (!(await move(got.row.id, "yours", { state: "done", output: `You picked “${f.name}”.`, answered_by: me.email, ended_at: now() }))) return { ok: false, text: "That step isn't waiting on you any more." };
  await audit(me, "pick_job_picture", got.run.job_id, { step: got.s.title, run: got.run.id });
  await advance(got.run.id, origin);
  return { ok: true, text: "Picked. The job moved on." };
}

/** A run's files with signed links, by step key, for the job page (empty before the migration). */
export const filesOfRun = (runId: string): Promise<Record<string, FileView[]>> => (isUuid(runId) ? runFiles(runId).catch(() => ({})) : Promise.resolve({}));

async function jobTitle(jobId: string): Promise<string | null> {
  const { data } = await db().from("job_maps").select("title").eq("id", jobId).maybeSingle();
  return (data?.title as string | undefined) ?? null;
}

/** Adds a step's cost to its run (read, then add: two steps ending in the same instant could miss a few cents; withRun's budgets still hold). */
async function addSpend(runId: string, cost: number) {
  if (!(cost > 0)) return;
  const { data } = await db().from("job_map_runs").select("spent_usd").eq("id", runId).maybeSingle();
  await db().from("job_map_runs").update({ spent_usd: Math.round((num(data?.spent_usd) + cost) * 10000) / 10000 }).eq("id", runId);
}

// ---- The owner's moves on a run

/** The owner's own step: done, a pick, a number or a short text, checked in code. */
export async function answerStep(stepId: string, raw: unknown, me: { email: string }, origin: string): Promise<{ ok: boolean; text: string }> {
  if (!isUuid(stepId)) return { ok: false, text: "That step isn't here." };
  const { data } = await db().from("job_map_steps").select(S_COLS).eq("id", stepId).maybeSingle();
  if (!data) return { ok: false, text: "That step isn't here." };
  const row = asStep(data as Record<string, unknown>);
  if (row.state !== "yours") return { ok: false, text: "That step isn't waiting on you any more." };
  const got = await loadRun(row.run_id);
  const s = got?.run.steps.find((x) => x.key === row.key);
  if (!got || got.run.state !== "running" || !s || (s.kind !== "you" && s.kind !== "compare" && !(s.kind === "model" && s.check))) return { ok: false, text: "That run isn't going any more." };
  if (s.kind === "compare") {
    // a pick: the picked draft is what the step hands on, read from the row (never from the request); Neither sends both back
    const p = readPick(raw);
    if (typeof p === "string") return { ok: false, text: p };
    if ("pick" in p) {
      const d = draftsOf(row.previews).find((x) => x.side === p.pick);
      if (!d?.text) return { ok: false, text: "That draft isn't here." };
      if (!(await move(row.id, "yours", { state: "done", output: d.text, value: PICK_VALUE[p.pick], answered_by: me.email, why: null, ended_at: now() }))) return { ok: false, text: "That step isn't waiting on you any more." };
      await audit(me, "pick_job_step", got.run.job_id, { step: s.title, run: got.run.id, side: p.pick, model: d.model });
      await advance(got.run.id, origin);
      return { ok: true, text: `Used ${p.pick.toUpperCase()}. The job moved on.` };
    }
    if (!(await move(row.id, "yours", { state: "queued", why: sentBackWhy(p.note), attempts: 0, answered_by: null }))) return { ok: false, text: "That step isn't waiting on you any more." };
    await audit(me, "pick_job_step", got.run.job_id, { step: s.title, run: got.run.id, side: null });
    const q = await enqueue("jobmap_step", { stepId: row.id }, `jobmap:${row.id}:${Date.now()}`);
    if (q) await kick(origin, q);
    return { ok: true, text: "Sent back. Both write again with your note." };
  }
  if (s.kind === "model") {
    // a checked writing step: Looks good moves the job on; a send-back runs it again with the person's note as data
    const c = readCheck(raw);
    if (typeof c === "string") return { ok: false, text: c };
    if (c.ok) {
      if (!(await move(row.id, "yours", { state: "done", answered_by: me.email, ended_at: now() }))) return { ok: false, text: "That step isn't waiting on you any more." };
      await audit(me, "check_job_step", got.run.job_id, { step: s.title, run: got.run.id, ok: true });
      await advance(got.run.id, origin);
      return { ok: true, text: "Looks good. The job moved on." };
    }
    if (!(await move(row.id, "yours", { state: "queued", why: sentBackWhy(c.note), attempts: 0, answered_by: null }))) return { ok: false, text: "That step isn't waiting on you any more." };
    await audit(me, "check_job_step", got.run.job_id, { step: s.title, run: got.run.id, ok: false });
    const q = await enqueue("jobmap_step", { stepId: row.id }, `jobmap:${row.id}:${Date.now()}`);
    if (q) await kick(origin, q);
    return { ok: true, text: "Sent back. It runs again with your note." };
  }
  const a = readAnswer(s, raw, pickChoices(s, got.rows));
  if (typeof a === "string") return { ok: false, text: a };
  if (!(await move(row.id, "yours", { state: "done", output: a.output, value: a.value, answered_by: me.email, ended_at: now() }))) return { ok: false, text: "That step isn't waiting on you any more." };
  await audit(me, "answer_job_step", got.run.job_id, { step: s.title, run: got.run.id });
  await advance(got.run.id, origin);
  return { ok: true, text: "Done. The job moved on." };
}

/** Run again: a blocked step goes back to waiting and the run moves on (its tries count from zero). */
export async function retryStep(stepId: string, me: { email: string }, origin: string): Promise<{ ok: boolean; text: string }> {
  if (!isUuid(stepId)) return { ok: false, text: "That step isn't here." };
  const { data } = await db().from("job_map_steps").update({ state: "waiting", attempts: 0, action_ids: [], previews: null, ended_at: null }).eq("id", stepId).eq("state", "blocked").select("run_id");
  if (!data?.length) return { ok: false, text: "That step isn't blocked any more." };
  const runId = data[0].run_id as string;
  await audit(me, "retry_job_step", runId, {});
  await advance(runId, origin);
  return { ok: true, text: "Running it again." };
}

/** Room for one more question today (jobs unblock slice 2): at most JOB_ASK_CAPS.perDay a business, over the last 24 hours. */
async function askRoom(): Promise<boolean> {
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count, error } = await db().from("job_map_steps").select("id", { count: "exact", head: true }).gte("ask->>at", since);
  return !error && (count ?? 0) < JOB_ASK_CAPS.perDay;
}

/**
 * The owner's answer to a step's question (jobs unblock slice 2). Its words are cleaned in code and kept on the step's
 * `ask`; the step runs again with them fenced as the owner's words. A question made from gaps: Carry on finishes the step
 * with its gaps, Stop the job stops the run. `remember` is kept only when the caller is the owner; it is a line ready to
 * keep on Edit map, which changes the map only through the owner's Save. The caller checks the role first.
 */
export async function answerStepAsk(stepId: string, raw: string, o: { remember: boolean }, me: { email: string }, origin: string): Promise<{ ok: boolean; text: string; runId?: string }> {
  if (!isUuid(stepId)) return { ok: false, text: "That step isn't here." };
  const { data: row } = await db().from("job_map_steps").select("id, run_id, key, state, why, ask").eq("id", stepId).maybeSingle();
  const ask = readAsk(row?.ask);
  if (!row || row.state !== "yours" || !ask || ask.answer) return { ok: false, text: "That question was answered or its run stopped." };
  const got = cleanAnswer(raw, ask);
  if ("problem" in got) return { ok: false, text: got.problem };
  const runId = row.run_id as string;
  const next: StepAsk = { ...ask, answer: got.answer, by: me.email, answeredAt: now(), remember: ask.from === "step" && o.remember };
  if (ask.from === "gap") {
    if (got.answer === GAP_OPTIONS[1]) {
      const { error } = await db().from("job_map_steps").update({ ask: next, answered_by: me.email }).eq("id", stepId).eq("state", "yours");
      if (error) return { ok: false, text: "Couldn't save the answer. Try again." };
      await audit(me, "answer_job_step", runId, { step: row.key, gap: "stop" });
      return stopRun(runId, me);
    }
    const { data } = await db().from("job_map_steps").update({ state: "done", ask: next, why: null, answered_by: me.email, ended_at: now() }).eq("id", stepId).eq("state", "yours").select("id");
    if (!data?.length) return { ok: false, text: "That question was answered or its run stopped." };
    await audit(me, "answer_job_step", runId, { step: row.key, gap: "carry" });
    await advance(runId, origin);
    return { ok: true, text: "Carrying on without it." };
  }
  const { data } = await db().from("job_map_steps").update({ state: "queued", ask: next, why: `${ANSWERED} ${ask.question}`.slice(0, 400), answered_by: me.email, ended_at: null }).eq("id", stepId).eq("state", "yours").select("id");
  if (!data?.length) return { ok: false, text: "That question was answered or its run stopped." };
  await audit(me, "answer_job_step", runId, { step: row.key, remember: next.remember });
  const jobId = await enqueue("jobmap_step", { stepId }, `jobmap:${stepId}:answer:${Date.now()}`);
  if (jobId) await kick(origin, jobId);
  return { ok: true, text: "Answered. The step is starting again with your words.", runId };
}

/**
 * Lines the owner ticked Remember on, by step key, from this job's last runs (jobs unblock slice 2): Edit map offers each
 * one; it goes into the step's directions only through the owner's Save. Empty before that migration.
 */
export async function rememberedLines(jobId: string): Promise<Record<string, string[]>> {
  if (!isUuid(jobId)) return {};
  const runs = await db().from("job_map_runs").select("id").eq("job_id", jobId).order("started_at", { ascending: false }).limit(20);
  const ids = (runs.data ?? []).map((r) => r.id as string);
  if (!ids.length) return {};
  const { data, error } = await db().from("job_map_steps").select("key, ask").in("run_id", ids).eq("ask->>remember", "true").limit(50);
  if (error) return {};
  const out: Record<string, string[]> = {};
  for (const r of data ?? []) {
    const ask = readAsk(r.ask);
    if (!ask?.answer || !ask.remember) continue;
    const line = rememberLine(ask);
    const k = r.key as string;
    if (!(out[k] ??= []).includes(line) && out[k].length < 5) out[k].push(line);
  }
  return out;
}

/** Skip a step that asked (jobs unblock slice 2): it finishes with nothing, and the job moves on. The caller checks the role. */
export async function skipStepAsk(stepId: string, me: { email: string }, origin: string): Promise<{ ok: boolean; text: string }> {
  if (!isUuid(stepId)) return { ok: false, text: "That step isn't here." };
  const { data } = await db().from("job_map_steps").update({ state: "done", output: SKIPPED, why: null, answered_by: me.email, ended_at: now() }).eq("id", stepId).eq("state", "yours").like("why", `${NEEDS_YOU}%`).select("run_id, key");
  if (!data?.length) return { ok: false, text: "That question was answered or its run stopped." };
  await audit(me, "skip_job_step", data[0].run_id as string, { step: data[0].key });
  await advance(data[0].run_id as string, origin);
  return { ok: true, text: "Skipped. The job moves on." };
}

/** Questions nobody answered in JOB_ASK_CAPS.waitDays block their step (jobs unblock slice 2). One read per scheduler round. */
async function expireAsks(origin: string): Promise<number> {
  const { data } = await db().from("job_map_steps").select("id, run_id, ask").eq("state", "yours").like("why", `${NEEDS_YOU}%`).limit(100);
  let n = 0;
  for (const r of data ?? []) {
    const ask = readAsk(r.ask);
    if (!ask || ask.answer || !askExpired(ask.at, Date.now())) continue;
    const { data: moved } = await db().from("job_map_steps").update({ state: "blocked", why: NO_ANSWER, ended_at: now() }).eq("id", r.id as string).eq("state", "yours").select("id");
    if (moved?.length) { n++; await advance(r.run_id as string, origin); }
  }
  return n;
}

/**
 * Blocked steps whose fix is now in start again by themselves (jobs unblock slice 1): a connection signed in again, or a
 * site signed in. Read once per scheduler round, only for running runs.
 */
async function resumeFixed(origin: string): Promise<number> {
  const { data: runs } = await db().from("job_map_runs").select("id, steps").eq("state", "running").limit(JOBMAP_CAPS.activeRuns * 2);
  if (!runs?.length) return 0;
  const { data: rows } = await db().from("job_map_steps").select("id, run_id, key, why").in("run_id", runs.map((r) => r.id as string)).eq("state", "blocked").like("why", "Fix:%").limit(100);
  if (!rows?.length) return 0;
  const facts = await unstickFacts();
  const doers = new Map(runs.map((r) => [r.id as string, new Map((Array.isArray(r.steps) ? (r.steps as JobStep[]) : []).map((x) => [x.key, "doer" in x && typeof x.doer === "string" ? x.doer : null]))]));
  let n = 0;
  for (const r of rows) {
    const doer = doers.get(r.run_id as string)?.get(r.key as string) ?? null;
    if (resumable(r.why as string, { ...facts, doer })) {
      const { data } = await db().from("job_map_steps").update({ state: "waiting", attempts: 0, action_ids: [], previews: null, ended_at: null }).eq("id", r.id as string).eq("state", "blocked").select("run_id");
      if (data?.length) { n++; await advance(r.run_id as string, origin); }
    }
  }
  return n;
}

/** Stops a run: nothing more starts; cards already made stay on the Inbox for a person to decide. */
// ---- Run feed slice 2 (decided 2026-12-18): a note to a step before it starts, and Pause after this step

/** Whether a run is paused; false before 20270319090000_run_feed_notes.sql is applied. */
async function pausedRun(runId: string): Promise<boolean> {
  const { data, error } = await db().from("job_map_runs").select("pause_after").eq("id", runId).maybeSingle();
  return !error && !!(data as { pause_after?: string | null } | null)?.pause_after;
}
/** A step's note from the owner; null before the migration. */
async function stepNoteOf(stepId: string): Promise<StepNote | null> {
  const { data, error } = await db().from("job_map_steps").select("note").eq("id", stepId).maybeSingle();
  return error ? null : readNote((data as { note?: unknown } | null)?.note);
}

/**
 * The owner's note to a model or tool step of a running run that hasn't started: their words, cleaned in code, told to that
 * step fenced as theirs when it starts. An empty note takes it off. Changes only a waiting step's note: never the map, a
 * card, a recipient or a level.
 */
export async function setStepNote(runId: string, stepKey: string, raw: unknown, me: { email: string }): Promise<{ ok: boolean; text: string }> {
  if (!isUuid(runId) || typeof stepKey !== "string") return { ok: false, text: "That run isn't here." };
  const got = cleanNote(raw);
  if ("problem" in got) return { ok: false, text: got.problem };
  const { data: run } = await db().from("job_map_runs").select("job_id, state, steps").eq("id", runId).maybeSingle();
  if (!run || run.state !== "running") return { ok: false, text: "That run isn't going any more." };
  const s = ((run.steps ?? []) as JobStep[]).find((x) => x.key === stepKey);
  if (!s || !noteKinds(s)) return { ok: false, text: "Only a model or tool step takes a note." };
  const note = got.text ? { text: got.text, by: me.email, at: now() } : null;
  const { data, error } = await db().from("job_map_steps").update({ note }).eq("run_id", runId).eq("key", stepKey).eq("state", "waiting").select("id");
  if (error) return { ok: false, text: /note/.test(error.message) ? "Notes need the migration 20270319090000_run_feed_notes.sql applied first." : error.message };
  if (!data?.length) return { ok: false, text: "That step has started already, so a note can't reach it." };
  await audit(me, "note_job_step", run.job_id as string, { run: runId, step: stepKey, cleared: !note });
  return { ok: true, text: note ? "Note saved. The step gets it when it starts." : "Note taken off." };
}

/** Pause after this step: the steps working now finish, nothing new starts until Carry on. */
export async function pauseRun(runId: string, me: { email: string }): Promise<{ ok: boolean; text: string }> {
  if (!isUuid(runId)) return { ok: false, text: "That run isn't here." };
  const { data, error } = await db().from("job_map_runs").update({ pause_after: now() }).eq("id", runId).eq("state", "running").is("pause_after", null).select("job_id");
  if (error) return { ok: false, text: /pause_after/.test(error.message) ? "Pause needs the migration 20270319090000_run_feed_notes.sql applied first." : error.message };
  if (!data?.length) return { ok: false, text: "That run isn't going, or it's paused already." };
  await audit(me, "pause_job", data[0].job_id as string, { run: runId });
  return { ok: true, text: "Pausing. Steps working now finish; nothing new starts until you carry on." };
}

/** Carry on: clears the pause and moves the run on at once. */
export async function carryOnRun(runId: string, me: { email: string }, origin: string): Promise<{ ok: boolean; text: string }> {
  if (!isUuid(runId)) return { ok: false, text: "That run isn't here." };
  const { data, error } = await db().from("job_map_runs").update({ pause_after: null }).eq("id", runId).eq("state", "running").not("pause_after", "is", null).select("job_id");
  if (error) return { ok: false, text: error.message };
  if (!data?.length) return { ok: false, text: "That run isn't paused." };
  await audit(me, "carry_on_job", data[0].job_id as string, { run: runId });
  await advance(runId, origin);
  return { ok: true, text: "Carrying on." };
}

export async function stopRun(runId: string, me: { email: string }, origin: string | null = null): Promise<{ ok: boolean; text: string }> {
  if (!isUuid(runId)) return { ok: false, text: "That run isn't here." };
  const { data } = await db().from("job_map_runs").update({ state: "stopped", ended_at: now() }).eq("id", runId).eq("state", "running").select("job_id");
  if (!data?.length) return { ok: false, text: "That run isn't going any more." };
  await db().from("job_map_steps").update({ state: "blocked", why: "The run was stopped.", ended_at: now() }).eq("run_id", runId).in("state", ["waiting", "queued", "yours"]);
  await audit(me, "stop_job", data[0].job_id as string, { run: runId });
  await queueRunSummary(runId, origin, true);
  return { ok: true, text: "Stopped." };
}

/**
 * A card was decided (approved and applied, turned down, cancelled or retried): the runs whose steps hold on it move on
 * now, not at the scheduler's next round. Reads the cards' own status again (settleHolding); the decision itself is never
 * taken from the caller. Returns how many runs it moved.
 */
export async function wakeHoldingRuns(actionIds: readonly string[], origin: string): Promise<number> {
  const ids = [...new Set(actionIds)].filter(Boolean).slice(0, 50);
  if (!ids.length) return 0;
  const { data, error } = await db().from("job_map_steps").select("run_id").eq("state", "holding").overlaps("action_ids", ids);
  if (error) return 0;
  let n = 0;
  for (const runId of new Set((data ?? []).map((r) => r.run_id as string))) { if ((await advance(runId, origin)) !== null) n++; }
  return n;
}

/** After finish_run (decided 2026-12-14): the job whose Claude task step holds on this run moves on at once, not at the next round. */
export async function wakeClaudeStep(agentRunId: string, origin: string): Promise<boolean> {
  if (!isUuid(agentRunId)) return false;
  const { data, error } = await db().from("job_map_steps").select("run_id").eq("state", "holding").eq("agent_run_id", agentRunId).limit(1);
  if (error || !data?.length) return false;
  return (await advance(data[0].run_id as string, origin)) !== null;
}

/** The scheduler's round (app/api/dispatch): every running run moves on, so steps holding on cards settle. Returns how many moved. */
export async function tickJobRuns(origin: string): Promise<number> {
  await resumeFixed(origin).catch((e) => console.error("[jobmaps] resume fixed", e instanceof Error ? e.message : e));
  await expireAsks(origin).catch((e) => console.error("[jobmaps] expire asks", e instanceof Error ? e.message : e));
  const { data, error } = await db().from("job_map_runs").select("id").eq("state", "running").limit(JOBMAP_CAPS.activeRuns * 2);
  if (error) return 0;
  let n = 0;
  for (const r of data ?? []) { if ((await advance(r.id as string, origin)) !== null) n++; }
  return n;
}

// ---- Handing off a step (slice 3, decided 2026-12-13): a tool step's level is its hidden doer's Can do level for its one
// action (trust_levels), so the 28-of-30 suggestion, the safety floor and a cap breach dropping it back to Ask me all work
// as written. Only the owner moves a step up; an approver may put it back to Ask me. Nothing here moves a level by itself.

/** The gateway action type a catalog action becomes: trust levels are kept per doer and action type. */
const gatewayOf = (action: string): ToolName | null => ((TOOLS as Record<string, { becomes?: string }>)[action]?.becomes as ToolName | undefined) ?? null;

export interface StepHandoff { level: Level; offer: { to: Level; clean: number } | null; suggests: boolean; clean: number; decided: number }

/** Each tool step's hand-off by step key, worked out from its doer's record in one round. */
export async function stepHandoffs(steps: readonly JobStep[]): Promise<Record<string, StepHandoff>> {
  return Object.fromEntries(await handoffsOf(steps.map((s) => ({ id: s.key, step: s }))));
}

/** The same for every saved job at once (the Overview), keyed by stepId(job, key): one trust read for all of them. */
export async function jobHandoffs(jobs: readonly { id: string; steps: readonly JobStep[] }[]): Promise<Map<string, StepHandoff>> {
  return new Map(await handoffsOf(jobs.flatMap((j) => j.steps.map((s) => ({ id: stepId(j.id, s.key), step: s })))));
}

/** The steps on Allow (with or without undo), keyed by stepId, from the doers' own levels. */
export const allowedOf = (h: ReadonlyMap<string, StepHandoff>): Set<string> => new Set([...h].filter(([, x]) => x.level !== "draft").map(([k]) => k));

async function handoffsOf(items: readonly { id: string; step: JobStep }[]): Promise<[string, StepHandoff][]> {
  const acts = items.filter((x): x is { id: string; step: ActionStep & { doer: string } } => x.step.kind === "action" && !!x.step.doer && !!gatewayOf(x.step.action));
  if (!acts.length) return [];
  const rows = await listTrust();
  const pairs = [...new Map(acts.map(({ step: s }) => [`${s.doer}:${s.action}`, { agentId: s.doer, tool: gatewayOf(s.action)! }])).values()];
  const got = await standingsOf(pairs, rows);
  const out: [string, StepHandoff][] = [];
  for (const { id, step: s } of acts) {
    const g = got.find((x) => x.agentId === s.doer && x.tool === gatewayOf(s.action));
    if (!g) continue;
    const st = g.standing;
    const open = !!g.row?.offer_level && st.kind === "offer" && st.to === g.row.offer_level;
    out.push([id, {
      level: g.level, suggests: st.kind !== "owner", offer: open && st.kind === "offer" ? { to: st.to, clean: st.clean } : null,
      clean: st.kind === "offer" ? st.clean : st.kind === "progress" ? st.clean : 0, decided: st.kind === "progress" ? st.decided : st.kind === "offer" ? TRUST.window : 0,
    }]);
  }
  return out;
}

// ---- Who does each step, day by day (overview map slice 2)

/**
 * Today's row of who does each step of the saved maps, written once a day by the scheduler (the first tick of the
 * business's day). Counts only, worked out in code; nothing here changes a level. Returns whether it wrote one.
 */
export async function snapHandoffDay(now: number, tz: string): Promise<boolean> {
  const day = localDate(tz, 0, new Date(now));
  const have = await db().from("handoff_days").select("day").eq("day", day).maybeSingle();
  if (have.error) { if (/handoff_days/.test(have.error.message)) return false; throw new Error(have.error.message); }
  if (have.data) return false;
  const { data, error } = await db().from("job_maps").select("id, steps").eq("state", "ready").limit(100);
  if (error) throw new Error(error.message);
  const jobs = (data ?? []).map((r) => ({ id: (r as { id: string }).id, steps: ((r as { steps: JobStep[] | null }).steps ?? []) }));
  const c = whoCounts(jobs, allowedOf(await jobHandoffs(jobs)));
  const { error: e2 } = await db().from("handoff_days").upsert({ day, by_ai: c.ai, by_check: c.check, by_you: c.you, by_code: c.code }, { onConflict: "org_id,day", ignoreDuplicates: true });
  if (e2) throw new Error(e2.message);
  return true;
}

/** The last few weeks of daily rows, for the then bar. Empty until the table exists or the first day is counted. */
export async function handoffHistory(): Promise<DayRow[]> {
  const { data, error } = await db().from("handoff_days").select("day, by_ai, by_check, by_you, by_code").order("day", { ascending: false }).limit(60);
  if (error) return [];
  return (data ?? []).map((r) => { const x = r as Record<string, unknown>; return { day: String(x.day), ai: num(x.by_ai), check: num(x.by_check), you: num(x.by_you), code: num(x.by_code) }; });
}

/** The saved job's tool step and its doer: never a doer or tool named in a request. */
async function savedAction(jobId: string, key: string): Promise<{ job: JobRow; step: ActionStep & { doer: string }; tool: ToolName } | string> {
  if (!isUuid(jobId) || typeof key !== "string" || key.length > 80) return "That step isn't here.";
  const { data, error } = await db().from("job_maps").select(J_COLS).eq("id", jobId).maybeSingle();
  if (error) return missing(error.message);
  if (!data) return "That job isn't here.";
  const job = asJob(data as Record<string, unknown>);
  const step = job.steps.find((s) => s.key === key);
  const tool = step?.kind === "action" ? gatewayOf(step.action) : null;
  if (!step || step.kind !== "action" || !step.doer || !tool) return "Only a step that sends or saves has Ask me or Allow.";
  return { job, step: step as ActionStep & { doer: string }, tool };
}

/**
 * The owner's pick for a tool step: Ask me or Allow. Allow is the doer's Allow, with undo (its undo window), and needs the
 * caller's confirm and real runs on; Ask me cancels whatever waits in its undo window. Logged on Audit.
 */
export async function setStepLevel(jobId: string, key: string, use: "ask" | "allow", me: { email: string }): Promise<{ ok: boolean; text: string }> {
  const got = await savedAction(jobId, key);
  if (typeof got === "string") return { ok: false, text: got };
  const { step, job, tool } = got;
  const now = (await listTrust()).find((r) => r.agent_id === step.doer && r.tool === tool)?.level;
  const to = levelFor(use, effectiveLevel(now));
  const moved = await setLevel(step.doer, tool, to, me.email);
  await audit(me, "step_level", job.id, { step: step.title, to });
  if (use === "ask") return { ok: true, text: moved ? `“${step.title}” is back to Ask me: each card waits for you again.` : "It was already at Ask me." };
  return { ok: true, text: moved ? `“${step.title}” is on Allow: its cards go ahead after the undo window unless you stop them.` : "It was already on Allow." };
}

/** OPERATOR's suggestion for a tool step, taken (owner) or put off ("Keep asking": offered again after more decisions). */
export async function answerStepOffer(jobId: string, key: string, take: boolean, me: { email: string }): Promise<{ ok: boolean; text: string }> {
  const got = await savedAction(jobId, key);
  if (typeof got === "string") return { ok: false, text: got };
  const { step, job, tool } = got;
  if (!take) {
    await declineOffer(step.doer, tool);
    await audit(me, "decline_promotion", `${step.doer}:${tool}`, { job: job.id, step: step.title });
    return { ok: true, text: `Still Ask me. It's suggested again after ${TRUST.cooldown} more decisions.` };
  }
  const to = await acceptOffer(step.doer, tool, me.email);
  await audit(me, "accept_promotion", `${step.doer}:${tool}`, { job: job.id, step: step.title, to });
  return { ok: true, text: `“${step.title}” is on ${LEVEL_WORDS[to]}. Put it back to Ask me any time on this page.` };
}


/**
 * Each checked writing step's record in this job's real runs, newest first: true when the person said Looks good without
 * sending it back. From code only; a suggestion to turn the check off is only words, and only the owner's save changes it.
 */
export async function checkRecords(jobId: string, keys: readonly string[]): Promise<Record<string, ReturnType<typeof checkClean>>> {
  if (!keys.length || !isUuid(jobId)) return {};
  const runs = await db().from("job_map_runs").select("id").eq("job_id", jobId).eq("practice", false).order("started_at", { ascending: false }).limit(60);
  const ids = (runs.data ?? []).map((r) => r.id as string);
  if (!ids.length) return Object.fromEntries(keys.map((k) => [k, checkClean([])]));
  const { data } = await db().from("job_map_steps").select("key, why, answered_by, ended_at").in("run_id", ids).in("key", [...keys]).eq("state", "done").not("answered_by", "is", null).order("ended_at", { ascending: false }).limit(keys.length * 60);
  const rows = (data ?? []) as { key: string; why: string | null }[];
  return Object.fromEntries(keys.map((k) => [k, checkClean(rows.filter((r) => r.key === k).map((r) => !r.why))]));
}

/** A step waiting on a person in a running job (slice 3): their own step, or a writing step they check first. For the Inbox and Telegram. */
export interface YourStep { stepId: string; jobId: string; job: string; runId: string; practice: boolean; n: number; of: number; title: string; kind: "you" | "check" | "compare" | "ask"; ask: YouStep["ask"] | null;
  /** A model or tool step's question to the owner (jobs unblock slice 2): its words, options and why; null otherwise. */
  question?: { question: string; options: string[]; why: string | null; from: StepAsk["from"]; step: string; dept: string | null } | null; options: string[]; unit: string; output: string | null; note: string | null; at: string;
  /** A pick-a-picture step's pictures, with short signed links (jobs slice 5a); empty otherwise. */
  pictures: { id: string; name: string; url: string | null }[];
  /** A compare step's two drafts, A then B, with their models' ids (jobs slice 5b); empty otherwise. */
  drafts: CompareDraft[];
  /** A pick from an earlier step's lines (decided 2026-12-15): that step, as "1. Its title"; null otherwise. */
  from: string | null }

/** Every step waiting on a person, newest first, in two reads (the steps, then their runs and jobs side by side). */
export async function yourSteps(limit = 50): Promise<YourStep[]> {
  const { data, error } = await db().from("job_map_steps").select("id, run_id, key, idx, output, why, previews, started_at, ended_at").eq("state", "yours").order("started_at", { ascending: false }).limit(limit);
  if (error || !data?.length) return [];
  const runIds = [...new Set(data.map((r) => r.run_id as string))];
  const runs = await db().from("job_map_runs").select("id, job_id, practice, state, steps").in("id", runIds).eq("state", "running");
  const jobIds = [...new Set((runs.data ?? []).map((r) => r.job_id as string))];
  const jobs = jobIds.length ? await db().from("job_maps").select("id, title, department").in("id", jobIds) : { data: [] };
  const titleOf = new Map((jobs.data ?? []).map((j) => [j.id as string, j.title as string]));
  const deptOf = new Map((jobs.data ?? []).map((j) => [j.id as string, readDept((j as { department?: string | null }).department) || null]));
  // pick-a-picture steps (slice 5a): their runs' pictures with signed links, one read per such run
  const chooseRuns = [...new Set(data.filter((r) => { const run = (runs.data ?? []).find((x) => x.id === r.run_id); const s = ((run?.steps as JobStep[]) ?? []).find((x) => x.key === r.key); return s?.kind === "you" && s.ask === "choose"; }).map((r) => r.run_id as string))];
  const pics = new Map(await Promise.all(chooseRuns.map(async (id) => [id, await runFiles(id).catch(() => ({}))] as const)));
  // picks from an earlier step's lines (decided 2026-12-15): those steps' saved outputs, in one read
  const fromOf = (r: { run_id: unknown; key: unknown }) => { const run = (runs.data ?? []).find((x) => x.id === r.run_id); const s = ((run?.steps as JobStep[]) ?? []).find((x) => x.key === r.key); return s?.kind === "you" && s.ask === "pick" && s.from ? s.from : null; };
  const srcRuns = [...new Set(data.filter((r) => fromOf(r)).map((r) => r.run_id as string))];
  const srcs = srcRuns.length ? (await db().from("job_map_steps").select("run_id, key, state, output").in("run_id", srcRuns)).data ?? [] : [];
  // steps that asked the owner (jobs unblock slice 2), read apart so this works before that migration
  const asking = await asksOf(data.filter((r) => String(r.why ?? "").startsWith(NEEDS_YOU)).map((r) => r.id as string)).catch(() => ({ by: new Map<string, { ask: StepAsk | null }>() }));
  const out: YourStep[] = [];
  for (const r of data) {
    const run = (runs.data ?? []).find((x) => x.id === r.run_id);
    if (!run) continue;
    const steps = (run.steps as JobStep[]) ?? [];
    const s = steps.find((x) => x.key === r.key);
    const why = (r.why as string | null) ?? null;
    const q = why?.startsWith(NEEDS_YOU) ? asking.by.get(r.id as string)?.ask ?? null : null;
    if (q && s && (s.kind === "model" || s.kind === "action")) {
      out.push({ stepId: r.id as string, jobId: run.job_id as string, job: titleOf.get(run.job_id as string) ?? "A job", runId: run.id as string, practice: !!run.practice,
        n: num(r.idx) + 1, of: steps.length, title: s.title, kind: "ask", ask: null, options: [], unit: "", output: null, note: null, at: q.at, drafts: [], from: null, pictures: [],
        question: { question: q.question, options: q.options, why: q.why, from: q.from, step: s.title, dept: deptOf.get(run.job_id as string) ?? null } });
      continue;
    }
    if (!s || (s.kind !== "you" && s.kind !== "compare" && !(s.kind === "model" && s.check))) continue;
    out.push({
      stepId: r.id as string, jobId: run.job_id as string, job: titleOf.get(run.job_id as string) ?? "A job", runId: run.id as string, practice: !!run.practice,
      n: num(r.idx) + 1, of: steps.length, title: s.title, kind: s.kind === "you" ? "you" : s.kind === "compare" ? "compare" : "check", ask: s.kind === "you" ? s.ask : null,
      options: s.kind === "you" ? pickChoices(s, srcs.filter((x) => x.run_id === run.id).map((x) => ({ key: x.key as string, state: x.state as string, output: (x.output as string | null) ?? null }))) : [], unit: s.kind === "you" ? s.unit : "", output: s.kind === "model" ? ((r.output as string | null) ?? "") : null,
      note: why?.startsWith(SENT_BACK) ? why.slice(why.indexOf("Their note: ") + 12) : null, at: String(r.started_at ?? r.ended_at ?? new Date().toISOString()),
      drafts: s.kind === "compare" ? draftsOf(r.previews).map((x) => ({ ...x, label: modelDef(x.model)?.label ?? x.model })) : [],
      from: s.kind === "you" && s.ask === "pick" && s.from ? `${steps.findIndex((x) => x.key === s.from) + 1}. ${steps.find((x) => x.key === s.from)?.title ?? ""}` : null,
      pictures: s.kind === "you" && s.ask === "choose" && s.from ? ((pics.get(run.id as string) as Record<string, FileView[]> | undefined)?.[s.from] ?? []).filter((f) => f.kind === "picture").map((f) => ({ id: f.id, name: f.name, url: f.url })) : [],
    });
  }
  return out;
}

// ---- Compare scores (jobs slice 5b)

/**
 * Each compare step's score in this job, by step key: every pick a person made on it (practice and real runs), newest
 * first, between the step's two models now. Worked out in code; it is only words and an offer.
 */
export async function compareScores(jobId: string, steps: readonly JobStep[]): Promise<Record<string, Score>> {
  const cmp = steps.filter((s): s is CompareStep => s.kind === "compare");
  if (!cmp.length || !isUuid(jobId)) return {};
  const runs = await db().from("job_map_runs").select("id").eq("job_id", jobId).order("started_at", { ascending: false }).limit(COMPARE_CAPS.history);
  const ids = (runs.data ?? []).map((r) => r.id as string);
  const { data } = ids.length ? await db().from("job_map_steps").select("key, value, previews, ended_at").in("run_id", ids).in("key", cmp.map((s) => s.key)).eq("state", "done").not("answered_by", "is", null).order("ended_at", { ascending: false }).limit(cmp.length * COMPARE_CAPS.history) : { data: [] };
  const past = (key: string): PastPick[] => ((data ?? []) as { key: string; value: unknown; previews: unknown }[]).filter((r) => r.key === key).flatMap((r) => {
    const won = sideOfValue(r.value == null ? null : Number(r.value));
    const [a, b] = draftsOf(r.previews);
    return won && a && b ? [{ a: a.model, b: b.model, won, usdA: a.usd, usdB: b.usd }] : [];
  });
  return Object.fromEntries(cmp.map((s) => [s.key, scoreOf(past(s.key), s.model, s.modelB)]));
}

/**
 * The score card's "Use X only" (owner only; the caller checks): the compare step becomes a plain writing step on the
 * model that won, worked out here from the person's picks, never taken from the request, and saved through the same save
 * as Edit map (the save is the grant).
 */
export async function keepWinner(jobId: string, key: string, me: { email: string }): Promise<{ ok: boolean; text: string }> {
  if (!isUuid(jobId)) return { ok: false, text: "That job isn't here." };
  const { data, error } = await db().from("job_maps").select(J_COLS).eq("id", jobId).maybeSingle();
  if (error || !data) return { ok: false, text: "That job isn't here." };
  const job = asJob(data as Record<string, unknown>);
  const score = (await compareScores(job.id, job.steps))[key];
  if (!score?.card) return { ok: false, text: "There aren't enough picks yet." };
  const map = keepOnly({ ...mapOf(job), department: job.department ?? undefined }, key, score.card.winner);
  if (!map) return { ok: false, text: "That step isn't a compare step any more." };
  const res = await saveJob(job.id, map, me);
  if (!res.ok) return { ok: false, text: res.text };
  await audit(me, "keep_compare_winner", job.id, { step: key, model: score.card.winner });
  return { ok: true, text: "Saved. That step is written by one model now." };
}
