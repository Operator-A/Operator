import "server-only";
// Projects (docs/projects.md, slices 1 and 2): the store, the `project_task` job and the owner agent's `project_checkin`
// job. The rules are in core/project-rules.ts, the check-in tools in core/project-tools.ts.
//
// - createProject, addTask, setBudget, setState: an owner's taps (dashboard/projectActions.ts checks the role first).
// - startTask: an approver's Start. The chart, the caps and the budget are checked in code; the task moves to Doing and
//   a `project_task` job runs it.
// - runProjectTask: the job. One run of the task's agent through withRun (trigger "project"), with its own version,
//   tools, Can do levels, daily and department budgets, minus report tools, and a cost cap that is what is left of the
//   project's budget. A finished run moves the task to Check with its result; a failed one moves it back to To do.
// - markDone, sendBack: an approver's check of a task in Check; reopenTask puts an owner agent's check back in Check.
// - setMode: the owner's switch (Watch, Ask me, Go). Go needs real runs on and a confirm; a breach drops it to Ask me.
// - queueCheckin, queueMorningCheckins, runProjectCheckin: in Ask me and Go the owner agent checks in each morning and
//   when a task reaches Check, at most 6 a day, while the business and real runs are on. Its plan is checked in code;
//   in Ask me it waits for decidePlan (an approver's Go or Not now, closed after a day by expirePlans), in Go it starts.
// Nothing here sends, pays or posts; an agent's proposals go through the gateway at that agent's own level.
import { db } from "@/core/db";
import { loadSpec, type AgentSpec } from "@/core/agent-spec";
import { loadMemory } from "@/core/memory";
import { agentNames, loadOrg, type Org } from "@/core/org";
import { runExplore } from "@/core/runner";
import { withRun } from "@/core/runs";
import { enqueue, kick } from "@/core/jobs";
import { env } from "@/core/env";
import { orgTz } from "@/core/tz";
import { dayTitle, localDate } from "@/core/time";
import { TOOLS, TOOL_LIST } from "@/core/tools/catalog";
import type { ToolDef } from "@/core/tools/types";
import { askTools } from "@/core/built";
import { DESK_TOOL_IDS } from "@/core/desk-rules";
import { LESSON_RULE } from "@/core/learning-rules";
import { needTool, type HeldNeeds } from "@/core/need-tool";
import { ASK_NEED, NONE, needMenu, needRule, needsFromText, readNeeds, type Need } from "@/core/need-rules";
import { orgOn } from "@/core/org-switch";
import { controlsOn } from "@/core/controls";
import { checkTaskTool, heldCheckin, noteTool, planTaskTool, suggestHireTool } from "@/core/project-tools";
import { HIRE_WHO, hireAsk, hireInput, hireWait, menuSection, readHire, type KeptHire } from "@/core/project-hire-rules";
import { AGENT_PACKS } from "@/core/packs";
import { fileProposal } from "@/core/proposals";
import { hireMenuNow } from "@/core/project-hires";
import { loadCrew } from "@/agents/registry";
import { loadFlow } from "@/core/flow";
import { startStep } from "@/core/chain";
import { readMetric, type ProjectMetric } from "@/core/project-metric-rules";
import { fmt } from "@/core/goal-rules";
import { readMeasures } from "@/core/measures";
import { NEED_SERVER } from "@/core/builtin-number-rules";
import { MCP_SERVERS, isMcpId } from "@/core/mcp-rules";
import { PLANNING, PLANNING_MISSING, numberBlock, numberSection, openingPrompt, openingRefusal, perRunWords, planningStale, type TeamFact } from "@/core/project-plan-rules";
import {
  AGENT_CHECK, CHECKIN_JOB, MODE_START, MODE_WORDS, PROJECTS_MISSING, PROJECT_CAPS, PROJECT_JOB, PROJECT_TRIGGER, budgetLeft, checkPlan, checkProject, checkTask,
  checkinCap, checkinPrompt, checkinRefusal, chainResult, dueWords, goDrop, isLiveProject, isOpenTask, morningDue, onProjects, ownerSeats, placeTasks, planCap, planExpired, projectPrompt,
  PROJECT_DRAFT_KEY, readProjectDraft, startRefusal, taskCap, taskReach, taskRefusal, blockOf, TEMPLATE_CAPS, type Block, type CheckinReason, type Mode, type PlannedTask, type ProjectDraft, type ProjectInput,
  type TaskInput, type TemplateTask,
} from "@/core/project-rules";

