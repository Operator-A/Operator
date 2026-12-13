import "server-only";
// Jobs (docs/job-maps.md, slice 1): saving a map, starting a run (real or practice), moving it step by step, and the
// `jobmap_step` work-queue job that runs one model or tool step. The rules are in core/jobmap-rules.ts.
//
// Each model or tool step runs as its own hidden doer (an agents row with shown = false and id s_…), through withRun with
// that doer's tools, Can do levels and daily budget, inside the job's budget. A tool step only proposes: the gateway makes
// its approval card at the doer's level (a new write tool starts at Ask me), and the step holds until the card is applied.
// A practice run's steps are previews (trigger "preview", nothing delivered): no card is made and nothing is sent.
// Outputs, previews and answers are a model's or a person's words and data: they never pick a recipient, URL, product or
// category, and the gateway and integrations never read them (lint).
import { db } from "@/core/db";
import { saveSpecVersion, activateSpecVersion, RUN_LIMITS, type AgentSpec } from "@/core/agent-spec";
import { runExplore } from "@/core/runner";
import { withRun } from "@/core/runs";
import { enqueue, kick } from "@/core/jobs";
import { orgTz } from "@/core/tz";
import { dayTitle, localDate } from "@/core/time";
import { TOOLS, TOOL_LIST } from "@/core/tools/catalog";
import { MODEL_LIST } from "@/integrations/models";
import { audit } from "@/core/audit";
import { loadCrew } from "@/agents/registry";
import { loadFlow, saveFlowVersion } from "@/core/flow";
import { chainToMap, toMove, type OldAgent, type OldChain } from "@/core/jobmap-move-rules";
import {
  BY_HAND, DOER_DAILY_USD, DOER_PREFIX, JOBMAP_CAPS, JOBMAP_TRIGGER, PRACTICE_TRIGGER, calc, holdOf, operandValue, preflight, previewOf, readAnswer, readDone,
  claimable, deptChoices, pulseKey, readDept, pulseLine, readMap, readStart, startsBetween, runStateOf, startable, stepCap, stepPrompt, type ActionStep, type Catalog, type JobMap, type JobStep, type ModelStep, type PreflightFacts,
  type JobStart, type Preview, type Problem, type PulseStep, type RunState, type RunStepRow, type StepState,
} from "@/core/jobmap-rules";

/** The catalog a map is checked against: every tool's kind (an action only when any agent may be given it) and the models. */
export function jobCatalog(): Catalog {
  const tools = Object.fromEntries(TOOL_LIST.filter((t) => t.group !== "desk").map((t) => [t.id, { kind: t.kind === "action" && t.agents !== "granted" ? "action_fixed" : t.kind, label: t.label }]));
  return { tools, models: new Set(MODEL_LIST.map((m) => m.id)) };
}

const MISSING = "Jobs need the migration 20270225090000_job_maps.sql applied first.";
const missing = (m: string) => (/job_map|relation .* does not exist|shown/i.test(m) ? MISSING : m);
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

export interface JobRow { id: string; title: string; why: string | null; steps: JobStep[]; version: number; budget_usd: number; updated_at: string; start: JobStart; last_fired_at: string | null; start_note: string | null; from_chain: string | null; department: string | null }
export interface RunRow { id: string; job_id: string; version: number; practice: boolean; state: "running" | "done" | "stopped"; steps: JobStep[]; budget_usd: number; spent_usd: number; started_by: string; started_at: string; ended_at: string | null }
export interface StepRow { id: string; run_id: string; key: string; idx: number; state: StepState; output: string | null; value: number | null; previews: Preview[] | null; action_ids: string[]; agent_run_id: string | null; attempts: number; why: string | null; cost_usd: number; answered_by: string | null; started_at: string | null; ended_at: string | null }

