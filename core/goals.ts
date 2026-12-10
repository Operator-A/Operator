import "server-only";
// Goals store (docs/company-mode.md, slice 2): a department's goals in Supabase, each with a measure
// from the list in code. The rules (what a goal may hold, pace, status) are in core/goal-rules.ts;
// the counting is in core/measures.ts. Callers check the login. A goal decides nothing an agent may
// do: it is what the owner wants, read by heads (goal_progress) and shown on Crew, the home page and its own page.
import { orgDate, orgTz } from "@/core/tz";
import { localDate } from "@/core/time";
import { db } from "@/core/db";

import { MAX_GOALS_PER_DEPT, goalShape, measureOf, planGoal, progress, readShape, STATUS_WORDS, type GoalInput, type GoalRow, type GoalState, type MeasureShape, type Progress } from "@/core/goal-rules";
import { ownMeasures, readMeasures, type Detail } from "@/core/measures";
import { isNumberKey, keptDefs, metricOf, readMetric, type GoalMetric } from "@/core/goal-number-rules";
import type { MeasureDef } from "@/core/goal-rules";
import { headOf, loadOrg, seatOf, type Org } from "@/core/org";

export interface Goal extends GoalRow { id: string; department_id: string; title: string; created_at: string; updated_at: string; metric?: GoalMetric | null }
export interface GoalNow { goal: Goal; progress: Progress; detail: Detail }

const COLS = "id, department_id, title, measure, target, start_value, due_on, state, paced_from, created_at, updated_at";
// goals.metric (goals from connector numbers slice 1, 20270201090000_connector_numbers.sql): read when the column is there
const METRIC_COLS = `${COLS}, metric`;
const noMetric = (e: { message: string } | null) => !!e && /metric/.test(e.message);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const toGoal = (r: Record<string, unknown>): Goal => ({
  ...(r as unknown as Goal),
  target: r.target == null ? null : Number(r.target), start_value: r.start_value == null ? null : Number(r.start_value),
  metric: readMetric(r.metric),
  // the direction picked on the goal form (goals from connector numbers slice 2), kept in the same column
  shape: readShape(r.metric),
});
export const GOALS_MISSING = "The goals table isn’t in Supabase yet: apply the migration 20261121090000_goals.sql.";

/** Active and paused goals (done and dropped ones are history), oldest first. Null when the table isn't there. */
export async function listGoals(deptIds?: readonly string[]): Promise<Goal[] | null> {
  const read = (cols: string) => {
    let q = db().from("goals").select(cols).in("state", ["active", "paused"]).order("created_at");
    if (deptIds) q = q.in("department_id", [...deptIds]);
    return q.limit(100);
  };
  let { data, error } = await read(METRIC_COLS);
  if (noMetric(error)) ({ data, error } = await read(COLS));
  return error ? null : ((data ?? []) as unknown as Record<string, unknown>[]).map(toGoal);
}

export async function getGoal(id: string): Promise<Goal | null> {
  if (!UUID.test(id)) return null;
  let { data, error } = await db().from("goals").select(METRIC_COLS).eq("id", id).maybeSingle();
  if (noMetric(error)) ({ data, error } = await db().from("goals").select(COLS).eq("id", id).maybeSingle());
  return error || !data ? null : toGoal(data as unknown as Record<string, unknown>);
}

/** Several goals by id in one read (Did it help, docs/learning.md); ids that aren't uuids are dropped. */
export async function getGoals(ids: readonly string[]): Promise<Goal[]> {
  const list = [...new Set(ids)].filter((id) => UUID.test(id)).slice(0, 50);
  if (!list.length) return [];
  const read = (cols: string) => db().from("goals").select(cols).in("id", list);
  let { data, error } = await read(METRIC_COLS);
  if (noMetric(error)) ({ data, error } = await read(COLS));
  return error ? [] : ((data ?? []) as unknown as Record<string, unknown>[]).map(toGoal);
}