const missing = (m: string) => (/metric|project_readings/.test(m) ? METRIC_MISSING : /chain_key|chain_id/.test(m) ? CHAIN_TASKS_MISSING : /projects|project_tasks|project_log|project_checkins|schema cache|jobs_kind_check/.test(m) ? PROJECTS_MISSING : m);
const METRIC_MISSING = "Projects from a number aren’t set up yet: apply the migration 20270222090000_project_metric.sql, or describe the finish line in words.";
const CHAIN_TASKS_MISSING = "Chain tasks aren’t set up yet: apply the migration 20270211090000_project_chain_tasks.sql.";
const num = (v: unknown) => Number(v ?? 0) || 0;
/** The states that count toward the open-project cap: Planning ones too (decided 2026-12-11). */
const OPEN_STATES = ["planning", "active", "paused"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ProjectRow {
  id: string; title: string; done_when: string; owner_agent: string; department_id: string | null; due_on: string | null; budget_usd: number;
  mode: Mode; state: string; goal_id: string | null; spent_usd: number; fail_streak: number; created_by: string; created_at: string; updated_at: string; finished_at: string | null;
  /** The number it moves (decided 2026-12-11), or null for a project made from words or before the migration. */
  metric: ProjectMetric | null;
}
export interface TaskRow {
  id: string; project_id: string; title: string; done_when: string | null; agent_id: string; state: string; due_on: string | null; added_by: string; by_agent: boolean;
  run_id: string | null; result: string | null; outside: boolean; cost_usd: number; failed: boolean; note: string | null; checked_by: string | null; position: number;
  created_at: string; started_at: string | null; ended_at: string | null; done_at: string | null;
  /** Slice 3: the saved chain it runs instead of one agent's run, and the chain run it started. */
  chain_key: string | null; chain_id: string | null;
  /** Needs a tool (docs/needs.md): what its last run named as missing, cleared when it starts again. */
  needs: Need[];
  /** Projects from a number slice 3: the hire card this step waits for, until an approver hires its agent. */
  hire_id: string | null;
}
export interface LogRow { id: string; at: string; who: string; kind: "owner" | "agent" | "code"; what: string; run_id: string | null; cost_usd: number | null }

const P_COLS = "id, title, done_when, owner_agent, department_id, due_on, budget_usd, mode, state, goal_id, spent_usd, fail_streak, created_by, created_at, updated_at, finished_at";
const T_COLS = "id, project_id, title, done_when, agent_id, state, due_on, added_by, by_agent, run_id, result, outside, cost_usd, failed, note, checked_by, position, created_at, started_at, ended_at, done_at, chain_key, chain_id, needs, hire_id";
const asP = (r: Record<string, unknown>) => ({ ...r, budget_usd: num(r.budget_usd), spent_usd: num(r.spent_usd), fail_streak: num(r.fail_streak), metric: readMetric(r.metric) }) as ProjectRow;
// projects.metric comes with the migration 20270222090000_project_metric.sql: until it is applied, read without it
const P_COLS_M = `${P_COLS}, metric`;
const noMetricCol = (e: { message: string } | null) => !!e && /metric/.test(e.message);
const asT = (r: Record<string, unknown>) => ({ ...r, cost_usd: num(r.cost_usd), needs: readNeeds(r.needs), hire_id: typeof r.hire_id === "string" ? r.hire_id : null }) as TaskRow;
const asL = (r: Record<string, unknown>) => ({ ...r, cost_usd: r.cost_usd == null ? null : num(r.cost_usd) }) as LogRow;

// ---- Reading

/** Every project with its tasks, newest first; null when the tables aren't there yet. Two reads, side by side. */
export async function listProjects(): Promise<{ projects: ProjectRow[]; tasks: TaskRow[] } | null> {
  const [p0, t] = await Promise.all([
    db().from("projects").select(P_COLS_M).order("created_at", { ascending: false }).limit(100),
    db().from("project_tasks").select(T_COLS).order("position").limit(3000),
  ]);
  const p = noMetricCol(p0.error) ? await db().from("projects").select(P_COLS).order("created_at", { ascending: false }).limit(100) : p0;
  if (p.error || t.error) return null;
  return { projects: (p.data ?? []).map((r) => asP(r as Record<string, unknown>)), tasks: (t.data ?? []).map((r) => asT(r as Record<string, unknown>)) };
}

/** One project, its tasks and (when asked) its log, in one round. Null when it isn't there or the tables aren't. */
export async function getProject(id: string, withLog: boolean): Promise<{ project: ProjectRow; tasks: TaskRow[]; log: LogRow[] } | null> {
  if (!UUID.test(id)) return null;
  const [p0, t, l] = await Promise.all([
    db().from("projects").select(P_COLS_M).eq("id", id).maybeSingle(),
    db().from("project_tasks").select(T_COLS).eq("project_id", id).order("position").limit(500),
    withLog ? db().from("project_log").select("id, at, who, kind, what, run_id, cost_usd").eq("project_id", id).order("at", { ascending: false }).limit(200) : Promise.resolve({ data: [], error: null }),
  ]);
  const p = noMetricCol(p0.error) ? await db().from("projects").select(P_COLS).eq("id", id).maybeSingle() : p0;
  if (p.error || !p.data || t.error) return null;
  return { project: asP(p.data as Record<string, unknown>), tasks: (t.data ?? []).map((r) => asT(r as Record<string, unknown>)), log: (l.data ?? []).map((r) => asL(r as Record<string, unknown>)) };
}

async function log(projectId: string, who: string, kind: LogRow["kind"], what: string, extra: { run_id?: string | null; cost_usd?: number | null } = {}) {
  await db().from("project_log").insert({ project_id: projectId, who: who.slice(0, 60) || "Someone", kind, what: what.slice(0, 400) || "—", ...extra })
    .then(({ error }) => { if (error) console.error(`[projects] log ${projectId}`, error.message); });
}
/** A person's name in the log: "You" is what the page shows for the person reading, so the log keeps the sign-in's name part. */
const person = (email: string) => email.split("@")[0].slice(0, 60) || "Someone";

// ---- An owner's taps

/**
 * Saves a new project at Ask me (or Watch, when the owner picks it; never Go). Owner only (dashboard/projectActions.ts).
 * `tasks` (slice 3: from a pack's template or a draft) land in To do, each checked like Add task; one that goes to an
 * agent no longer in reach goes to the owner agent. `fromDraft` clears the waiting draft once it's saved.
 */
export async function createProject(input: ProjectInput & { mode?: unknown; tasks?: readonly TemplateTask[]; fromDraft?: boolean; metric?: ProjectMetric | null }, by: string): Promise<{ ok: true; id: string } | { ok: false; text: string }> {
  const org = await loadOrg();
  const owners = ownerSeats(org);
  const tz = await orgTz();
  const { count, error: ce } = await db().from("projects").select("id", { count: "exact", head: true }).in("state", OPEN_STATES);
  if (ce) return { ok: false, text: missing(ce.message) };
  const checked = checkProject(input, owners.map((o) => o.agentId), localDate(tz, 0), count ?? 0);
  if ("refuse" in checked) return { ok: false, text: checked.refuse };
  const c = checked.ok;
  const seat = owners.find((o) => o.agentId === c.owner)!;
  const mode: Mode = input.mode === "watch" ? "watch" : MODE_START;
  const { data, error } = await db().from("projects").insert({
    title: c.title, done_when: c.doneWhen, owner_agent: c.owner, department_id: seat.deptId, due_on: c.dueOn, budget_usd: c.budgetUsd, goal_id: c.goalId,
    mode, state: "active", created_by: by.slice(0, 200), ...(input.metric ? { metric: input.metric } : {}),
  }).select("id").single();
  if (error || !data) return { ok: false, text: missing(error?.message ?? "The project wasn’t saved.") };
  const names = await agentNames([c.owner]);
  if (input.metric) await saveReading(data.id as string, input.metric.startDay, input.metric.start);
  await log(data.id as string, person(by), "owner", `Created the project${input.metric ? ` to move ${input.metric.label.toLowerCase()} (${fmt(input.metric.start, input.metric.unit)} today)` : ""} at ${MODE_WORDS[mode]}, owner ${names[c.owner] ?? c.owner}${c.dueOn ? `, due ${c.dueOn}` : ""}, budget $${c.budgetUsd.toFixed(2)}.`);
  const start = (input.tasks ?? []).slice(0, TEMPLATE_CAPS.tasks);
  if (start.length) {
    const reach = taskReach(org, c.owner);
    const rows = placeTasks(start, reach, c.owner).map((t, i) => checkTask({ title: t.title, doneWhen: t.doneWhen, agent: t.agent, due: "" }, reach, i))
      .flatMap((x, i) => ("ok" in x ? [{ project_id: data.id, title: x.ok.title, done_when: x.ok.doneWhen, agent_id: x.ok.agentId, added_by: by.slice(0, 200), position: i + 1 }] : []));
    const { error: te } = rows.length ? await db().from("project_tasks").insert(rows) : { error: null };
    if (te) console.error("[projects] starting tasks", te.message);
    else if (rows.length) await log(data.id as string, person(by), "owner", `Added ${rows.length} task${rows.length === 1 ? "" : "s"} to To do from the ${input.fromDraft ? "draft" : "template"}.`);
  }
  if (input.fromDraft) await discardDraft();
  return { ok: true, id: data.id as string };
}

/** Adds a task to To do. Owner only. Who it goes to is checked against the chart now and again at Start. */
export async function addTask(projectId: string, input: TaskInput, by: string): Promise<{ ok: boolean; text: string }> {
  const got = await getProject(projectId, false);
  if (!got) return { ok: false, text: "That project isn’t there." };
  if (!isLiveProject(got.project.state)) return { ok: false, text: "The project has ended." };
  const [org, chains] = await Promise.all([loadOrg(), String(input.chain ?? "").trim() ? savedChains() : Promise.resolve([])]);
  const reach = taskReach(org, got.project.owner_agent);
  const checked = checkTask(input, reach, got.tasks.filter((t) => isOpenTask(t.state)).length, chains.map((x) => x.key));
  if ("refuse" in checked) return { ok: false, text: checked.refuse };
  const c = checked.ok;
  const position = got.tasks.reduce((m, t) => Math.max(m, t.position), 0) + 1;
  const { error } = await db().from("project_tasks").insert({ project_id: projectId, title: c.title, done_when: c.doneWhen, agent_id: c.agentId, due_on: c.dueOn, added_by: by.slice(0, 200), position, ...(c.chainKey ? { chain_key: c.chainKey } : {}) });
  if (error) return { ok: false, text: missing(error.message) };
  const names = await agentNames([c.agentId]);
  const chainName = c.chainKey ? chains.find((x) => x.key === c.chainKey)?.name ?? c.chainKey : null;
  await log(projectId, person(by), "owner", chainName ? `Added “${c.title}”: runs the ${chainName} chain.` : `Added “${c.title}” for ${names[c.agentId] ?? c.agentId}.`);
  await touch(projectId);
  return { ok: true, text: `Added “${c.title}” to To do.` };
}

const touch = (id: string) => db().from("projects").update({ updated_at: new Date().toISOString() }).eq("id", id).then(() => undefined);

/** Changes the budget. Owner only; the action checks the range and asks a confirm on a raise first. */
export async function setBudget(projectId: string, next: number, before: number, by: string): Promise<{ ok: boolean; text: string }> {
  const { data, error } = await db().from("projects").update({ budget_usd: next, updated_at: new Date().toISOString() }).eq("id", projectId).in("state", ["active", "paused"]).select("id");
  if (error) return { ok: false, text: missing(error.message) };
  if (!data?.length) return { ok: false, text: "The project has ended." };
  await log(projectId, person(by), "owner", `${next > before ? "Raised" : "Lowered"} the budget from $${before.toFixed(2)} to $${next.toFixed(2)}.`);
  return { ok: true, text: `Budget is now $${next.toFixed(2)}.` };
}

const STATE_MOVES: Record<string, { from: string[]; words: string; log: string }> = {
  paused: { from: ["active"], words: "Paused. Nothing starts until you resume it.", log: "Paused the project." },
  active: { from: ["paused"], words: "Resumed.", log: "Resumed the project." },
  done: { from: ["active", "paused"], words: "Finished. It moves to Done.", log: "Finished the project." },
  dropped: { from: ["active", "paused"], words: "Dropped. It moves to Done.", log: "Dropped the project." },
};

/** Pause, Resume, Finish or Drop. Owner only. Nothing new starts; a run in Doing stops at its next turn and goes back to To do. */
export async function setState(projectId: string, next: "active" | "paused" | "done" | "dropped", by: string): Promise<{ ok: boolean; text: string }> {
  const move = STATE_MOVES[next];
  const at = new Date().toISOString();
  const { data, error } = await db().from("projects").update({ state: next, updated_at: at, ...(next === "done" || next === "dropped" ? { finished_at: at } : {}) })
    .eq("id", projectId).in("state", move.from).select("id");
  if (error) return { ok: false, text: missing(error.message) };
  if (!data?.length) return { ok: false, text: "The project has moved on since." };
  if (next === "dropped") await db().from("project_tasks").update({ state: "dropped", ended_at: at }).eq("project_id", projectId).eq("state", "todo");
  await log(projectId, person(by), "owner", move.log);
  return { ok: true, text: move.words };
}

// ---- Start, Done, Send back (an approver's taps)

async function agentFacts(id: string) {
  const [row, spec] = await Promise.all([
    db().from("agents").select("id, enabled, stage, runs_on").eq("id", id).maybeSingle()
      .then((x) => (x.error ? db().from("agents").select("id, enabled").eq("id", id).maybeSingle() : x)) as Promise<{ data: { enabled: boolean; stage?: string | null; runs_on?: string | null } | null }>,
    db().from("agent_defs").select("agent_id").eq("agent_id", id).eq("active", true).maybeSingle(),
  ]);
  const r = row.data;
  return r ? { onDuty: !!r.enabled, retired: r.stage === "retired", claude: r.runs_on === "claude", hasSpec: !!spec.data } : null;
}

/**
 * Blocked (docs/projects.md, decided 2026-12-11): why each To do task can't simply go ahead, read again now from the chart,
 * its agent and its chain (blockOf). Tasks that aren't blocked are left out. `had` passes the chart and chains already read.
 */
export async function blockedTasks(p: { owner_agent: string }, tasks: readonly TaskRow[], had: { org?: Org | null; chains?: readonly { key: string }[]; hires?: Map<string, { name: string; why: string | null }> } = {}): Promise<Map<string, Block>> {
  const todo = tasks.filter((t) => t.state === "todo");
  if (!todo.length) return new Map();
  // a step waiting on a hire card (slice 3) is blocked until that agent is hired; settled ones move to it here
  const hires = had.hires ?? await settleHires(todo);
  const ids = [...new Set(todo.filter((t) => !t.chain_key).map((t) => t.agent_id))];
  const [org, facts, chains] = await Promise.all([
    had.org !== undefined ? Promise.resolve(had.org) : loadOrg(),
    Promise.all(ids.map((id) => agentFacts(id).catch(() => null))),
    had.chains ? Promise.resolve(had.chains) : todo.some((t) => t.chain_key) ? savedChains() : Promise.resolve([]),
  ]);
  const agent = new Map(ids.map((id, i) => [id, facts[i]]));
  const reach = taskReach(org, p.owner_agent);
  const out = new Map<string, Block>();
  for (const t of todo) {
    const waits = hires.get(t.id)?.why;
    if (waits) { out.set(t.id, { kind: "start", why: waits }); continue; }
    const b = blockOf(t, taskRefusal({ task: t, reach, agent: agent.get(t.agent_id) ?? null, chainSaved: chains.some((c) => c.key === t.chain_key) }));
    if (b) out.set(t.id, b);
  }
  return out;
}

/** Start on a To do card: checks in code, moves it to Doing and queues its run. `who` names an owner agent's start (Go). */
export async function startTask(taskId: string, by: string, origin: string, who?: { name: string }): Promise<{ ok: boolean; text: string }> {
  const { data: t, error } = await db().from("project_tasks").select(T_COLS).eq("id", taskId).maybeSingle();
  if (error) return { ok: false, text: missing(error.message) };
  if (!t) return { ok: false, text: "That task isn’t there." };
  const task = asT(t as Record<string, unknown>);
  const got = await getProject(task.project_id, false);
  if (!got) return { ok: false, text: "That project isn’t there." };
  // a step for a hire never starts before that agent is hired; once it is, the step is the new agent's (checked as usual below)
  if (task.hire_id) {
    const waits = (await settleHires([task])).get(task.id)?.why;
    if (waits) return { ok: false, text: waits };
  }
  const [org, agent, names, chains] = await Promise.all([loadOrg(), agentFacts(task.agent_id), agentNames([task.agent_id]), task.chain_key ? savedChains() : Promise.resolve([])]);
  const why = startRefusal({ project: got.project, task, doing: got.tasks.filter((x) => x.state === "doing").length, reach: taskReach(org, got.project.owner_agent), agent, chainSaved: chains.some((x) => x.key === task.chain_key) });
  if (why) return { ok: false, text: why };
  const at = new Date().toISOString();
  const { data: moved, error: e2 } = await db().from("project_tasks").update({ state: "doing", started_at: at, ended_at: null, failed: false, run_id: null, needs: null }).eq("id", taskId).eq("state", "todo").select("id");
  if (e2) return { ok: false, text: missing(e2.message) };
  if (!moved?.length) return { ok: false, text: "That task isn’t in To do any more." };
  const job = await enqueue(PROJECT_JOB, { taskId }, `project-task:${taskId}:${at}`).catch((e) => { console.error("[projects] enqueue", e); return null; });
  if (!job) {
    await db().from("project_tasks").update({ state: "todo", started_at: null }).eq("id", taskId).eq("state", "doing");
    return { ok: false, text: PROJECTS_MISSING };
  }
  const where = origin || env.dashboardUrl || "";
  // without an address to kick, the scheduler starts it within 15 minutes
  if (where) await kick(where, job);
  const name = task.chain_key ? `the ${chains.find((x) => x.key === task.chain_key)?.name ?? task.chain_key} chain` : names[task.agent_id] ?? task.agent_id;
  await log(task.project_id, who ? who.name : person(by), who ? "agent" : "owner", `Started “${task.title}” (${name}).`);
  return { ok: true, text: `${task.chain_key ? `Started ${name}` : `${name} started`}: ${task.title}` };
}

/** Done on a Check card. */
export async function markDone(taskId: string, by: string): Promise<{ ok: boolean; text: string }> {
  const at = new Date().toISOString();
  const { data, error } = await db().from("project_tasks").update({ state: "done", done_at: at, checked_by: by.slice(0, 200) }).eq("id", taskId).eq("state", "check").select("project_id, title");
  if (error) return { ok: false, text: missing(error.message) };
  const row = data?.[0] as { project_id: string; title: string } | undefined;
  if (!row) return { ok: false, text: "That task isn’t waiting in Check any more." };
  await log(row.project_id, person(by), "owner", `Checked “${row.title}”. Done.`);
  await touch(row.project_id);
  return { ok: true, text: "Done." };
}

/** Send back on a Check card: back to To do with a note, for the agent's next run. */
export async function sendBack(taskId: string, note: string, by: string): Promise<{ ok: boolean; text: string }> {
  const { data, error } = await db().from("project_tasks").update({ state: "todo", note: note || null, ended_at: null }).eq("id", taskId).eq("state", "check").select("project_id, title");
  if (error) return { ok: false, text: missing(error.message) };
  const row = data?.[0] as { project_id: string; title: string } | undefined;
  if (!row) return { ok: false, text: "That task isn’t waiting in Check any more." };
  await log(row.project_id, person(by), "owner", `Sent back “${row.title}”${note ? `: ${note}` : "."}`);
  await touch(row.project_id);
  return { ok: true, text: "Sent back to To do." };
}

/** Do it myself (docs/needs.md): a stuck To do task the owner does by hand goes to Check, needs cleared, noted as theirs. */
export async function takeTask(taskId: string, by: string): Promise<{ ok: boolean; text: string }> {
  const { data, error } = await db().from("project_tasks").update({ state: "check", needs: null, note: "Done by hand by a person.", ended_at: new Date().toISOString() })
    .eq("id", taskId).eq("state", "todo").not("needs", "is", null).select("project_id, title");
  if (error) return { ok: false, text: missing(error.message) };
  const row = data?.[0] as { project_id: string; title: string } | undefined;
  if (!row) return { ok: false, text: "That task isn’t waiting on a tool any more." };
  await log(row.project_id, person(by), "owner", `Took “${row.title}” to do by hand. Moved to Check.`);
  await touch(row.project_id);
  return { ok: true, text: "Moved to Check as yours. Tap Done when it is." };
}

/** One stuck task's need, read again from the row for the owner's Give it (dashboard/actions.ts giveNeededTool). */
export async function taskNeed(taskId: string, tool: string): Promise<{ agentId: string; projectId: string; title: string } | null> {
  const { data } = await db().from("project_tasks").select("agent_id, project_id, title, state, needs").eq("id", taskId).maybeSingle();
  const r = data as { agent_id: string; project_id: string; title: string; state: string; needs: unknown } | null;
  if (!r || r.state !== "todo" || !readNeeds(r.needs).some((n) => n.tool === tool)) return null;
  return { agentId: r.agent_id, projectId: r.project_id, title: r.title };
}

/** Logs the owner's Give it on the project. */
export const logGive = (projectId: string, by: string, what: string) => log(projectId, person(by), "owner", what);

// ---- The job

/** A `project_task` job's payload: one task to run. */
export const readProjectPayload = (p: unknown): { taskId: string } | null => {
  const o = p && typeof p === "object" ? (p as Record<string, unknown>) : null;
  return o && typeof o.taskId === "string" && UUID.test(o.taskId) ? { taskId: o.taskId } : null;
};

async function today(): Promise<string> {
  const tz = await orgTz();
  const d = localDate(tz, 0);
  return `${dayTitle(d)}, ${d} (${tz} time)`;
}

/** Ends the task's run: a finished one to Check, anything else back to To do, failed. Adds the cost to the project. */
async function endTask(task: TaskRow, ok: boolean, patch: { result: string; run_id: string | null; outside: boolean; cost_usd: number }) {
  await endRow(task, ok, patch);
  await addSpend(task.project_id, patch.cost_usd, ok ? "ok" : "failed");
}
async function endRow(task: TaskRow, ok: boolean, patch: { result: string; run_id: string | null; outside: boolean; cost_usd: number }) {
  const at = new Date().toISOString();
  await db().from("project_tasks").update({ state: ok ? "check" : "todo", ended_at: at, failed: !ok, ...patch, result: patch.result.slice(0, PROJECT_CAPS.resultChars) })
    .eq("id", task.id).eq("state", "doing");
}

/** A finished run that named tools it needs (docs/needs.md): back to To do with them, its cost counted, the fail streak left alone. */
async function stuckTask(task: TaskRow, needs: readonly Need[], patch: { result: string; run_id: string | null; outside: boolean; cost_usd: number }) {
  await db().from("project_tasks").update({ state: "todo", ended_at: new Date().toISOString(), failed: false, needs, ...patch, result: patch.result.slice(0, PROJECT_CAPS.resultChars) })
    .eq("id", task.id).eq("state", "doing");
  await addSpend(task.project_id, patch.cost_usd, "checkin");
}
const toolName = (id: string) => TOOLS[id]?.label ?? (id === ASK_NEED ? "Ask you questions" : id);

/**
 * Adds a run's cost to its project, and counts a task run's failure ("ok" clears the count, "failed" adds one; a check-in
 * leaves it). Then, in Go, a budget run out or too many failures drops it to Ask me, logged.
 */
async function addSpend(projectId: string, cost: number, run: "ok" | "failed" | "checkin") {
  // read, then add: two runs of one project ending in the same instant could miss a few cents; withRun's budgets still hold
  const { data } = await db().from("projects").select("mode, budget_usd, spent_usd, fail_streak").eq("id", projectId).maybeSingle();
  const p = data as { mode?: string; budget_usd?: unknown; spent_usd?: unknown; fail_streak?: unknown } | null;
  if (!p) return;
  const next = { mode: String(p.mode ?? "watch"), budget_usd: num(p.budget_usd), spent_usd: Math.round((num(p.spent_usd) + Math.max(0, cost)) * 10000) / 10000, fail_streak: run === "ok" ? 0 : run === "failed" ? num(p.fail_streak) + 1 : num(p.fail_streak) };
  const why = goDrop(next);
  await db().from("projects").update({ spent_usd: next.spent_usd, fail_streak: next.fail_streak, updated_at: new Date().toISOString(), ...(why ? { mode: "ask" } : {}) }).eq("id", projectId);
  if (why) await log(projectId, "OPERATOR", "code", `Back to Ask me from Go: ${why}. The owner agent proposes and you tap Go.`);
}

/**
 * The project a draft came from (approval cards slice 2, decision 7): the active project whose task run made it, with what
 * its budget has left. Null when the draft didn't come from a project task.
 */
export async function projectOfRun(runId: string | null | undefined): Promise<{ id: string; left: number } | null> {
  if (!runId) return null;
  const { data: t } = await db().from("project_tasks").select("project_id").eq("run_id", runId).maybeSingle();
  if (!t?.project_id) return null;
  const { data: p } = await db().from("projects").select("id, state, budget_usd, spent_usd").eq("id", t.project_id).maybeSingle();
  if (!p || p.state !== "active") return null;
  return { id: p.id as string, left: Math.max(0, num(p.budget_usd) - num(p.spent_usd)) };
}

/** A revision of a project's draft is charged to the project's budget and noted on its log. */
export async function chargeRevision(projectId: string, who: string, cost: number, line: string, runId: string | null): Promise<void> {
  await addSpend(projectId, cost, "checkin");
  await log(projectId, who, "agent", line, { run_id: runId, cost_usd: cost });
}

/** The `project_task` job (app/api/jobs): one run of the task's agent through withRun. */
export async function runProjectTask(taskId: string, origin = ""): Promise<{ failed?: boolean; outcome: string; runId?: string }> {
  const { data: t, error } = await db().from("project_tasks").select(T_COLS).eq("id", taskId).maybeSingle();
  if (error) throw new Error(missing(error.message));
  const task = t ? asT(t as Record<string, unknown>) : null;
  if (!task || task.state !== "doing" || task.run_id || task.chain_id) return { outcome: "That task isn’t waiting to run any more." };
  const got = await getProject(task.project_id, false);
  if (!got) return { failed: true, outcome: "The project isn’t there." };
  const p = got.project;
  const back = async (why: string) => {
    await endTask(task, false, { result: why, run_id: null, outside: false, cost_usd: 0 });
    await log(p.id, "OPERATOR", "code", `Didn’t start “${task.title}”: ${why}`);
    return { failed: true, outcome: why };
  };
  // the chart, duty and the budget are read again at the run, never from the tap
  const [org, agent, flow] = await Promise.all([loadOrg(), agentFacts(task.agent_id), task.chain_key ? loadFlow(await loadCrew()) : Promise.resolve(null)]);
  const chain = task.chain_key ? flow?.flow.chains.find((x) => x.key === task.chain_key) ?? null : null;
  const why = startRefusal({ project: p, task: { ...task, state: "todo" }, doing: 0, reach: taskReach(org, p.owner_agent), agent, chainSaved: !!chain });
  if (why) return back(why);
  if (chain) {
    // a chain task (slice 3): start the saved chain from its first step, as Run chain does; each step is its own run through
    // withRun with its own agent, and the chain's end moves this task on (endChainTask). Its steps' cost counts at the end.
    const chainId = crypto.randomUUID();
    const { data: claimed } = await db().from("project_tasks").update({ chain_id: chainId }).eq("id", task.id).eq("state", "doing").is("chain_id", null).select("id");
    if (!claimed?.length) return { outcome: "That task’s chain already started." };
    try { await startStep(origin || env.dashboardUrl || "", chain, { chainId, key: chain.key, step: 0, manual: true, task: task.id }); }
    catch (e) { await db().from("project_tasks").update({ chain_id: null }).eq("id", task.id); return back(`The chain couldn’t start: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`); }
    await log(p.id, "OPERATOR", "code", `The ${chain.name} chain started for “${task.title}”.`);
    return { outcome: `Started the ${chain.name} chain.` };
  }
  const loaded = await loadSpec(task.agent_id).catch(() => null);
  if (!loaded) return back("That agent has no saved version yet.");
  const base = loaded.spec;
  // a project task lends nothing: the agent's own tools minus report tools (nothing is filed for the owner from a task)
  const spec: AgentSpec = { ...base, tools: base.tools.filter((id) => TOOLS[id]?.kind !== "report"), limits: { maxSteps: base.limits.maxSteps, maxCostUsd: taskCap(p, base.limits.maxCostUsd) }, outputName: "project task result" };
  const names = await agentNames([p.owner_agent, task.agent_id]);
  const before = got.tasks.filter((x) => x.id !== task.id && (x.state === "check" || x.state === "done") && x.result).map((x) => ({ title: x.title, result: x.result as string }));
  // a task is work: withRun hands it what happened since the agent's previous work run too (docs/learning.md)
  const when = await today();
  // Ask you questions (when its Can do row is Allow) and the desk come with a task run as with any work run (docs/needs.md,
  // slice 1 fixed project runs missing them), and Name a tool you need with a menu built in code from the catalog
  const asking = await askTools(task.agent_id).catch(() => null);
  const menu = needMenu(TOOL_LIST, spec.tools, !!asking);
  const held: HeldNeeds = { needs: [] };
  const need = needTool(menu.ids, held);
  const extra: Record<string, ToolDef> = { ...(asking?.tools ?? {}), [need.id]: need };
  const runSpec: AgentSpec = { ...spec, tools: [...new Set([...spec.tools, ...DESK_TOOL_IDS, ...Object.keys(extra)])] };
  let result: string | null = null, outside = false, finished = false;
  try {
    const res = await withRun(task.agent_id, PROJECT_TRIGGER, async (runId, memory) => {
      await db().from("project_tasks").update({ run_id: runId }).eq("id", task.id);
      const memoryBlock = [needRule(menu.text), memory?.block ?? "", asking?.rules ?? "", memory?.evidence.length ? LESSON_RULE : ""].filter(Boolean).join("\n\n");
      const r = await runExplore(runSpec, {
        agentId: task.agent_id, runId, memoryBlock, deliver: true, chat: true, brief: true, desk: true, tools: { ...TOOLS, ...extra },
        prompt: projectPrompt({ project: p.title, doneWhen: p.done_when, task: task.title, taskDoneWhen: task.done_when, note: task.note, today: when, owner: names[p.owner_agent] ?? p.owner_agent, isOwner: task.agent_id === p.owner_agent, before }),
        // a person's Pause or Drop stops the run at its next turn
        halt: async () => { const { data } = await db().from("projects").select("state").eq("id", p.id).maybeSingle(); return data?.state !== "active"; },
      });
      result = r.finished && r.result ? r.result : r.summary;
      outside = r.outside ?? true;
      finished = r.finished;
      return {
        status: r.status, summary: r.summary, tokensIn: r.tokensIn, tokensOut: r.tokensOut, costUsd: r.costUsd, metrics: r.metrics,
        ...(r.brief ? { brief: r.brief } : {}),
        // the desk (docs/desk.md): its notebook and where it left off, from a finished run only; withRun cleans and saves them
        readMemory: !!memory && r.finished,
        ...(r.finished && r.notes ? { remember: r.notes } : {}),
        ...(r.finished && r.leftOff !== undefined ? { leftOff: r.leftOff } : {}),
        ...(r.finished && r.lesson !== undefined ? { lesson: r.lesson } : {}),
        ...(r.finished && r.skill !== undefined ? { skill: r.skill } : {}),
      };
    });
    const ok = res.status === "ok" && finished;
    const cost = res.costUsd ?? 0;
    const text = String(result ?? res.summary);
    const name = names[task.agent_id] ?? task.agent_id;
    // it wrote a menu tool's id in its result instead of calling need_tool: the same request, from code's own match
    if (ok && !held.needs.length) {
      held.needs = needsFromText(text, menu.ids);
      if (held.needs.length && res.runId) await db().from("agent_runs").update({ needs: held.needs }).eq("id", res.runId);
    }
    // it finished but named a tool it needs: back to To do with them, for the owner's Give it and Run again. Not a
    // failed run (the fail streak stays), and not Check, since the work isn't done
    if (ok && held.needs.length) {
      await stuckTask(task, held.needs, { result: text, run_id: res.runId, outside, cost_usd: cost });
      await log(p.id, name, "agent", `Needs ${held.needs.map((n) => n.tool === NONE ? "a tool OPERATOR doesn’t have" : toolName(n.tool)).join(", ")} for “${task.title}”. Back to To do.`, { run_id: res.runId, cost_usd: cost });
      return { outcome: `Needs a tool: ${held.needs.map((n) => n.tool).join(", ")}`, runId: res.runId };
    }
    await endTask(task, ok, { result: ok ? text : `Run ${res.status === "skipped" ? "skipped" : "didn’t finish"}: ${text}`, run_id: res.runId, outside, cost_usd: cost });
    await log(p.id, name, "agent", ok ? `Finished “${task.title}”. Moved to Check.` : `Run ${res.status === "skipped" ? "skipped" : "didn’t finish"}: ${text.slice(0, 200)} Back to To do.`, { run_id: res.runId, cost_usd: cost });
    // a task reaching Check wakes the owner agent in Ask me and Go (inside its caps); never stops the job
    if (ok) await queueCheckin(p.id, "check", origin).catch((e) => console.error("[projects] check-in", e instanceof Error ? e.message : e));
    return { failed: !ok, outcome: res.summary.slice(0, 900), runId: res.runId };
  } catch (e) {
    const w = (e instanceof Error ? e.message : String(e)).slice(0, 300);
    await endTask(task, false, { result: `Run failed: ${w}`, run_id: null, outside: false, cost_usd: 0 });
    await log(p.id, names[task.agent_id] ?? task.agent_id, "agent", `Run failed: ${w} Back to To do.`);
    return { failed: true, outcome: w };
  }
}


// ---- Chain tasks, drafts and "On:" (slice 3)

/** The business's saved chains (on or off), for Add task's list and Start's check. */
export async function savedChains(): Promise<{ key: string; name: string; on: boolean }[]> {
  const flow = await loadFlow(await loadCrew()).catch(() => null);
  return (flow?.flow.chains ?? []).map((c) => ({ key: c.key, name: c.name, on: c.on }));
}

/**
 * A chain a task started has ended (core/chain.ts, core/chain-ok.ts): only that chain run moves the task, once (guarded by
 * its chain_id and Doing). Finished: to Check with the last step's summary as data; anything else: back to To do, failed.
 * The cost of every run in that chain run is added to the project, then a check-in is queued as for any task.
 */
export async function endChainTask(p: { taskId: string; chainId: string; chain: string; runId: string | null; ok: boolean; why: string }): Promise<void> {
  const { data: t } = await db().from("project_tasks").select(T_COLS).eq("id", p.taskId).maybeSingle();
  const task = t ? asT(t as Record<string, unknown>) : null;
  if (!task || task.state !== "doing" || task.chain_id !== p.chainId) return;
  const { data: runs } = await db().from("agent_runs").select("id, summary, error, cost_usd, started_at").eq("chain_id", p.chainId).order("started_at", { ascending: false }).limit(50);
  const list = (runs ?? []) as { id: string; summary: string | null; error: string | null; cost_usd: unknown }[];
  const cost = Math.round(list.reduce((s, r) => s + num(r.cost_usd), 0) * 10000) / 10000;
  const last = list.find((r) => r.id === p.runId) ?? list[0];
  const lastWords = last ? String(last.summary ?? last.error ?? "").slice(0, 1200) || null : null;
  const result = chainResult({ chain: p.chain, ok: p.ok, steps: list.length, last: lastWords, why: p.ok ? null : p.why });
  await endRow(task, p.ok, { result, run_id: last?.id ?? null, outside: true, cost_usd: cost });
  await addSpend(task.project_id, cost, p.ok ? "ok" : "failed");
  await log(task.project_id, "OPERATOR", "code", p.ok ? `The ${p.chain} chain finished “${task.title}”. Moved to Check.` : `The ${p.chain} chain didn’t finish “${task.title}”: ${p.why.slice(0, 200)} Back to To do.`, { run_id: last?.id ?? null, cost_usd: cost });
  if (p.ok) await queueCheckin(task.project_id, "check", env.dashboardUrl || "").catch((e) => console.error("[projects] check-in", e instanceof Error ? e.message : e));
}

/** The waiting project draft, or null (none, too old, or the policies row isn't readable). */
export async function loadDraft(): Promise<ProjectDraft | null> {
  const { data, error } = await db().from("policies").select("value_json").eq("key", PROJECT_DRAFT_KEY).maybeSingle();
  if (error || !data) return null;
  return readProjectDraft((data as { value_json?: unknown }).value_json, Date.now());
}
/** Keeps a checked draft (draftOf), replacing any older one. It starts nothing. */
export async function saveDraft(d: ProjectDraft): Promise<void> {
  const { error } = await db().from("policies").upsert({ key: PROJECT_DRAFT_KEY, value_json: d, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}
export async function discardDraft(): Promise<void> {
  const { error } = await db().from("policies").delete().eq("key", PROJECT_DRAFT_KEY);
  if (error) console.error("[projects] discard draft", error.message);
}

/** "On: <project>" for each agent (core/project-rules.ts onProjects), from the active projects and their tasks. {} before the migration. */
export async function agentsOnProjects(): Promise<Record<string, { id: string; title: string }>> {
  const [p, t] = await Promise.all([
    db().from("projects").select("id, title, state, owner_agent, created_at").eq("state", "active").limit(PROJECT_CAPS.active),
    db().from("project_tasks").select("project_id, agent_id, state").eq("state", "doing").limit(200),
  ]);
  if (p.error || t.error) return {};
  return onProjects((p.data ?? []) as { id: string; title: string; state: string; owner_agent: string; created_at: string }[], (t.data ?? []) as { project_id: string; agent_id: string; state: string }[]);
}

// ---- Modes and Reopen (slice 2)

/** The owner's mode switch. Go needs real runs on (checked here) and a confirm (on the button). Logged. */
export async function setMode(projectId: string, to: Mode, from: Mode, by: string): Promise<{ ok: boolean; text: string }> {
  const { data, error } = await db().from("projects").update({ mode: to, updated_at: new Date().toISOString() }).eq("id", projectId).eq("mode", from).in("state", ["active", "paused"]).select("id");
  if (error) return { ok: false, text: missing(error.message) };
  if (!data?.length) return { ok: false, text: "The project has moved on since." };
  // a plan waiting at Ask me has no one to tap it at Watch, and starts nothing on its own at Go
  if (to === "watch") await db().from("project_checkins").update({ state: "skipped", decided_at: new Date().toISOString(), decided_by: by.slice(0, 200) }).eq("project_id", projectId).eq("state", "waiting");
  await log(projectId, person(by), "owner", `Switched the project from ${MODE_WORDS[from]} to ${MODE_WORDS[to]}.`);
  return { ok: true, text: to === "watch" ? "Watch: you start each task." : to === "ask" ? "Ask me: the owner agent proposes, you tap Go." : "Go: the owner agent starts tasks inside the budget." };
}

/** Reopen on a task the owner agent checked (Go): back to Check, for a person to look at. */
export async function reopenTask(taskId: string, by: string): Promise<{ ok: boolean; text: string }> {
  const { data, error } = await db().from("project_tasks").update({ state: "check", done_at: null, checked_by: null }).eq("id", taskId).eq("state", "done").like("checked_by", `${AGENT_CHECK}%`).select("project_id, title");
  if (error) return { ok: false, text: missing(error.message) };
  const row = data?.[0] as { project_id: string; title: string } | undefined;
  if (!row) return { ok: false, text: "Only a task the owner agent checked can be reopened." };
  await log(row.project_id, person(by), "owner", `Reopened “${row.title}”. Back in Check.`);
  await touch(row.project_id);
  return { ok: true, text: "Reopened. It waits in Check." };
}

// ---- The owner agent's check-in (slice 2)

export interface CheckinRow {
  id: string; project_id: string; reason: CheckinReason; day: string; state: string; run_id: string | null; tasks: PlannedTask[]; dropped: { title: string; why: string }[];
  note: string | null; cap_usd: number; cost_usd: number; decided_by: string | null; created_at: string; ended_at: string | null; decided_at: string | null;
}
const C_COLS = "id, project_id, reason, day, state, run_id, tasks, dropped, note, cap_usd, cost_usd, decided_by, created_at, ended_at, decided_at";
const asC = (r: Record<string, unknown>) => ({ ...r, tasks: Array.isArray(r.tasks) ? r.tasks : [], dropped: Array.isArray(r.dropped) ? r.dropped : [], cap_usd: num(r.cap_usd), cost_usd: num(r.cost_usd) }) as CheckinRow;

/** Plans waiting for Go, newest first, for the Inbox and the project pages. Empty before the migration. */
export async function waitingPlans(projectId?: string): Promise<CheckinRow[]> {
  // an opening plan is New project's draft, not a card: it waits on Start project, not on Go
  let q = db().from("project_checkins").select(C_COLS).eq("state", "waiting").neq("reason", "opening");
  if (projectId) q = q.eq("project_id", projectId);
  const { data, error } = await q.order("created_at", { ascending: false }).limit(50);
  return error ? [] : (data ?? []).map((r) => asC(r as Record<string, unknown>));
}

/** The last check-in of a project, for the strip under its header. */
export async function lastCheckin(projectId: string): Promise<CheckinRow | null> {
  const { data, error } = await db().from("project_checkins").select(C_COLS).eq("project_id", projectId).order("created_at", { ascending: false }).limit(1);
  return error || !data?.length ? null : asC(data[0] as Record<string, unknown>);
}

/**
 * Queues the owner agent's check-in when the caps allow it: the project active at Ask me or Go, the business and real
 * runs on, fewer than 6 today, none queued or running and no plan waiting. Returns why not, or null when it was queued.
 */
export async function queueCheckin(projectId: string, reason: CheckinReason, origin: string, now = Date.now()): Promise<string | null> {
  if (!controlsOn()) return "Real runs are off.";
  if (!(await orgOn().catch(() => false))) return "The business is off.";
  const got = await getProject(projectId, false);
  if (!got) return "That project isn’t there.";
  const tz = await orgTz();
  const day = localDate(tz, 0, new Date(now));
  const { data: rows, error } = await db().from("project_checkins").select("id, state, day").eq("project_id", projectId).or(`day.eq.${day},state.in.(queued,running,waiting)`);
  if (error) return missing(error.message);
  const list = (rows ?? []) as { id: string; state: string; day: string }[];
  const why = checkinRefusal({
    project: got.project, today: list.filter((r) => r.day === day).length,
    waiting: list.some((r) => r.state === "waiting"), busy: list.some((r) => r.state === "queued" || r.state === "running"),
  });
  if (why) return why;
  const { data: made, error: e2 } = await db().from("project_checkins").insert({ project_id: projectId, reason, day }).select("id").single();
  if (e2 || !made) return missing(e2?.message ?? "The check-in wasn’t saved.");
  const job = await enqueue(CHECKIN_JOB, { checkinId: made.id }, `project-checkin:${made.id}`).catch(() => null);
  if (!job) { await db().from("project_checkins").update({ state: "failed", ended_at: new Date().toISOString() }).eq("id", made.id); return PROJECTS_MISSING; }
  const where = origin || env.dashboardUrl || "";
  if (where) await kick(where, job);
  return null;
}

/** The scheduler's morning round: one check-in per active project at Ask me or Go, from 8 AM. Returns how many it queued. */
export async function queueMorningCheckins(now: number, origin: string): Promise<number> {
  if (!controlsOn() || !(await orgOn().catch(() => false))) return 0;
  const { data, error } = await db().from("projects").select("id").eq("state", "active").in("mode", ["ask", "go"]).limit(PROJECT_CAPS.active);
  if (error || !data?.length) return 0;
  const tz = await orgTz();
  const day = localDate(tz, 0, new Date(now));
  const { data: had } = await db().from("project_checkins").select("project_id").eq("day", day).eq("reason", "morning");
  const done = new Set(((had ?? []) as { project_id: string }[]).map((r) => r.project_id));
  let n = 0;
  for (const p of data as { id: string }[]) {
    if (!morningDue(now, tz, day, done.has(p.id))) continue;
    if ((await queueCheckin(p.id, "morning", origin, now)) == null) n++;
  }
  return n;
}

/** Ask me plans nobody answered in a day close. Returns how many. */
export async function expirePlans(now: number): Promise<number> {
  const plans = await waitingPlans();
  let n = 0;
  for (const c of plans.filter((x) => planExpired(x.created_at, now))) {
    const { data } = await db().from("project_checkins").update({ state: "expired", decided_at: new Date(now).toISOString() }).eq("id", c.id).eq("state", "waiting").select("id");
    if (data?.length) { n++; await log(c.project_id, "OPERATOR", "code", "The plan waited a day with no answer, so it closed. The owner agent checks in again tomorrow morning."); }
  }
  return n;
}

/** A `project_checkin` job's payload. */
export const readCheckinPayload = (p: unknown): { checkinId: string } | null => {
  const o = p && typeof p === "object" ? (p as Record<string, unknown>) : null;
  return o && typeof o.checkinId === "string" && UUID.test(o.checkinId) ? { checkinId: o.checkinId } : null;
};

/** The `project_checkin` job: one run of the owner agent through withRun, its three tools only, then the plan checked in code. */
export async function runProjectCheckin(checkinId: string, origin = ""): Promise<{ failed?: boolean; outcome: string; runId?: string }> {
  const { data: c0, error } = await db().from("project_checkins").select(C_COLS).eq("id", checkinId).maybeSingle();
  if (error) throw new Error(missing(error.message));
  const c = c0 ? asC(c0 as Record<string, unknown>) : null;
  if (!c || c.state !== "queued") return { outcome: "That check-in isn’t waiting to run any more." };
  const end = async (state: string, patch: Record<string, unknown> = {}) => { await db().from("project_checkins").update({ state, ended_at: new Date().toISOString(), ...patch }).eq("id", c.id); };
  const got = await getProject(c.project_id, false);
  if (!got) { await end("failed"); return { failed: true, outcome: "The project isn’t there." }; }
  const p = got.project;
  const opening = c.reason === "opening";
  // read again at the run: the mode, the state and the budget may have changed since it was queued. An opening plan is
  // drafted only while the project is Planning (decided 2026-12-11); every other check-in only while it is active.
  if (opening ? p.state !== "planning" : p.state !== "active" || p.mode === "watch") { await end("skipped"); return { outcome: opening ? "The project isn’t being planned any more." : "The project isn’t at Ask me or Go." }; }
  if (budgetLeft(p) < PROJECT_CAPS.minLeftUsd) { await end("skipped"); return { outcome: "The project’s budget is spent." }; }
  const [org, agent, loaded] = await Promise.all([loadOrg(), agentFacts(p.owner_agent), loadSpec(p.owner_agent).catch(() => null)]);
  const owner = p.owner_agent;
  if (!agent || agent.retired || !agent.onDuty || agent.claude || !loaded || !ownerSeats(org).some((o) => o.agentId === owner)) {
    await end("failed");
    await log(p.id, "OPERATOR", "code", "The owner agent couldn’t check in: it is off duty, retired, runs in Claude, has no saved version, or no longer sits in an owner’s seat.");
    return { failed: true, outcome: "The owner agent can’t check in." };
  }
  await db().from("project_checkins").update({ state: "running" }).eq("id", c.id);
  const reach = taskReach(org, owner);
  const names = await agentNames(reach);
  const team = reach.map((id) => ({ id, name: names[id] ?? id, isOwner: id === owner }));
  const waiting = got.tasks.filter((t) => t.state === "check");
  const held = heldCheckin();
  // an opening check-in holds only Plan a task and Note: there is nothing to check yet, and nothing starts from it
  // slice 3: an opening plan by a head may suggest one hire from the menu code builds; the chief of staff's may not, since a
  // hire lands under a head's seat and would be out of its reach
  const menu = opening && ownerSeats(org).some((o) => o.agentId === owner && o.deptId) ? await hireMenuNow(org).catch(() => []) : [];
  const tools = [planTaskTool(held, team), ...(menu.length ? [suggestHireTool(held, menu, team)] : []), ...(p.mode === "go" && !opening ? [checkTaskTool(held, waiting)] : []), noteTool(held)];
  const base = loaded.spec;
  // the check-in lends nothing and reads nothing: only its three tools, inside the check-in cap and what is left of the budget
  const spec: AgentSpec = { ...base, tools: tools.map((t) => t.id), limits: { maxSteps: Math.min(base.limits.maxSteps, 12), maxCostUsd: checkinCap(p, base.limits.maxCostUsd) }, outputName: "project check-in" };
  const tz = await orgTz();
  const todayDay = localDate(tz, 0);
  const blocked = await blockedTasks(p, got.tasks, { org });
  const board = got.tasks.filter((t) => t.state !== "dropped").map((t) => ({ id: t.id, title: t.title, who: names[t.agent_id] ?? t.agent_id, state: t.state, result: t.result, doneWhen: t.done_when, blocked: blocked.get(t.id)?.why ?? null }));
  const [block, when, readings, facts] = await Promise.all([
    loadMemory(owner).then((m) => m.block, () => ""), today(),
    p.metric ? projectReadings(p.id, "2000-01-01") : Promise.resolve([]),
    opening ? teamFacts(team) : Promise.resolve([]),
  ]);
  // the number, worked out in code from its readings: data for the head, which never writes it
  const nb = p.metric ? numberBlock(p.metric, readings, todayDay, p.due_on) : null;
  const prompt = opening
    ? openingPrompt({ project: p.title, doneWhen: p.done_when, today: when, dueWords: dueWords(p.due_on, todayDay), left: budgetLeft(p), team: facts, number: nb, hire: menu.length ? { ask: hireAsk(), menu: menuSection(menu) } : null })
    : checkinPrompt({ project: p.title, doneWhen: p.done_when, today: when, mode: p.mode, reason: c.reason, dueWords: dueWords(p.due_on, todayDay), left: budgetLeft(p), team, board, number: nb ? numberSection(nb) : null });
  let finished = false;
  try {
    const res = await withRun(owner, PROJECT_TRIGGER, async (runId) => {
      await db().from("project_checkins").update({ run_id: runId }).eq("id", c.id);
      const r = await runExplore(spec, {
        agentId: owner, runId, memoryBlock: block, deliver: true, chat: true,
        prompt,
        tools: { ...TOOLS, ...Object.fromEntries(tools.map((t) => [t.id, t])) },
        halt: async () => { const { data } = await db().from("projects").select("state, mode").eq("id", p.id).maybeSingle(); return opening ? data?.state !== "planning" : data?.state !== "active" || data?.mode === "watch"; },
      });
      finished = r.finished;
      return { status: r.status, summary: r.summary, tokensIn: r.tokensIn, tokensOut: r.tokensOut, costUsd: r.costUsd, metrics: r.metrics };
    });
    const cost = res.costUsd ?? 0;
    await addSpend(p.id, cost, "checkin");
    const ownerName = names[owner] ?? owner;
    if (res.status !== "ok" || !finished) {
      await end("failed", { cost_usd: cost });
      await log(p.id, ownerName, "agent", `Check-in didn’t finish: ${res.summary.slice(0, 200)}`, { run_id: res.runId, cost_usd: cost });
      return { failed: true, outcome: res.summary.slice(0, 900), runId: res.runId };
    }
    // the note: one line, the agent's words
    if (held.note) await log(p.id, ownerName, "agent", `“${held.note.slice(0, PROJECT_CAPS.noteChars)}” (${ownerName}’s words)`);
    if (opening) {
      // the opening plan is checked like any plan and kept for New project's Plan step; it starts nothing and is no card
      const checked = checkPlan({ lines: held.plan, reach: team, open: [] });
      // a suggested hire is kept with the plan, as data; it hires no one (the owner's Add to plan files the hire card)
      const hire = held.hire ? { ...held.hire, proposalId: null } : null;
      await end(checked.tasks.length || hire ? "waiting" : "empty", { cost_usd: cost, tasks: checked.tasks, dropped: checked.dropped, note: held.note, ...(hire ? { hire } : {}) });
      await log(p.id, ownerName, "agent", `${checked.tasks.length ? `Drafted the opening plan: ${checked.tasks.length} step${checked.tasks.length === 1 ? "" : "s"}.` : "Drafted no steps."}${hire ? ` Suggests hiring ${hire.name}.` : ""}`, { run_id: res.runId, cost_usd: cost });
      return { outcome: `Drafted ${checked.tasks.length} steps.`, runId: res.runId };
    }
    // checks (Go only): a task still in Check, read again now
    const now0 = await getProject(p.id, false);
    if (now0?.project.mode === "go") {
      for (const k of held.checks) {
        const t = now0.tasks.find((x) => x.state === "check" && x.id.slice(0, 8) === k.task);
        if (!t) continue;
        const { data } = await db().from("project_tasks").update({ state: "done", done_at: new Date().toISOString(), checked_by: `${AGENT_CHECK}${owner}` }).eq("id", t.id).eq("state", "check").select("id");
        if (data?.length) await log(p.id, ownerName, "agent", `Checked “${t.title}” against its Done when. Done. You can reopen it.${k.why ? ` (“${k.why.slice(0, 160)}”, ${ownerName}’s words)` : ""}`);
      }
    }
    // the plan, checked in code against the chart now, the caps and the board
    const fresh = now0 ?? got;
    const checked = checkPlan({ lines: held.plan, reach: team, open: fresh.tasks.filter((t) => isOpenTask(t.state)).map((t) => t.title) });
    const capsOf = await Promise.all(checked.tasks.map((t) => loadSpec(t.agentId).then((s) => s?.spec.limits.maxCostUsd ?? 0, () => 0)));
    const cap = planCap(capsOf, budgetLeft(fresh.project));
    const droppedWords = checked.dropped.length ? ` Dropped ${checked.dropped.length}: ${checked.dropped.map((d) => `“${d.title}” (${d.why})`).join(", ")}` : "";
    if (!checked.tasks.length) {
      await end("empty", { cost_usd: cost, dropped: checked.dropped, note: held.note });
      await log(p.id, ownerName, "agent", `Check-in: no new tasks.${droppedWords}`, { run_id: res.runId, cost_usd: cost });
      return { outcome: "No new tasks.", runId: res.runId };
    }
    const whoWords = [...new Set(checked.tasks.map((t) => names[t.agentId] ?? t.agentId))].join(", ");
    if (fresh.project.mode === "go" && controlsOn()) {
      await end("started", { cost_usd: cost, tasks: checked.tasks, dropped: checked.dropped, note: held.note, cap_usd: cap, decided_by: `${AGENT_CHECK}${owner}`, decided_at: new Date().toISOString() });
      await log(p.id, ownerName, "agent", `Check-in: planned ${checked.tasks.length} (${whoWords}). Go: starting them.${droppedWords}`, { run_id: res.runId, cost_usd: cost });
      await applyPlan(fresh.project, checked.tasks, `${AGENT_CHECK}${owner}`, origin, { name: ownerName });
      return { outcome: `Planned and started ${checked.tasks.length}.`, runId: res.runId };
    }
    await end("waiting", { cost_usd: cost, tasks: checked.tasks, dropped: checked.dropped, note: held.note, cap_usd: cap });
    await log(p.id, ownerName, "agent", `Check-in: proposed ${checked.tasks.length} (${whoWords}). Waits on your Go.${droppedWords}`, { run_id: res.runId, cost_usd: cost });
    return { outcome: `Proposed ${checked.tasks.length}; waits for Go.`, runId: res.runId };
  } catch (e) {
    const w = (e instanceof Error ? e.message : String(e)).slice(0, 300);
    await end("failed");
    await log(p.id, names[owner] ?? owner, "agent", `Check-in failed: ${w}`);
    return { failed: true, outcome: w };
  }
}

/**
 * Adds a plan's tasks to To do (labelled as the owner agent's) and starts as many as the caps allow now; each start is
 * checked again in code (startTask). The rest wait in To do for the next start.
 */
async function applyPlan(p: ProjectRow, tasks: readonly PlannedTask[], by: string, origin: string, who?: { name: string }): Promise<{ added: number; started: number; notes: string[] }> {
  const got = await getProject(p.id, false);
  if (!got || got.project.state !== "active") return { added: 0, started: 0, notes: ["The project isn’t active."] };
  const names = await agentNames([p.owner_agent]);
  const ownerName = names[p.owner_agent] ?? p.owner_agent;
  // the chart and the open-task cap are read again now: the plan was checked when it was made, maybe a day ago
  const reach = taskReach(await loadOrg(), p.owner_agent);
  let open = got.tasks.filter((t) => isOpenTask(t.state)).length;
  let position = got.tasks.reduce((m, t) => Math.max(m, t.position), 0);
  const ids: string[] = [], notes: string[] = [];
  for (const t of tasks) {
    const c = checkTask({ title: t.title, doneWhen: t.doneWhen, agent: t.agentId, due: "" }, reach, open);
    if ("refuse" in c) { notes.push(`“${t.title}”: ${c.refuse}`); continue; }
    const { data, error } = await db().from("project_tasks").insert({ project_id: p.id, title: c.ok.title, done_when: c.ok.doneWhen, agent_id: c.ok.agentId, added_by: ownerName.slice(0, 200), by_agent: true, position: ++position }).select("id").single();
    if (error || !data) { notes.push(`“${t.title}” wasn’t saved.`); continue; }
    ids.push(data.id as string); open++;
  }
  let started = 0;
  for (const id of ids) {
    const r = await startTask(id, by, origin, who);
    if (r.ok) started++; else notes.push(r.text);
  }
  await touch(p.id);
  return { added: ids.length, started, notes };
}

/** Go or Not now on an Ask me plan: an approver's tap. Go adds the tasks and starts what the caps allow. */
export async function decidePlan(checkinId: string, go: boolean, by: string, origin: string): Promise<{ ok: boolean; text: string; projectId?: string }> {
  const at = new Date().toISOString();
  const { data, error } = await db().from("project_checkins").update({ state: go ? "started" : "skipped", decided_by: by.slice(0, 200), decided_at: at }).eq("id", checkinId).eq("state", "waiting").select(C_COLS);
  if (error) return { ok: false, text: missing(error.message) };
  const c = data?.[0] ? asC(data[0] as Record<string, unknown>) : null;
  if (!c) return { ok: false, text: "That plan isn’t waiting any more." };
  if (!go) {
    await log(c.project_id, person(by), "owner", "Not now on the plan: it closed. The owner agent checks in again tomorrow morning.");
    return { ok: true, text: "Plan closed. Nothing started.", projectId: c.project_id };
  }
  const got = await getProject(c.project_id, false);
  if (!got || got.project.state !== "active") {
    await db().from("project_checkins").update({ state: "skipped" }).eq("id", c.id);
    return { ok: false, text: "The project isn’t active, so nothing started." };
  }
  await log(c.project_id, person(by), "owner", `Go on the plan (${c.tasks.length} task${c.tasks.length === 1 ? "" : "s"}).`);
  const r = await applyPlan(got.project, c.tasks, by, origin);
  const names = await agentNames(c.tasks.map((t) => t.agentId));
  const who = [...new Set(c.tasks.map((t) => names[t.agentId] ?? t.agentId))].join(" and ");
  const text = r.started ? `Started ${r.started} of ${c.tasks.length}${who ? ` (${who})` : ""}.${r.added > r.started ? " The rest wait in To do." : ""}` : r.added ? "Added to To do. None could start yet." : "Nothing could be added.";
  return { ok: r.added > 0, text: r.notes.length && !r.started ? `${text} ${r.notes[0]}` : text, projectId: c.project_id };
}

// ---- The Inbox (slice 2): plan cards and Check cards

export interface ProjectInboxItem {
  kind: "plan" | "check"; id: string; projectId: string; project: string; ownerAgent: string; deptId: string | null; mode: Mode; createdAt: string;
  plan?: CheckinRow; task?: TaskRow;
}

/** Plans waiting for Go and tasks waiting in Check, across active projects, for the Inbox. Empty before the migrations. */
export async function projectInbox(): Promise<ProjectInboxItem[]> {
  const [p, t, plans] = await Promise.all([
    db().from("projects").select("id, title, owner_agent, department_id, mode, state").in("state", ["active", "paused"]).limit(100),
    db().from("project_tasks").select(T_COLS).eq("state", "check").order("ended_at").limit(100),
    waitingPlans(),
  ]);
  if (p.error) return [];
  const by = new Map(((p.data ?? []) as { id: string; title: string; owner_agent: string; department_id: string | null; mode: Mode; state: string }[]).map((x) => [x.id, x]));
  const out: ProjectInboxItem[] = [];
  for (const c of plans) {
    const x = by.get(c.project_id);
    if (x) out.push({ kind: "plan", id: c.id, projectId: x.id, project: x.title, ownerAgent: x.owner_agent, deptId: x.department_id, mode: x.mode, createdAt: c.created_at, plan: c });
  }
  for (const r of t.error ? [] : t.data ?? []) {
    const task = asT(r as Record<string, unknown>);
    const x = by.get(task.project_id);
    if (x) out.push({ kind: "check", id: task.id, projectId: x.id, project: x.title, ownerAgent: x.owner_agent, deptId: x.department_id, mode: x.mode, createdAt: task.ended_at ?? task.created_at, task });
  }
  return out;
}

// ---- Planning (projects from a number, slice 2, decided 2026-12-11)

/** "Shopify and Klaviyo": the services an agent's tools read, from their needs, in words. */
export function readsWords(tools: readonly string[]): string {
  const ids = [...new Set(tools.flatMap((t) => ((TOOLS[t]?.needs ?? []) as readonly string[]).map((n) => NEED_SERVER[n] as string | undefined).filter((x): x is string => !!x)))];
  const names = ids.map((id) => (isMcpId(id) ? MCP_SERVERS[id].name : id)).slice(0, 4);
  return names.length ? (names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`) : "no connected tools yet";
}

/** What an opening plan's head is told about each team member, read from their live versions in code. */
async function teamFacts(team: readonly { id: string; name: string; isOwner: boolean }[]): Promise<TeamFact[]> {
  const specs = await Promise.all(team.map((t) => loadSpec(t.id).then((x) => x?.spec ?? null, () => null)));
  return team.map((t, i) => {
    const sp = specs[i];
    const acts = (sp?.tools ?? []).filter((id) => TOOLS[id]?.kind === "action").map((id) => TOOLS[id]?.label ?? id).slice(0, 4);
    return { name: t.name, isOwner: t.isOwner, reads: readsWords(sp?.tools ?? []), can: acts.length ? `proposes ${acts.join(", ")} (each an approval card)` : "reads and reports only", cost: `at most ${perRunWords(sp?.limits.maxCostUsd ?? null)}` };
  });
}

export interface PlanningInput { id?: string | null; title: string; doneWhen: string; owner: string; due: string; budget: string; metric: ProjectMetric | null }

/**
 * Saves New project's Number step as a project in Planning (decided 2026-12-11): new, or the same one again when the owner
 * comes back to it. Owner only. It counts toward the open-project cap and starts nothing. `missing` when the migration
 * isn't applied: the page then plans by hand and Start project makes the project as in slice 1.
 */
export async function savePlanning(input: PlanningInput, by: string): Promise<{ ok: true; id: string; ownerChanged: boolean } | { ok: false; text: string; missing?: boolean }> {
  const org = await loadOrg();
  const owners = ownerSeats(org);
  const tz = await orgTz();
  const id = input.id && UUID.test(input.id) ? input.id : null;
  let q = db().from("projects").select("id", { count: "exact", head: true }).in("state", OPEN_STATES);
  if (id) q = q.neq("id", id);
  const { count, error: ce } = await q;
  if (ce) return { ok: false, text: missing(ce.message) };
  const checked = checkProject({ title: input.title, doneWhen: input.doneWhen, owner: input.owner, due: input.due, budget: input.budget }, owners.map((o) => o.agentId), localDate(tz, 0), count ?? 0);
  if ("refuse" in checked) return { ok: false, text: checked.refuse };
  const c = checked.ok;
  const seat = owners.find((o) => o.agentId === c.owner)!;
  const row = { title: c.title, done_when: c.doneWhen, owner_agent: c.owner, department_id: seat.deptId, due_on: c.dueOn, budget_usd: c.budgetUsd, metric: input.metric, updated_at: new Date().toISOString() };
  if (id) {
    const { data: was } = await db().from("projects").select("owner_agent, state").eq("id", id).maybeSingle();
    if (!was || was.state !== "planning") return { ok: false, text: "That project isn’t being planned any more." };
    const { error } = await db().from("projects").update(row).eq("id", id).eq("state", "planning");
    if (error) return { ok: false, text: missing(error.message) };
    if (input.metric) await saveReading(id, input.metric.startDay, input.metric.start);
    return { ok: true, id, ownerChanged: was.owner_agent !== c.owner };
  }
  const { data, error } = await db().from("projects").insert({ ...row, mode: MODE_START, state: "planning", created_by: by.slice(0, 200) }).select("id").single();
  if (error || !data) {
    const m = error?.message ?? "";
    return /projects_state_check|check constraint/.test(m) ? { ok: false, text: PLANNING_MISSING, missing: true } : { ok: false, text: missing(m || "The project wasn’t saved.") };
  }
  if (input.metric) await saveReading(data.id as string, input.metric.startDay, input.metric.start);
  const names = await agentNames([c.owner]);
  await log(data.id as string, person(by), "owner", `Started setting up the project; ${names[c.owner] ?? c.owner} plans it.`);
  return { ok: true, id: data.id as string, ownerChanged: false };
}

/** Queues the head's opening plan for a project in Planning, when it may draft one (openingRefusal). Null when queued. */
export async function queueOpening(projectId: string, origin: string): Promise<string | null> {
  const got = await getProject(projectId, false);
  if (!got) return "That project isn’t there.";
  const p = got.project;
  const [rows, on, agent, names] = await Promise.all([
    db().from("project_checkins").select("id, state").eq("project_id", projectId).eq("reason", "opening"),
    orgOn().catch(() => false), agentFacts(p.owner_agent).catch(() => null), agentNames([p.owner_agent]),
  ]);
  if (rows.error) return /reason/.test(rows.error.message) ? PLANNING_MISSING : missing(rows.error.message);
  const list = (rows.data ?? []) as { id: string; state: string }[];
  const why = openingRefusal({ state: p.state, made: list.length, busy: list.some((r) => r.state === "queued" || r.state === "running"), controls: controlsOn(), orgOn: on, agent, name: names[p.owner_agent] ?? p.owner_agent });
  if (why) return why;
  if (budgetLeft(p) < PROJECT_CAPS.minLeftUsd) return "The project’s budget is spent.";
  // an earlier draft that waits is closed: the new head's plan takes its place
  await db().from("project_checkins").update({ state: "skipped", ended_at: new Date().toISOString() }).eq("project_id", projectId).eq("reason", "opening").eq("state", "waiting");
  const day = localDate(await orgTz(), 0);
  const { data: made, error } = await db().from("project_checkins").insert({ project_id: projectId, reason: "opening", day }).select("id").single();
  if (error || !made) return /reason/.test(error?.message ?? "") ? PLANNING_MISSING : missing(error?.message ?? "The plan wasn’t queued.");
  const job = await enqueue(CHECKIN_JOB, { checkinId: made.id }, `project-checkin:${made.id}`).catch(() => null);
  if (!job) { await db().from("project_checkins").update({ state: "failed", ended_at: new Date().toISOString() }).eq("id", made.id); return PROJECTS_MISSING; }
  const where = origin || env.dashboardUrl || "";
  if (where) await kick(where, job);
  return null;
}

/** The head's suggested hire as New project shows it (slice 3): the menu line, and the hire card once added. */
export interface HireView extends KeptHire { title: string; packName: string; about: string; reads: string[] }

export interface OpeningStatus {
  state: "none" | "queued" | "running" | "ready" | "empty" | "failed";
  tasks: PlannedTask[]; dropped: { title: string; why: string }[]; note: string | null; cost: number; owner: string; made: number;
  hire: HireView | null;
}

/** Where the head's opening plan stands, for New project's Plan step (polled while it drafts). */
export async function openingOf(projectId: string): Promise<OpeningStatus | null> {
  const got = await getProject(projectId, false);
  if (!got) return null;
  const { data, error } = await db().from("project_checkins").select(C_COLS).eq("project_id", projectId).eq("reason", "opening").order("created_at", { ascending: false }).limit(PLANNING.openings + 2);
  const list = error ? [] : (data ?? []).map((r) => asC(r as Record<string, unknown>));
  const c = list[0] ?? null;
  const state: OpeningStatus["state"] = !c ? "none" : c.state === "queued" ? "queued" : c.state === "running" ? "running" : c.state === "waiting" || c.state === "started" ? "ready" : c.state === "empty" ? "empty" : c.state === "skipped" ? "none" : "failed";
  const hire = c && state === "ready" ? await hireViewOf(c.id) : null;
  return { state, tasks: c?.tasks ?? [], dropped: c?.dropped ?? [], note: c?.note ?? null, cost: c?.cost_usd ?? 0, owner: got.project.owner_agent, made: list.length, hire };
}

// ---- A suggested hire (projects from a number slice 3, decided 2026-12-11)

/** An opening plan's kept hire, read on its own so a business without the slice 3 migration still plans. */
async function keptHire(checkinId: string): Promise<KeptHire | null> {
  const { data, error } = await db().from("project_checkins").select("hire").eq("id", checkinId).maybeSingle();
  return error || !data ? null : readHire((data as { hire: unknown }).hire);
}

async function hireViewOf(checkinId: string): Promise<HireView | null> {
  const h = await keptHire(checkinId);
  if (!h) return null;
  const pack = AGENT_PACKS.find((x) => x.id === h.pack);
  const line = h.proposalId ? null : (await hireMenuNow(await loadOrg()).catch(() => [])).find((m) => m.pack === h.pack) ?? null;
  // a suggestion whose pack no longer fits (a tool disconnected, the seat filled since) is left out until it is added
  if (!pack || (!h.proposalId && !line)) return null;
  return { ...h, title: pack.seat.title, packName: pack.name, about: line?.about ?? pack.about.slice(0, 160), reads: line?.reads ?? [] };
}

/**
 * Add to plan on a suggested hire: files the normal hire card from the head (built in code from the pack), once, and keeps
 * its id on the opening plan. Owner only (the caller checks). It hires no one: an approver's tap on that card does.
 */
export async function addPlanHire(projectId: string, by: string): Promise<{ ok: true; text: string; proposalId: string } | { ok: false; text: string }> {
  const got = await getProject(projectId, false);
  if (!got || got.project.state !== "planning") return { ok: false, text: "That project isn’t being planned any more." };
  const { data } = await db().from("project_checkins").select("id, run_id, state").eq("project_id", projectId).eq("reason", "opening").eq("state", "waiting").order("created_at", { ascending: false }).limit(1);
  const c = (data ?? [])[0] as { id: string; run_id: string | null } | undefined;
  const h = c ? await keptHire(c.id) : null;
  if (!c || !h) return { ok: false, text: "There is no suggested hire on this plan." };
  if (h.proposalId) return { ok: true, text: `${h.name}’s hire card is already waiting.`, proposalId: h.proposalId };
  const org = await loadOrg();
  const line = (await hireMenuNow(org)).find((m) => m.pack === h.pack);
  if (!line) return { ok: false, text: `${h.name} no longer fits: its tools aren’t connected, or that seat is filled. Give its steps to someone on the team.` };
  const owner = got.project.owner_agent;
  let proposalId: string;
  try {
    proposalId = await fileProposal(hireInput(line, h), { agentId: owner, runId: c.run_id, source: "agent", deptId: got.project.department_id ?? null });
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : "The hire card wasn’t filed." };
  }
  await db().from("project_checkins").update({ hire: { ...h, proposalId } }).eq("id", c.id);
  await log(projectId, person(by), "owner", `Added ${h.name} (${line.title}) to the plan. Its hire card waits for an approver; its steps wait until ${h.name} is on duty.`);
  return { ok: true, text: `${h.name}’s hire card is in your Inbox.`, proposalId };
}

/**
 * Steps waiting on a hire card, read again now: once an approver hired the agent, each moves to it and stops waiting
 * (logged once). Returns why each step that still waits can't start, and the hire's name for its card.
 */
export async function settleHires(tasks: readonly TaskRow[]): Promise<Map<string, { name: string; why: string | null }>> {
  const ids = [...new Set(tasks.filter((t) => t.hire_id && isOpenTask(t.state)).map((t) => t.hire_id as string))];
  const out = new Map<string, { name: string; why: string | null }>();
  if (!ids.length) return out;
  const { data } = await db().from("proposals").select("id, state, payload, result_ref").in("id", ids);
  const cards = new Map(((data ?? []) as { id: string; state: string; payload: { name?: string } | null; result_ref: string | null }[]).map((r) => [r.id, r]));
  for (const t of tasks.filter((x) => x.hire_id && isOpenTask(x.state))) {
    const r = cards.get(t.hire_id as string) ?? null;
    const name = String(r?.payload?.name ?? "The new agent");
    const why = hireWait(r ? { state: r.state, name } : null);
    if (!why && r?.result_ref) {
      const { data: moved } = await db().from("project_tasks").update({ agent_id: r.result_ref, hire_id: null }).eq("id", t.id).eq("hire_id", r.id).select("id");
      if (moved?.length) {
        (t as { agent_id: string; hire_id: string | null }).agent_id = r.result_ref;
        (t as { hire_id: string | null }).hire_id = null;
        await log(t.project_id, "OPERATOR", "code", `${name} is hired, so “${t.title}” is now ${name}’s.`);
      }
      continue;
    }
    out.set(t.id, { name, why });
  }
  return out;
}

/**
 * Start project on a project in Planning: its fields saved again, its steps (the head's plan as the owner edited it, or
 * their own) checked against the chart now like Add task and put in To do, the head's draft closed, and the project made
 * active at Ask me or Watch. The caller starts the first steps.
 */
export async function finishPlanning(id: string, input: PlanningInput & { mode: Mode; steps: readonly TemplateTask[]; byAgent: boolean }, by: string): Promise<{ ok: true; id: string } | { ok: false; text: string }> {
  // a step for the suggested hire needs its hire card first (Add to plan), else the owner gives it to someone on the team
  const steps = input.steps.slice(0, TEMPLATE_CAPS.tasks);
  const hireCard = steps.some((t) => t.who === HIRE_WHO) ? await openingHireCard(id) : null;
  if (steps.some((t) => t.who === HIRE_WHO) && !hireCard) return { ok: false, text: "Add the suggested hire to the plan first, or give its steps to someone on the team." };
  const saved = await savePlanning({ ...input, id }, by);
  if (!saved.ok) return saved;
  const mode: Mode = input.mode === "watch" ? "watch" : MODE_START;
  const { data, error } = await db().from("projects").update({ state: "active", mode, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", id).eq("state", "planning").select("id, owner_agent");
  if (error) return { ok: false, text: missing(error.message) };
  if (!data?.length) return { ok: false, text: "That project isn’t being planned any more." };
  const owner = (data[0] as { owner_agent: string }).owner_agent;
  const reach = taskReach(await loadOrg(), owner);
  // a step for the suggested hire waits on its hire card: it goes in under the owner agent with the card's id, and moves
  // to the new agent once an approver hires it (settleHires)
  const rows = placeTasks(steps, reach, owner).map((t, i) => checkTask({ title: t.title, doneWhen: t.doneWhen, agent: t.agent, due: "" }, reach, i))
    .flatMap((x, i) => ("ok" in x ? [{ project_id: id, title: x.ok.title, done_when: x.ok.doneWhen, agent_id: x.ok.agentId, added_by: by.slice(0, 200), position: i + 1, by_agent: input.byAgent, ...(hireCard && steps[i].who === HIRE_WHO ? { hire_id: hireCard } : {}) }] : []));
  const { error: te } = rows.length ? await db().from("project_tasks").insert(rows) : { error: null };
  if (te) console.error("[projects] plan steps", te.message);
  await db().from("project_checkins").update({ state: "started", decided_by: by.slice(0, 200), decided_at: new Date().toISOString() }).eq("project_id", id).eq("reason", "opening").eq("state", "waiting");
  const names = await agentNames([owner]);
  await log(id, person(by), "owner", `Started the project at ${MODE_WORDS[mode]}, owner ${names[owner] ?? owner}, with ${rows.length} step${rows.length === 1 ? "" : "s"}${input.byAgent ? ` from ${names[owner] ?? owner}’s plan` : ""}.`);
  return { ok: true, id };
}

/** The hire card filed from this project's opening plan, if the owner added it. */
async function openingHireCard(projectId: string): Promise<string | null> {
  const { data } = await db().from("project_checkins").select("id").eq("project_id", projectId).eq("reason", "opening").eq("state", "waiting").order("created_at", { ascending: false }).limit(1);
  const c = (data ?? [])[0] as { id: string } | undefined;
  const h = c ? await keptHire(c.id) : null;
  return h?.proposalId && UUID.test(h.proposalId) ? h.proposalId : null;
}

/** Projects left in Planning past their days are dropped, with their drafts. Returns how many. */
export async function dropStalePlanning(now: number): Promise<number> {
  const { data, error } = await db().from("projects").select("id, created_at").eq("state", "planning").limit(50);
  if (error || !data?.length) return 0;
  let n = 0;
  for (const p of (data as { id: string; created_at: string }[]).filter((x) => planningStale(x.created_at, now))) {
    const { data: d } = await db().from("projects").update({ state: "dropped", finished_at: new Date(now).toISOString() }).eq("id", p.id).eq("state", "planning").select("id");
    if (!d?.length) continue;
    n++;
    await db().from("project_checkins").update({ state: "expired", decided_at: new Date(now).toISOString() }).eq("project_id", p.id).in("state", ["queued", "waiting"]);
    await log(p.id, "OPERATOR", "code", `Left in setup for ${PLANNING.days} days, so it was dropped. Nothing ran.`);
  }
  return n;
}

/** Projects in Planning, newest first, for the Finish setting up strip. */
export async function planningProjects(): Promise<{ id: string; title: string; created_at: string }[]> {
  const { data, error } = await db().from("projects").select("id, title, created_at").eq("state", "planning").order("created_at", { ascending: false }).limit(10);
  return error ? [] : (data ?? []) as { id: string; title: string; created_at: string }[];
}

// ---- The number (projects from a number, decided 2026-12-11)

/** Saves one day's reading of a project's number. Quiet when the table isn't there yet. */
async function saveReading(projectId: string, day: string, value: number, at = new Date().toISOString()) {
  await db().from("project_readings").upsert({ project_id: projectId, day, value, read_at: at }, { onConflict: "org_id,project_id,day" })
    .then(({ error }) => { if (error && !/project_readings|schema cache/.test(error.message)) console.error(`[projects] reading ${projectId}`, error.message); });
}

/**
 * Reads the number of every open project that has one, in code (the same reads as goals, each number once), and saves
 * today's reading. Run with the daily goal readings. Returns what happened, in words.
 */
export async function saveProjectReadings(day: string, now = Date.now()): Promise<string> {
  const { data, error } = await db().from("projects").select("id, metric").in("state", ["active", "paused"]).not("metric", "is", null).limit(PROJECT_CAPS.active * 2);
  if (error) return "";
  const open = (data ?? []).map((r) => ({ id: r.id as string, m: readMetric(r.metric) })).filter((r): r is { id: string; m: ProjectMetric } => !!r.m);
  if (!open.length) return "";
  const read = await readMeasures(open.map((r) => r.m.key), new Date(now));
  let saved = 0;
  for (const r of open) {
    const got = read[r.m.key]?.reading;
    if (!got || "error" in got) continue;
    await saveReading(r.id, day, got.value, new Date(now).toISOString());
    saved++;
  }
  return ` Saved ${saved} project number${saved === 1 ? "" : "s"}${saved < open.length ? `; ${open.length - saved} gave no number` : ""}.`;
}

/** A project's saved readings from `fromDay` on, oldest first. Empty when none or the table isn't there. */
export async function projectReadings(projectId: string, fromDay: string): Promise<{ day: string; value: number }[]> {
  if (!UUID.test(projectId)) return [];
  const { data, error } = await db().from("project_readings").select("day, value").eq("project_id", projectId).gte("day", fromDay).order("day").limit(120);
  if (error) return [];
  return (data ?? []).map((r) => ({ day: String(r.day), value: Number(r.value) }));
}

/** The latest reading of each of these projects, for the Projects list's lights. */
export async function latestReadings(projectIds: readonly string[]): Promise<Record<string, { day: string; value: number }>> {
  if (!projectIds.length) return {};
  const { data, error } = await db().from("project_readings").select("project_id, day, value").in("project_id", [...projectIds]).order("day", { ascending: false }).limit(projectIds.length * 3);
  if (error) return {};
  const out: Record<string, { day: string; value: number }> = {};
  for (const r of data ?? []) { const id = String(r.project_id); if (!(id in out)) out[id] = { day: String(r.day), value: Number(r.value) }; }
  return out;
}