// every column, so the pages keep working before 20270227090000_job_starts.sql adds start, last_fired_at, start_note, from_chain
const J_COLS = "*";
const R_COLS = "id, job_id, version, practice, state, steps, budget_usd, spent_usd, started_by, started_at, ended_at";
const S_COLS = "id, run_id, key, idx, state, output, value, previews, action_ids, agent_run_id, attempts, why, cost_usd, answered_by, started_at, ended_at";
const asJob = (r: Record<string, unknown>): JobRow => ({ ...(r as unknown as JobRow), steps: (r.steps as JobStep[]) ?? [], budget_usd: num(r.budget_usd), start: readStart(r.start).start, last_fired_at: (r.last_fired_at as string) ?? null, start_note: (r.start_note as string) ?? null, from_chain: (r.from_chain as string) ?? null, department: readDept(r.department) || null });
const asRun = (r: Record<string, unknown>): RunRow => ({ ...(r as unknown as RunRow), steps: (r.steps as JobStep[]) ?? [], budget_usd: num(r.budget_usd), spent_usd: num(r.spent_usd) });
const asStep = (r: Record<string, unknown>): StepRow => ({ ...(r as unknown as StepRow), value: r.value == null ? null : num(r.value), cost_usd: num(r.cost_usd), action_ids: (r.action_ids as string[]) ?? [] });
const mapOf = (r: { title: string; why: string | null; budget_usd: number; steps: JobStep[]; start?: JobStart }): JobMap => ({ title: r.title, why: r.why ?? "", budgetUsd: r.budget_usd, steps: r.steps, start: r.start });

// ---- Reading

/** Every job with its latest run and that run's steps, in two reads side by side, then one for the steps. */
export async function listJobs(): Promise<{ jobs: JobRow[]; runs: Map<string, RunRow>; steps: Map<string, StepRow[]> } | { missing: string }> {
  const [j, r] = await Promise.all([
    db().from("job_maps").select(J_COLS).eq("state", "ready").order("updated_at", { ascending: false }).limit(100),
    db().from("job_map_runs").select(R_COLS).order("started_at", { ascending: false }).limit(300),
  ]);
  if (j.error || r.error) return { missing: missing((j.error ?? r.error)!.message) };
  const runs = new Map<string, RunRow>();
  for (const x of (r.data ?? []).map((x) => asRun(x as Record<string, unknown>))) if (!runs.has(x.job_id)) runs.set(x.job_id, x);
  const ids = [...runs.values()].map((x) => x.id);
  const { data: s, error } = ids.length ? await db().from("job_map_steps").select(S_COLS).in("run_id", ids).order("idx") : { data: [], error: null };
  if (error) return { missing: missing(error.message) };
  const steps = new Map<string, StepRow[]>();
  for (const row of (s ?? []).map((x) => asStep(x as Record<string, unknown>))) steps.set(row.run_id, [...(steps.get(row.run_id) ?? []), row]);
  return { jobs: (j.data ?? []).map((x) => asJob(x as Record<string, unknown>)), runs, steps };
}

/** One job, its recent runs, and the steps of the run asked for (else the latest). */
export async function getJob(id: string, runId?: string | null): Promise<{ job: JobRow; runs: RunRow[]; run: RunRow | null; steps: StepRow[] } | null | { missing: string }> {
  if (!isUuid(id)) return null;
  const [j, r] = await Promise.all([
    db().from("job_maps").select(J_COLS).eq("id", id).maybeSingle(),
    db().from("job_map_runs").select(R_COLS).eq("job_id", id).order("started_at", { ascending: false }).limit(10),
  ]);
  if (j.error || r.error) return { missing: missing((j.error ?? r.error)!.message) };
  if (!j.data) return null;
  const runs = (r.data ?? []).map((x) => asRun(x as Record<string, unknown>));
  const run = (runId && runs.find((x) => x.id === runId)) || runs[0] || null;
  const { data: s, error } = run ? await db().from("job_map_steps").select(S_COLS).eq("run_id", run.id).order("idx") : { data: [], error: null };
  if (error) return { missing: missing(error.message) };
  return { job: asJob(j.data as Record<string, unknown>), runs, run, steps: (s ?? []).map((x) => asStep(x as Record<string, unknown>)) };
}
/** What a running job is doing right now, for the page's movement (step editor slice): every step's state, and for each
 *  working step a line from its run's own steps (its latest tool call, by label). Reads only; code writes every line. */
