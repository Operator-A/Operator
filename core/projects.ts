import "server-only";
// Projects (docs/projects.md, slice 1): the store and the `project_task` job. The rules are in core/project-rules.ts.
//
// - createProject, addTask, setBudget, setState: an owner's taps (dashboard/projectActions.ts checks the role first).
// - startTask: an approver's Start. The chart, the caps and the budget are checked in code; the task moves to Doing and
//   a `project_task` job runs it.
// - runProjectTask: the job. One run of the task's agent through withRun (trigger "project"), with its own version,
//   tools, Can do levels, daily and department budgets, minus report tools, and a cost cap that is what is left of the
//   project's budget. A finished run moves the task to Check with its result; a failed one moves it back to To do.
// - markDone, sendBack: an approver's check of a task in Check.
// Nothing here sends, pays or posts; an agent's proposals go through the gateway at that agent's own level.
import { db } from "@/core/db";
import { loadSpec, type AgentSpec } from "@/core/agent-spec";
import { loadMemory } from "@/core/memory";
import { agentNames, loadOrg } from "@/core/org";
import { runExplore } from "@/core/runner";
import { withRun } from "@/core/runs";
import { enqueue, kick } from "@/core/jobs";
import { env } from "@/core/env";
import { orgTz } from "@/core/tz";
import { dayTitle, localDate } from "@/core/time";
import { TOOLS } from "@/core/tools/catalog";
import {
  PROJECTS_MISSING, PROJECT_CAPS, PROJECT_JOB, PROJECT_TRIGGER, checkProject, checkTask, isLiveProject, isOpenTask, ownerSeats,
  projectPrompt, startRefusal, taskCap, taskReach, type Mode, type ProjectInput, type TaskInput,
} from "@/core/project-rules";

const missing = (m: string) => (/projects|project_tasks|project_log|schema cache|jobs_kind_check/.test(m) ? PROJECTS_MISSING : m);
const num = (v: unknown) => Number(v ?? 0) || 0;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ProjectRow {
  id: string; title: string; done_when: string; owner_agent: string; department_id: string | null; due_on: string | null; budget_usd: number;
  mode: Mode; state: string; goal_id: string | null; spent_usd: number; fail_streak: number; created_by: string; created_at: string; updated_at: string; finished_at: string | null;
}
export interface TaskRow {
  id: string; project_id: string; title: string; done_when: string | null; agent_id: string; state: string; due_on: string | null; added_by: string; by_agent: boolean;
  run_id: string | null; result: string | null; outside: boolean; cost_usd: number; failed: boolean; note: string | null; checked_by: string | null; position: number;
  created_at: string; started_at: string | null; ended_at: string | null; done_at: string | null;
}
export interface LogRow { id: string; at: string; who: string; kind: "owner" | "agent" | "code"; what: string; run_id: string | null; cost_usd: number | null }

const P_COLS = "id, title, done_when, owner_agent, department_id, due_on, budget_usd, mode, state, goal_id, spent_usd, fail_streak, created_by, created_at, updated_at, finished_at";
const T_COLS = "id, project_id, title, done_when, agent_id, state, due_on, added_by, by_agent, run_id, result, outside, cost_usd, failed, note, checked_by, position, created_at, started_at, ended_at, done_at";
const asP = (r: Record<string, unknown>) => ({ ...r, budget_usd: num(r.budget_usd), spent_usd: num(r.spent_usd), fail_streak: num(r.fail_streak) }) as ProjectRow;
const asT = (r: Record<string, unknown>) => ({ ...r, cost_usd: num(r.cost_usd) }) as TaskRow;
const asL = (r: Record<string, unknown>) => ({ ...r, cost_usd: r.cost_usd == null ? null : num(r.cost_usd) }) as LogRow;

// ---- Reading

/** Every project with its tasks, newest first; null when the tables aren't there yet. Two reads, side by side. */
export async function listProjects(): Promise<{ projects: ProjectRow[]; tasks: TaskRow[] } | null> {
  const [p, t] = await Promise.all([
    db().from("projects").select(P_COLS).order("created_at", { ascending: false }).limit(100),
    db().from("project_tasks").select(T_COLS).order("position").limit(3000),
  ]);
  if (p.error || t.error) return null;
  return { projects: (p.data ?? []).map((r) => asP(r as Record<string, unknown>)), tasks: (t.data ?? []).map((r) => asT(r as Record<string, unknown>)) };
}