/** Each goal with its measure read once and its pace worked out in code. */
export async function goalsNow(goals: Goal[], now = new Date()): Promise<GoalNow[]> {
  const listed = await ownMeasures();
  // a goal whose number isn't listed now keeps its name and reads as "Couldn't read"
  const own = { sources: listed.sources, defs: [...listed.defs, ...keptDefs(goals, listed.defs)] };
  const reads = await readMeasures(goals.map((g) => g.measure), now, own);
  const tz = await orgTz();
  const today = localDate(tz, 0, now);
  return goals.map((g) => ({ goal: g, progress: progress(g, g.measure ? reads[g.measure]?.reading ?? null : null, today, own.defs, tz), detail: g.measure ? reads[g.measure]?.detail ?? null : null }));
}

/** Every measure a goal can use here: core's, the packs', and the business's own goal numbers. */
export async function ownMeasureDefs(): Promise<MeasureDef[]> {
  return (await ownMeasures()).defs;
}

/** Where a total measure stands now, so pace counts from the day the goal was set. Null when it can't be read. */
async function startOf(measure: string | null, shape: MeasureShape | null, own: Awaited<ReturnType<typeof ownMeasures>>): Promise<number | null> {
  const m = measureOf(measure, own.defs);
  if (!m?.available || goalShape({ shape }, m) !== "total") return null;
  const r = (await readMeasures([m.key], new Date(), own))[m.key]?.reading;
  return r && "value" in r ? r.value : null;
}

/** What goals.metric holds: an own number's source and the goal's direction, or only a direction for a core measure. */
type SavedMetric = GoalMetric | { shape: MeasureShape };

/**
 * What a goal keeps in goals.metric: for an own number, its source (from the list now, else what the goal kept) and the
 * direction picked; for a core measure, the direction only when it isn't the measure's usual one; else null.
 */
function metricFor(measure: string | null, shape: MeasureShape | null, own: Awaited<ReturnType<typeof ownMeasures>>, kept: GoalMetric | null = null): SavedMetric | null {
  if (!measure) return null;
  if (isNumberKey(measure)) {
    const s = own.sources.find((x) => x.key === measure);
    const base = s ? metricOf(s) : kept;
    return base ? { ...base, shape: shape && shape !== "month" ? shape : base.shape } : null;
  }
  const m = measureOf(measure, own.defs);
  return m && shape && shape !== m.shape ? { shape } : null;
}

/** Writes a goal with its metric (null clears it); if the column isn't there yet, without it. */
async function writeGoal<T>(row: Record<string, unknown>, metric: SavedMetric | null, run: (row: Record<string, unknown>) => PromiseLike<{ data: T; error: { message: string } | null }>) {
  const first = await run({ ...row, metric });
  if (!noMetric(first.error)) return first;
  return run(Object.fromEntries(Object.entries(row).filter(([k]) => k !== "metric")));
}

export async function createGoal(deptId: string, input: GoalInput): Promise<string> {
  const org = await loadOrg();
  if (!org?.departments.some((d) => d.id === deptId)) throw new Error("That department isn’t on the chart.");
  const own = await ownMeasures();
  const got = planGoal(input, (await orgDate(0)), own.defs);
  if ("error" in got) throw new Error(got.error);
  const open = await listGoals([deptId]);
  if (open == null) throw new Error(GOALS_MISSING);
  if (open.length >= MAX_GOALS_PER_DEPT) throw new Error(`A department holds ${MAX_GOALS_PER_DEPT} goals at most. Mark one done or remove it first.`);
  const p = got.plan;
  const { data, error } = await writeGoal({
    department_id: deptId, title: p.title, measure: p.measure, target: p.target, due_on: p.dueOn, start_value: await startOf(p.measure, p.shape, own),
  }, metricFor(p.measure, p.shape, own), (row) => db().from("goals").insert(row).select("id").single());
  if (error || !data) throw new Error(error && /goals/.test(error.message) ? GOALS_MISSING : error?.message ?? "The goal wasn’t saved.");
  return (data as { id: string }).id;
}