export async function jobPulse(runId: string): Promise<{ sig: string; going: boolean; lines: Record<string, string> } | null> {
  if (!isUuid(runId)) return null;
  const [r, s] = await Promise.all([
    db().from("job_map_runs").select("state, steps").eq("id", runId).maybeSingle(),
    db().from("job_map_steps").select("key, state, agent_run_id").eq("run_id", runId).order("idx"),
  ]);
  if (r.error || s.error || !r.data) return null;
  const rows = (s.data ?? []) as { key: string; state: string; agent_run_id: string | null }[];
  const working = rows.filter((x) => (x.state === "doing" || x.state === "queued") && x.agent_run_id);
  const ids = working.map((x) => x.agent_run_id as string);
  const { data: rs } = ids.length ? await db().from("run_steps").select("run_id, kind, tool").in("run_id", ids).order("idx").limit(400) : { data: [] };
  const byRun = new Map<string, PulseStep[]>();
  for (const x of (rs ?? []) as { run_id: string; kind: string; tool: string | null }[]) byRun.set(x.run_id, [...(byRun.get(x.run_id) ?? []), { kind: x.kind, tool: x.tool }]);
  const map = ((r.data as { steps: JobStep[] }).steps ?? []);
  const acts = new Set(map.flatMap((x) => (x.kind === "action" ? [x.action] : [])));
  const labels = Object.fromEntries(TOOL_LIST.map((t) => [t.id, t.label]));
  const lines: Record<string, string> = {};
  for (const x of rows) if (x.state === "queued") lines[x.key] = "Queued"; else if (x.state === "doing") lines[x.key] = pulseLine(x.agent_run_id ? byRun.get(x.agent_run_id) ?? [] : [], labels, acts);
  return { sig: pulseKey(rows), going: (r.data as { state: string }).state === "running", lines };
}
const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);

// ---- Saving a map

/** The hidden doer's spec: the step's own how. Only the owner's save writes it (the save is the grant). */
function doerSpec(s: ModelStep | ActionStep): AgentSpec {
  return {
    name: s.title, mandate: `One step of a job: ${s.title}`.slice(0, 200), directive: s.instructions, goodResult: s.doneWhen, model: s.model, effort: "medium",
    tools: s.kind === "action" ? [...s.tools, s.action] : [...s.tools], notionPages: [], limits: { maxSteps: RUN_LIMITS.maxSteps.default, maxCostUsd: JOBMAP_CAPS.stepUsd },
    outputName: s.title.slice(0, 80), readsFrom: [], reportPage: null,
  };
}