/** One project, its tasks and (when asked) its log, in one round. Null when it isn't there or the tables aren't. */
export async function getProject(id: string, withLog: boolean): Promise<{ project: ProjectRow; tasks: TaskRow[]; log: LogRow[] } | null> {
  if (!UUID.test(id)) return null;
  const [p, t, l] = await Promise.all([
    db().from("projects").select(P_COLS).eq("id", id).maybeSingle(),
    db().from("project_tasks").select(T_COLS).eq("project_id", id).order("position").limit(500),
    withLog ? db().from("project_log").select("id, at, who, kind, what, run_id, cost_usd").eq("project_id", id).order("at", { ascending: false }).limit(200) : Promise.resolve({ data: [], error: null }),
  ]);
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

/** Saves a new project at Watch. Owner only (dashboard/projectActions.ts). */
export async function createProject(input: ProjectInput, by: string): Promise<{ ok: true; id: string } | { ok: false; text: string }> {
  const org = await loadOrg();
  const owners = ownerSeats(org);
  const tz = await orgTz();
  const { count, error: ce } = await db().from("projects").select("id", { count: "exact", head: true }).in("state", ["active", "paused"]);
  if (ce) return { ok: false, text: missing(ce.message) };
  const checked = checkProject(input, owners.map((o) => o.agentId), localDate(tz, 0), count ?? 0);
  if ("refuse" in checked) return { ok: false, text: checked.refuse };
  const c = checked.ok;
  const seat = owners.find((o) => o.agentId === c.owner)!;
  const { data, error } = await db().from("projects").insert({
    title: c.title, done_when: c.doneWhen, owner_agent: c.owner, department_id: seat.deptId, due_on: c.dueOn, budget_usd: c.budgetUsd, goal_id: c.goalId,
    mode: "watch", state: "active", created_by: by.slice(0, 200),
  }).select("id").single();
  if (error || !data) return { ok: false, text: missing(error?.message ?? "The project wasn’t saved.") };
  const names = await agentNames([c.owner]);
  await log(data.id as string, person(by), "owner", `Created the project at Watch, owner ${names[c.owner] ?? c.owner}${c.dueOn ? `, due ${c.dueOn}` : ""}, budget $${c.budgetUsd.toFixed(2)}.`);
  return { ok: true, id: data.id as string };
}

/** Adds a task to To do. Owner only. Who it goes to is checked against the chart now and again at Start. */
export async function addTask(projectId: string, input: TaskInput, by: string): Promise<{ ok: boolean; text: string }> {
  const got = await getProject(projectId, false);
  if (!got) return { ok: false, text: "That project isn’t there." };
  if (!isLiveProject(got.project.state)) return { ok: false, text: "The project has ended." };
  const reach = taskReach(await loadOrg(), got.project.owner_agent);
  const checked = checkTask(input, reach, got.tasks.filter((t) => isOpenTask(t.state)).length);
  if ("refuse" in checked) return { ok: false, text: checked.refuse };
  const c = checked.ok;
  const position = got.tasks.reduce((m, t) => Math.max(m, t.position), 0) + 1;
  const { error } = await db().from("project_tasks").insert({ project_id: projectId, title: c.title, done_when: c.doneWhen, agent_id: c.agentId, due_on: c.dueOn, added_by: by.slice(0, 200), position });
  if (error) return { ok: false, text: missing(error.message) };
  const names = await agentNames([c.agentId]);
  await log(projectId, person(by), "owner", `Added “${c.title}” for ${names[c.agentId] ?? c.agentId}.`);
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

/** Start on a To do card: checks in code, moves it to Doing and queues its run. */
export async function startTask(taskId: string, by: string, origin: string): Promise<{ ok: boolean; text: string }> {
  const { data: t, error } = await db().from("project_tasks").select(T_COLS).eq("id", taskId).maybeSingle();
  if (error) return { ok: false, text: missing(error.message) };
  if (!t) return { ok: false, text: "That task isn’t there." };
  const task = asT(t as Record<string, unknown>);
  const got = await getProject(task.project_id, false);
  if (!got) return { ok: false, text: "That project isn’t there." };
  const [org, agent, names] = await Promise.all([loadOrg(), agentFacts(task.agent_id), agentNames([task.agent_id])]);
  const why = startRefusal({ project: got.project, task, doing: got.tasks.filter((x) => x.state === "doing").length, reach: taskReach(org, got.project.owner_agent), agent });
  if (why) return { ok: false, text: why };
  const at = new Date().toISOString();
  const { data: moved, error: e2 } = await db().from("project_tasks").update({ state: "doing", started_at: at, ended_at: null, failed: false, run_id: null }).eq("id", taskId).eq("state", "todo").select("id");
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
  const name = names[task.agent_id] ?? task.agent_id;
  await log(task.project_id, person(by), "owner", `Started “${task.title}” (${name}).`);
  return { ok: true, text: `${name} started: ${task.title}` };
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
  const at = new Date().toISOString();
  await db().from("project_tasks").update({ state: ok ? "check" : "todo", ended_at: at, failed: !ok, ...patch, result: patch.result.slice(0, PROJECT_CAPS.resultChars) })
    .eq("id", task.id).eq("state", "doing");
  // read, then add: two runs of one project ending in the same instant could miss a few cents; withRun's budgets still hold
  const { data } = await db().from("projects").select("spent_usd, fail_streak").eq("id", task.project_id).maybeSingle();
  const p = data as { spent_usd?: unknown; fail_streak?: unknown } | null;
  if (p) await db().from("projects").update({ spent_usd: Math.round((num(p.spent_usd) + Math.max(0, patch.cost_usd)) * 10000) / 10000, fail_streak: ok ? 0 : num(p.fail_streak) + 1, updated_at: at }).eq("id", task.project_id);
}

/** The `project_task` job (app/api/jobs): one run of the task's agent through withRun. */
export async function runProjectTask(taskId: string): Promise<{ failed?: boolean; outcome: string; runId?: string }> {
  const { data: t, error } = await db().from("project_tasks").select(T_COLS).eq("id", taskId).maybeSingle();
  if (error) throw new Error(missing(error.message));
  const task = t ? asT(t as Record<string, unknown>) : null;
  if (!task || task.state !== "doing" || task.run_id) return { outcome: "That task isn’t waiting to run any more." };
  const got = await getProject(task.project_id, false);
  if (!got) return { failed: true, outcome: "The project isn’t there." };
  const p = got.project;
  const back = async (why: string) => {
    await endTask(task, false, { result: why, run_id: null, outside: false, cost_usd: 0 });
    await log(p.id, "OPERATOR", "code", `Didn’t start “${task.title}”: ${why}`);
    return { failed: true, outcome: why };
  };
  // the chart, duty and the budget are read again at the run, never from the tap
  const [org, agent] = await Promise.all([loadOrg(), agentFacts(task.agent_id)]);
  const why = startRefusal({ project: p, task: { ...task, state: "todo" }, doing: 0, reach: taskReach(org, p.owner_agent), agent });
  if (why) return back(why);
  const loaded = await loadSpec(task.agent_id).catch(() => null);
  if (!loaded) return back("That agent has no saved version yet.");
  const base = loaded.spec;
  // a project task lends nothing: the agent's own tools minus report tools (nothing is filed for the owner from a task)
  const spec: AgentSpec = { ...base, tools: base.tools.filter((id) => TOOLS[id]?.kind !== "report"), limits: { maxSteps: base.limits.maxSteps, maxCostUsd: taskCap(p, base.limits.maxCostUsd) }, outputName: "project task result" };
  const names = await agentNames([p.owner_agent, task.agent_id]);
  const before = got.tasks.filter((x) => x.id !== task.id && (x.state === "check" || x.state === "done") && x.result).map((x) => ({ title: x.title, result: x.result as string }));
  const [block, when] = await Promise.all([loadMemory(task.agent_id).then((m) => m.block, () => ""), today()]);
  let result: string | null = null, outside = false, finished = false;
  try {
    const res = await withRun(task.agent_id, PROJECT_TRIGGER, async (runId) => {
      await db().from("project_tasks").update({ run_id: runId }).eq("id", task.id);
      const r = await runExplore(spec, {
        agentId: task.agent_id, runId, memoryBlock: block, deliver: true, chat: true,
        prompt: projectPrompt({ project: p.title, doneWhen: p.done_when, task: task.title, taskDoneWhen: task.done_when, note: task.note, today: when, owner: names[p.owner_agent] ?? p.owner_agent, isOwner: task.agent_id === p.owner_agent, before }),
        // a person's Pause or Drop stops the run at its next turn
        halt: async () => { const { data } = await db().from("projects").select("state").eq("id", p.id).maybeSingle(); return data?.state !== "active"; },
      });
      result = r.finished && r.result ? r.result : r.summary;
      outside = r.outside ?? true;
      finished = r.finished;
      return { status: r.status, summary: r.summary, tokensIn: r.tokensIn, tokensOut: r.tokensOut, costUsd: r.costUsd, metrics: r.metrics };
    });
    const ok = res.status === "ok" && finished;
    const cost = res.costUsd ?? 0;
    const text = String(result ?? res.summary);
    await endTask(task, ok, { result: ok ? text : `Run ${res.status === "skipped" ? "skipped" : "didn’t finish"}: ${text}`, run_id: res.runId, outside, cost_usd: cost });
    const name = names[task.agent_id] ?? task.agent_id;
    await log(p.id, name, "agent", ok ? `Finished “${task.title}”. Moved to Check.` : `Run ${res.status === "skipped" ? "skipped" : "didn’t finish"}: ${text.slice(0, 200)} Back to To do.`, { run_id: res.runId, cost_usd: cost });
    return { failed: !ok, outcome: res.summary.slice(0, 900), runId: res.runId };
  } catch (e) {
    const w = (e instanceof Error ? e.message : String(e)).slice(0, 300);
    await endTask(task, false, { result: `Run failed: ${w}`, run_id: null, outside: false, cost_usd: 0 });
    await log(p.id, names[task.agent_id] ?? task.agent_id, "agent", `Run failed: ${w} Back to To do.`);
    return { failed: true, outcome: w };
  }
}

