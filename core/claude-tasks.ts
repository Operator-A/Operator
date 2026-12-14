import "server-only";
// Claude tasks (docs/live-events.md, decided 2026-12-14): the scheduled tasks (routines) on the owner's Claude account that
// a job step may start. A task is a hidden agents row (`ct_…`, runs_on "claude", shown false) so every start of it still
// goes through withRun (its run log, its daily budget); its token is sealed on its own vault row, opened only by
// integrations/mcp.ts. The tasks that old agents linked keep their rows and are listed too. Only the owner adds, renames,
// pastes a new token for or forgets one (the server actions check that first, dashboard/actions.ts).
import { db } from "@/core/db";
import { removeRoutine, routineStates, saveRoutine, type RoutineState } from "@/integrations/mcp";
import { TASK_CAPS, TASK_PREFIX, readRoutine, readTaskName, taskUses } from "@/core/routine-rules";

export interface ClaudeTask {
  id: string;
  name: string;
  /** The routine's trig_ id, shortened for the screen. */
  routine: string | null;
  state: RoutineState;
  /** Jobs whose saved map has a step done by this task. */
  jobs: number;
  /** When OPERATOR last started it, or null. */
  lastStarted: string | null;
  /** A repo turned on for its code work (engineering isolation), or null. */
  repo: string | null;
}