const randomDoer = () => `${DOER_PREFIX}${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;

/** Makes or updates each model and tool step's hidden doer; returns the steps with their doer ids. */
async function settleDoers(steps: JobStep[], by: string): Promise<JobStep[]> {
  const out: JobStep[] = [];
  for (const s of steps) {
    if (s.kind !== "model" && s.kind !== "action") { out.push(s); continue; }
    const spec = doerSpec(s);
    const known = s.doer ? (await db().from("agents").select("id").eq("id", s.doer).maybeSingle()).data : null;
    if (known && s.doer) {
      await db().from("agents").update({ name: spec.name, model: spec.model }).eq("id", s.doer);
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

/** Department names to offer in the editor: the old departments' names and the labels already on jobs (decided 2026-12-13). */
export async function deptNames(): Promise<string[]> {
  const [d, j] = await Promise.all([db().from("departments").select("name").limit(200), db().from("job_maps").select("department").eq("state", "ready").limit(200)]);
  const names = (r: { data: unknown; error: unknown }, k: string) => (r.error ? [] : ((r.data ?? []) as Record<string, unknown>[]).map((x) => x[k] as string));
  return deptChoices(names(d, "name"), names(j, "department"));
}

/** Saves a new map or a new version of one (owner only; the caller checks). Problems come back in plain words. */
export async function saveJob(id: string | null, raw: unknown, me: { email: string }, fromChain: string | null = null): Promise<{ ok: true; id: string } | { ok: false; text: string }> {
  const { map, problems } = readMap(raw, jobCatalog());
  if (problems.length) return { ok: false, text: problems.slice(0, 6).join(" ") };
  try {
    let before: JobRow | null = null;
    if (id) {
      if (!isUuid(id)) return { ok: false, text: "That job isn't here." };
      const { data, error } = await db().from("job_maps").select(J_COLS).eq("id", id).maybeSingle();
      if (error) return { ok: false, text: missing(error.message) };
      if (!data) return { ok: false, text: "That job isn't here." };
      before = asJob(data as Record<string, unknown>);
    }
    // a step keeps its doer only when the same step had it before (never one named in the request)
    const had = new Map((before?.steps ?? []).flatMap((s) => ("doer" in s && s.doer ? [[s.key, s.doer] as const] : [])));
    const steps = await settleDoers(map.steps.map((s) => (s.kind === "model" || s.kind === "action" ? { ...s, doer: had.get(s.key) } : s)), me.email);
    const row = { title: map.title, why: map.why || null, ...(map.department || before?.department ? { department: map.department || null } : {}), steps, budget_usd: map.budgetUsd, updated_at: new Date().toISOString(), start: map.start ?? BY_HAND };
    if (before) {
      const { error } = await db().from("job_maps").update({ ...row, version: before.version + 1 }).eq("id", before.id).eq("version", before.version);
      if (error) return { ok: false, text: missing(error.message) };
      if (fromChain && before.from_chain === fromChain) await chainOff(fromChain, me);
      await audit(me, "save_job", before.id, { title: map.title, steps: steps.length, version: before.version + 1 });
      return { ok: true, id: before.id };
    }
    const { data, error } = await db().from("job_maps").insert({ ...row, created_by: me.email, ...(fromChain ? { from_chain: fromChain } : {}) }).select("id").single();
    if (error || !data) return { ok: false, text: missing(error?.message ?? "Not saved.") };
    await audit(me, "save_job", data.id as string, { title: map.title, steps: steps.length, version: 1, ...(fromChain ? { from_chain: fromChain } : {}) });
    if (fromChain) await chainOff(fromChain, me);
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

// ---- Moving chains in (slice 2, part 2): the owner's save of a moved chain's job turns the chain off, so it never runs twice

/** Turns a chain off in the saved flow, as a new flow version; nothing when it is already off or gone. */
async function chainOff(key: string, me: { email: string }): Promise<void> {
  const flow = await loadFlow(await loadCrew());
  const c = flow.flow.chains.find((x) => x.key === key);
  if (!c || !c.on) return;
  await saveFlowVersion({ chains: flow.flow.chains.map((x) => (x.key === key ? { ...x, on: false } : x)) }, `Moved to jobs: ${c.name}`.slice(0, 200), me.email, flow.version);
  await audit(me, "move_chain_to_job", key, { chain: c.name });
}

/** The saved chains no job came from yet, each as the job it becomes (built in code), for the Jobs page. */
export async function chainsToMove(fallbackModel: string): Promise<{ key: string; name: string; on: boolean; map: Record<string, unknown>; notes: string[] }[]> {
  const [flow, moved] = await Promise.all([loadFlow(await loadCrew()), db().from("job_maps").select("from_chain").not("from_chain", "is", null)]);
  const done = new Set(((moved.data ?? []) as { from_chain: string }[]).map((r) => r.from_chain));
  const chains = toMove(flow.flow.chains as unknown as OldChain[], done);
  const ids = [...new Set(chains.flatMap((c) => c.steps.flatMap((s) => (s.agent ? [s.agent] : []))))];
  const agents = new Map<string, OldAgent>();
  if (ids.length) {
    const [a, d] = await Promise.all([
      db().from("agents").select("id, name, model").in("id", ids),
      db().from("agent_defs").select("agent_id, spec").in("agent_id", ids).eq("active", true),
    ]);
    const specs = new Map(((d.data ?? []) as { agent_id: string; spec: Record<string, unknown> }[]).map((r) => [r.agent_id, r.spec]));
    for (const r of (a.data ?? []) as { id: string; name: string; model: string }[]) {
      const sp = specs.get(r.id) ?? {};
      agents.set(r.id, { id: r.id, name: r.name, model: (sp.model as string) || r.model, directive: (sp.directive as string) ?? "", tools: Array.isArray(sp.tools) ? (sp.tools as string[]) : [], goodResult: (sp.goodResult as string) ?? "" });
    }
  }
  const cat = jobCatalog();
  return chains.map((c) => ({ key: c.key, name: c.name, on: c.on, ...chainToMap(c, agents, cat, fallbackModel) }));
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
export async function startRun(jobId: string, practice: boolean, facts: PreflightFacts, me: { email: string }, origin: string): Promise<{ ok: true; runId: string } | { ok: false; text: string; problems?: Problem[] }> {
  const got = await getJob(jobId);
  if (!got) return { ok: false, text: "That job isn't here." };
  if ("missing" in got) return { ok: false, text: got.missing };
  const map = mapOf(got.job);
  const problems = preflight(map, facts, practice, jobCatalog());
  if (problems.length) return { ok: false, text: "Fix these first, then start again.", problems };
  const { count, error: ce } = await db().from("job_map_runs").select("id", { count: "exact", head: true }).eq("state", "running");
  if (ce) return { ok: false, text: missing(ce.message) };
  if ((count ?? 0) >= JOBMAP_CAPS.activeRuns) return { ok: false, text: `At most ${JOBMAP_CAPS.activeRuns} job runs go at once. Stop one or let one finish.` };
  if (got.runs.some((r) => r.state === "running" && r.practice === practice)) return { ok: false, text: practice ? "A practice run of this job is already going." : "This job is already running." };
  const { data: run, error } = await db().from("job_map_runs").insert({ job_id: jobId, version: got.job.version, practice, steps: got.job.steps, budget_usd: got.job.budget_usd, started_by: me.email }).select("id").single();
  if (error || !run) return { ok: false, text: missing(error?.message ?? "Not started.") };
  const { error: se } = await db().from("job_map_steps").insert(map.steps.map((s, idx) => ({ run_id: run.id, key: s.key, idx })));
  if (se) { await db().from("job_map_runs").delete().eq("id", run.id); return { ok: false, text: se.message }; }
  await audit(me, practice ? "start_job_practice" : "start_job", jobId, { run: run.id, steps: map.steps.length });
  await advance(run.id as string, origin);
  return { ok: true, runId: run.id as string };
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
  for (let pass = 0; pass < JOBMAP_CAPS.steps + 2; pass++) {
    const got = await loadRun(runId);
    if (!got) return null;
    const { run, rows } = got;
    if (run.state !== "running") return run.state === "done" ? "done" : "stopped";
    const map = mapOf({ title: "", why: null, budget_usd: run.budget_usd, steps: run.steps });
    let changed = await settleHolding(rows);
    const values = new Map(rows.map((r) => [r.key, r.value]));
    for (const key of startable(map, rowsOf(rows))) {
      const s = map.steps.find((x) => x.key === key)!;
      const row = rows.find((r) => r.key === key)!;
      if (s.kind === "you") {
        changed = (await move(row.id, "waiting", { state: "yours", started_at: now() })) || changed;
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
      if (state === "done") await db().from("job_map_runs").update({ state: "done", ended_at: now() }).eq("id", run.id).eq("state", "running");
      return state;
    }
  }
  return null;
}

async function move(stepId: string, from: StepState, patch: Record<string, unknown>): Promise<boolean> {
  const { data } = await db().from("job_map_steps").update(patch).eq("id", stepId).eq("state", from).select("id");
  return !!data?.length;
}

/** Steps holding on cards: done once every card is applied, blocked when one is turned down, expired, refused or failed. */
async function settleHolding(rows: readonly StepRow[]): Promise<boolean> {
  const holding = rows.filter((r) => r.state === "holding" && r.action_ids.length);
  if (!holding.length) return false;
  const { data } = await db().from("agent_actions").select("id, status").in("id", holding.flatMap((r) => r.action_ids));
  const status = new Map((data ?? []).map((a) => [a.id as string, a.status as string]));
  let changed = false;
  for (const r of holding) {
    const h = holdOf(r.action_ids.map((id) => status.get(id) ?? "missing").filter((s) => s !== "missing"));
    if (h.state === "holding") continue;
    changed = (await move(r.id, "holding", h.state === "done" ? { state: "done", ended_at: now() } : { state: "blocked", why: h.why, ended_at: now() })) || changed;
  }
  return changed;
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
  if (!s || (s.kind !== "model" && s.kind !== "action") || !s.doer) return block("This step has no doer. Save the job's map again.");
  const cap = stepCap(run.budget_usd, run.spent_usd);
  if (cap === null) return block(`The job's $${run.budget_usd.toFixed(2)} budget is spent. Raise it on Edit map, then run the step again.`);
  const titles = new Map(run.steps.map((x) => [x.key, x.title]));
  const inputs = s.waitsOn.map((k) => rows.find((r) => r.key === k)).filter((r): r is StepRow => !!r && r.state === "done" && !!r.output).map((r) => ({ title: titles.get(r.key) ?? r.key, output: r.output as string }));
  const tz = await orgTz();
  const d = localDate(tz, 0);
  const spec: AgentSpec = { ...doerSpec(s), limits: { maxSteps: RUN_LIMITS.maxSteps.default, maxCostUsd: cap } };
  const prompt = stepPrompt({ job: (await jobTitle(run.job_id)) ?? "this job", step: s, n: idx + 1, of: run.steps.length, today: `${dayTitle(d)}, ${d} (${tz} time)`, inputs, practice: run.practice, again: row.attempts ? row.why : null });
  let out: Awaited<ReturnType<typeof runExplore>> | null = null;
  try {
    const res = await withRun(s.doer, run.practice ? PRACTICE_TRIGGER : JOBMAP_TRIGGER, async (runId) => {
      await db().from("job_map_steps").update({ agent_run_id: runId }).eq("id", stepId);
      // a practice run delivers nothing (its actions stay staged, shown as previews); a real one proposes at the gateway
      const r = await runExplore(spec, { agentId: s.doer!, runId, prompt, deliver: !run.practice, trying: run.practice, chat: true, brief: true });
      out = r;
      return { status: r.status, summary: r.summary, tokensIn: r.tokensIn, tokensOut: r.tokensOut, costUsd: r.costUsd, metrics: r.metrics, ...(r.brief ? { brief: r.brief } : {}) };
    });
    const cost = res.costUsd ?? 0;
    await addSpend(run.id, cost);
    const r = out as Awaited<ReturnType<typeof runExplore>> | null;
    if (res.status !== "ok" || !r || !r.finished) return block(`The run ${res.status === "skipped" ? "was skipped" : "didn't finish"}: ${res.summary.slice(0, 240)}`, { cost_usd: cost, agent_run_id: res.runId });
    const done = readDone(r.result);
    const output = done.output.slice(0, JOBMAP_CAPS.outputChars);
    if (!done.done) {
      // one more try, with why it wasn't done; then Blocked with Run again
      if (attempts <= JOBMAP_CAPS.retries) {
        await db().from("job_map_steps").update({ state: "queued", why: done.why, attempts, output, cost_usd: row.cost_usd + cost }).eq("id", stepId).eq("state", "doing");
        const jobId = await enqueue("jobmap_step", { stepId }, `jobmap:${stepId}:${Date.now()}`);
        if (jobId) await kick(origin, jobId);
        return { outcome: `Not done yet, trying once more: ${done.why.slice(0, 200)}`, runId: res.runId };
      }
      return block(`Not done: ${done.why}`, { output, cost_usd: row.cost_usd + cost });
    }
    if (s.kind === "action") {
      if (run.practice) {
        const staged = r.actions.filter((a) => a.status === "staged");
        if (!staged.length) return block("It didn't stage anything to propose.", { output, cost_usd: row.cost_usd + cost });
        const previews = staged.slice(0, 20).map((a) => previewOf(a, TOOLS[a.tool]?.label ?? a.tool));
        await db().from("job_map_steps").update({ state: "done", output, previews, attempts, why: null, cost_usd: row.cost_usd + cost, ended_at: now() }).eq("id", stepId).eq("state", "doing");
      } else {
        const { data: acts } = await db().from("agent_actions").select("id, status").eq("run_id", res.runId).limit(20);
        const ids = (acts ?? []).map((a) => a.id as string);
        const h = holdOf((acts ?? []).map((a) => a.status as string));
        if (h.state === "blocked") return block(h.why, { output, action_ids: ids, cost_usd: row.cost_usd + cost });
        await db().from("job_map_steps").update({ state: h.state === "done" ? "done" : "holding", output, action_ids: ids, attempts, why: null, cost_usd: row.cost_usd + cost, ...(h.state === "done" ? { ended_at: now() } : {}) }).eq("id", stepId).eq("state", "doing");
      }
    } else {
      await db().from("job_map_steps").update({ state: "done", output, attempts, why: null, cost_usd: row.cost_usd + cost, ended_at: now() }).eq("id", stepId).eq("state", "doing");
    }
    await advance(run.id, origin);
    return { outcome: res.summary.slice(0, 900), runId: res.runId };
  } catch (e) {
    return block(`The run failed: ${(e instanceof Error ? e.message : String(e)).slice(0, 240)}`);
  }
}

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
  if (!got || got.run.state !== "running" || !s || s.kind !== "you") return { ok: false, text: "That run isn't going any more." };
  const a = readAnswer(s, raw);
  if (typeof a === "string") return { ok: false, text: a };
  if (!(await move(row.id, "yours", { state: "done", output: a.output, value: a.value, answered_by: me.email, ended_at: now() }))) return { ok: false, text: "That step isn't waiting on you any more." };
  await audit(me, "answer_job_step", got.run.job_id, { step: s.title, run: got.run.id });
  await advance(got.run.id, origin);
  return { ok: true, text: "Done. The job moved on." };
}