/** Changes the words, measure, direction, target or date. A new measure or direction starts its pace again from today. */
export async function editGoal(id: string, input: GoalInput): Promise<void> {
  const g = await getGoal(id);
  if (!g || g.state === "dropped") throw new Error("That goal isn’t there any more.");
  const own = await ownMeasures();
  const got = planGoal(input, (await orgDate(0)), own.defs);
  if ("error" in got) throw new Error(got.error);
  const p = got.plan;
  const m = measureOf(g.measure, own.defs);
  const fresh = p.measure !== g.measure || (!!m && p.shape != null && p.shape !== goalShape(g, m));
  const metric = metricFor(p.measure, p.shape, own, p.measure === g.measure ? g.metric ?? null : null);
  const { error } = await writeGoal({
    title: p.title, measure: p.measure, target: p.target, due_on: p.dueOn, updated_at: new Date().toISOString(),
    ...(fresh ? { start_value: await startOf(p.measure, p.shape, own), paced_from: new Date().toISOString() } : {}),
  }, metric, (row) => db().from("goals").update(row).eq("id", id));
  if (error) throw new Error(error.message);
}

const NEXT: Record<GoalState, GoalState[]> = { active: ["paused", "done", "dropped"], paused: ["active", "done", "dropped"], done: ["active"], dropped: [] };
export async function setGoalState(id: string, state: GoalState): Promise<void> {
  const g = await getGoal(id);
  if (!g) throw new Error("That goal isn’t there any more.");
  if (!NEXT[g.state].includes(state)) throw new Error(`A ${g.state} goal can’t become ${state}.`);
  if (state === "active" && g.state === "done") {
    const open = await listGoals([g.department_id]);
    if ((open?.length ?? 0) >= MAX_GOALS_PER_DEPT) throw new Error(`A department holds ${MAX_GOALS_PER_DEPT} goals at most.`);
  }
  const { error } = await db().from("goals").update({ state, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(error.message);
}

/** Who owns a department's goals: the agent (or the owner) in its head seat. */
export function ownerOf(org: Org, deptId: string): { agentId: string | null; label: string } {
  const h = headOf(org, deptId);
  if (h?.holder === "agent" && h.agentId) return { agentId: h.agentId, label: h.title };
  if (h?.holder === "owner") return { agentId: null, label: "you" };
  return { agentId: null, label: "an open head seat" };
}

/**
 * The goal_progress tool (core/tools/catalog.ts): the goals of the agent's own department, or of
 * every department for the company seat, read from the chart in code. Numbers are code's.
 */
export async function goalProgress(agentId: string) {
  const org = await loadOrg();
  if (!org) throw new Error("The org chart isn't set up.");
  const seat = seatOf(org, agentId);
  if (!seat) throw new Error("This agent isn't on the org chart, so it has no department goals. Put it in a seat in builder step 1.");
  const depts = seat.departmentId ? org.departments.filter((d) => d.id === seat.departmentId) : org.departments;
  const goals = await listGoals(depts.map((d) => d.id));
  if (goals == null) throw new Error(GOALS_MISSING);
  const [rows, defs] = await Promise.all([goalsNow(goals), ownMeasureDefs()]);
  const numbers: Record<string, number> = { goals: rows.length };
  const data = rows.map(({ goal: g, progress: p, detail }, i) => {
    const k = `g${i + 1}`, m = measureOf(g.measure, defs);
    if (p.value != null) numbers[`${k}_value`] = p.value;
    if (g.target != null) numbers[`${k}_target`] = g.target;
    if (detail && "funnel" in detail) for (const [s, n] of Object.entries(detail.funnel)) numbers[`${k}_${s}`] = n;
    return {
      key: k, department: depts.find((d) => d.id === g.department_id)?.name ?? g.department_id, goal: g.title,
      measure: m ? m.label : null, measureKey: m?.key ?? null, measuredHow: m?.how ?? null, status: STATUS_WORDS[p.status], progress: p.line, pace: p.pace,
      dueOn: g.due_on, paused: g.state === "paused",
    };
  });
  numbers.goals_behind = rows.filter((r) => r.progress.status === "behind" || r.progress.status === "missed").length;
  return { data: { scope: seat.departmentId ? "your department" : "every department", goals: data,
    // card 158: the measures a goal proposal may use, by key
    measures: defs.filter((m) => m.available).map((m) => ({ key: m.key, label: m.label })),
    note: data.length ? undefined : "No goals set yet. The owner sets them on Crew." }, numbers };
}