/** A task's daily budget in OPERATOR: a start costs nothing here (it runs on the owner's Claude plan), so this is only a ceiling for withRun. */
const TASK_DAILY_USD = 1;
const randomTask = () => `${TASK_PREFIX}${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;

/** Every Claude task in this business, A to Z, with its routine state, jobs and last start: three reads in one round. */
export async function listClaudeTasks(): Promise<ClaudeTask[]> {
  const { data, error } = await db().from("agents").select("id, name, repo").eq("runs_on", "claude").order("name").limit(TASK_CAPS.perBusiness * 2);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as { id: string; name: string; repo: string | null }[];
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [states, maps, runs] = await Promise.all([
    routineStates(ids),
    db().from("job_maps").select("steps").eq("state", "ready").limit(500),
    db().from("agent_runs").select("agent_id, started_at").in("agent_id", ids).not("claude_session", "is", null).order("started_at", { ascending: false }).limit(200),
  ]);
  const steps = (maps.data ?? []).map((m) => m.steps as unknown);
  const last = new Map<string, string>();
  for (const r of (runs.data ?? []) as { agent_id: string; started_at: string }[]) if (!last.has(r.agent_id)) last.set(r.agent_id, r.started_at);
  return rows.map((r) => ({
    id: r.id, name: r.name, repo: r.repo ?? null,
    routine: states[r.id]?.routine ?? null,
    state: states[r.id] ?? { connected: false, routine: null, paused: null, connectedAt: null },
    jobs: steps.filter((s) => taskUses(s, r.id)).length,
    lastStarted: last.get(r.id) ?? null,
  }));
}

/** Whether this business has a Claude task with this id. */
async function taskRow(id: string): Promise<{ id: string; name: string } | null> {
  const { data, error } = await db().from("agents").select("id, name").eq("id", id).eq("runs_on", "claude").maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { id: string; name: string } | null) ?? null;
}

/** Adds a task: checks the name, Fire URL and token first, then makes its hidden row and seals the token. Returns its id. */
export async function addClaudeTask(rawName: unknown, routine: unknown, token: unknown): Promise<{ id: string; name: string }> {
  const n = readTaskName(rawName);
  if ("problem" in n) throw new Error(n.problem);
  const r = readRoutine(routine, token);
  if ("problem" in r) throw new Error(r.problem);
  const { count, error: e0 } = await db().from("agents").select("id", { count: "exact", head: true }).eq("runs_on", "claude");
  if (e0) throw new Error(e0.message);
  if ((count ?? 0) >= TASK_CAPS.perBusiness) throw new Error(`A business keeps at most ${TASK_CAPS.perBusiness} Claude tasks. Forget one first.`);
  const id = randomTask();
  // the model is never used (a task runs in Claude), but the column needs one
  const { error } = await db().from("agents").insert({ id, name: n.name, model: "claude", runs_on: "claude", claude_tools: [], enabled: true, daily_budget_usd: TASK_DAILY_USD, shown: false });
  if (error) throw new Error(error.message);
  try { await saveRoutine(id, r.routine, r.token); }
  catch (e) { await db().from("agents").delete().eq("id", id); throw e; }
  return { id, name: n.name };
}

/** Renames a task. Returns its new name. */
export async function renameClaudeTask(id: string, rawName: unknown): Promise<string> {
  const n = readTaskName(rawName);
  if ("problem" in n) throw new Error(n.problem);
  if (!(await taskRow(id))) throw new Error("There is no Claude task like that here.");
  const { error } = await db().from("agents").update({ name: n.name }).eq("id", id).eq("runs_on", "claude");
  if (error) throw new Error(error.message);
  return n.name;
}

/** A new Fire URL and token for a task (a regenerated token, or the task moved): replaces the old ones and lifts a pause. */
export async function setTaskToken(id: string, routine: unknown, token: unknown): Promise<string> {
  const t = await taskRow(id);
  if (!t) throw new Error("There is no Claude task like that here.");
  await saveRoutine(id, routine, token);
  return t.name;
}

/**
 * Forgets a task: its token is deleted, so OPERATOR can't start it again, and it leaves the list. Its row stays (off,
 * runs_on "operator") so its past runs keep their name. A job step that used it blocks until another task is picked.
 */
export async function forgetClaudeTask(id: string): Promise<string> {
  const t = await taskRow(id);
  if (!t) throw new Error("There is no Claude task like that here.");
  await removeRoutine(id);
  const { error } = await db().from("agents").update({ runs_on: "operator", enabled: false, claude_tools: [] }).eq("id", id);
  if (error) throw new Error(error.message);
  return t.name;
}

/** How many Claude tasks this business has, for the Connections tab row (one count, no rows). */
export async function claudeTaskCount(): Promise<number> {
  const { count, error } = await db().from("agents").select("id", { count: "exact", head: true }).eq("runs_on", "claude");
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/** The ids of this business's Claude tasks with a routine saved, which a job step may pick (saveJob reads the map against them). */
export async function taskIds(): Promise<Set<string>> {
  const { data, error } = await db().from("agents").select("id").eq("runs_on", "claude").limit(TASK_CAPS.perBusiness * 2);
  if (error) throw new Error(error.message);
  return new Set((data ?? []).map((r) => r.id as string));
}

/**
 * The owner's save of a map is the grant (docs/job-maps.md): a task a saved step names is switched on, so its starts pass
 * withRun's on-duty check. Tasks the old agents linked were left off when agents were hidden (decided 2026-12-12).
 */
export async function enableTasks(ids: readonly string[]): Promise<void> {
  if (!ids.length) return;
  const { error } = await db().from("agents").update({ enabled: true }).in("id", [...new Set(ids)]).eq("runs_on", "claude").eq("enabled", false);
  if (error) throw new Error(error.message);
}

/** Each task's name and routine state, for preflight and the job page (one round). */
export async function taskFacts(): Promise<Record<string, { name: string; connected: boolean; paused: boolean }>> {
  const { data, error } = await db().from("agents").select("id, name").eq("runs_on", "claude").limit(TASK_CAPS.perBusiness * 2);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as { id: string; name: string }[];
  const states = rows.length ? await routineStates(rows.map((r) => r.id)) : {};
  return Object.fromEntries(rows.map((r) => [r.id, { name: r.name, connected: !!states[r.id]?.connected, paused: !!states[r.id]?.paused }]));
}

/** Each Claude task's name by id, for the job page and the editor. */
export async function taskNames(): Promise<Record<string, string>> {
  const { data, error } = await db().from("agents").select("id, name").eq("runs_on", "claude").limit(TASK_CAPS.perBusiness * 2);
  if (error) throw new Error(error.message);
  return Object.fromEntries((data ?? []).map((r) => [r.id as string, r.name as string]));
}