/** Run again: a blocked step goes back to waiting and the run moves on (its tries count from zero). */
export async function retryStep(stepId: string, me: { email: string }, origin: string): Promise<{ ok: boolean; text: string }> {
  if (!isUuid(stepId)) return { ok: false, text: "That step isn't here." };
  const { data } = await db().from("job_map_steps").update({ state: "waiting", attempts: 0, action_ids: [], ended_at: null }).eq("id", stepId).eq("state", "blocked").select("run_id");
  if (!data?.length) return { ok: false, text: "That step isn't blocked any more." };
  const runId = data[0].run_id as string;
  await audit(me, "retry_job_step", runId, {});
  await advance(runId, origin);
  return { ok: true, text: "Running it again." };
}

/** Stops a run: nothing more starts; cards already made stay on the Inbox for a person to decide. */
export async function stopRun(runId: string, me: { email: string }): Promise<{ ok: boolean; text: string }> {
  if (!isUuid(runId)) return { ok: false, text: "That run isn't here." };
  const { data } = await db().from("job_map_runs").update({ state: "stopped", ended_at: now() }).eq("id", runId).eq("state", "running").select("job_id");
  if (!data?.length) return { ok: false, text: "That run isn't going any more." };
  await db().from("job_map_steps").update({ state: "blocked", why: "The run was stopped.", ended_at: now() }).eq("run_id", runId).in("state", ["waiting", "queued", "yours"]);
  await audit(me, "stop_job", data[0].job_id as string, { run: runId });
  return { ok: true, text: "Stopped." };
}

/** The scheduler's round (app/api/dispatch): every running run moves on, so steps holding on cards settle. Returns how many moved. */
export async function tickJobRuns(origin: string): Promise<number> {
  const { data, error } = await db().from("job_map_runs").select("id").eq("state", "running").limit(JOBMAP_CAPS.activeRuns * 2);
  if (error) return 0;
  let n = 0;
  for (const r of data ?? []) { if ((await advance(r.id as string, origin)) !== null) n++; }
  return n;
}
