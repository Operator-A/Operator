import "server-only";
// A department's goals (docs/dept-reports.md, department reports slice 3, decided 2026-12-22): read for its report, set and
// dropped by the owner (dashboard/reportActions.ts checks the role). Where each stands is worked out in code
// (core/dept-goal-rules.ts) from the numbers the department's newest report saw. A goal changes no job, cap or level.
import { db } from "@/core/db";
import { audit } from "@/core/audit";
import { GOAL_CAPS, goalView, readGoal, type GoalRow, type GoalView, type SavedNumber } from "@/core/dept-goal-rules";
import { readDept, readStoredReport } from "@/core/dept-report-rules";

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
const num = (v: unknown) => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/** The department's active goals as rows (case aside on the label); empty before the migration. */
export async function goalRows(dept: string): Promise<GoalRow[]> {
  const { data, error } = await db().from("goals").select("id, title, job_id, number_key, target, start_value, due_on, paced_from").ilike("department", dept.replace(/[%_\\]/g, (c) => `\\${c}`)).eq("state", "active").order("created_at").limit(GOAL_CAPS.perDept + 4);
  if (error) return [];
  return ((data ?? []) as Record<string, unknown>[]).map((x) => ({ id: String(x.id), title: String(x.title ?? ""), jobId: isUuid(x.job_id) ? x.job_id : null, key: typeof x.number_key === "string" ? x.number_key : null,
    target: num(x.target), start: num(x.start_value), due: typeof x.due_on === "string" ? x.due_on : null, from: String(x.paced_from ?? new Date().toISOString()) }));
}

/** The department's goals, worked out from these numbers. */
export async function goalViews(dept: string, numbers: readonly SavedNumber[], now: number = Date.now()): Promise<GoalView[]> {
  return (await goalRows(dept)).map((g) => goalView(g, numbers, now));
}

/** The numbers of the department's newest finished report, for measuring and picking goals. */
async function lastNumbers(dept: string): Promise<SavedNumber[]> {
  const { data } = await db().from("dept_reports").select("body").eq("department", dept).eq("state", "ready").order("created_at", { ascending: false }).limit(1);
  return readStoredReport(data?.[0]?.body)?.numbers ?? [];
}

/** The owner sets a goal: checked in code against the department's own numbers; audited. */
export async function addGoal(rawDept: unknown, raw: Record<string, unknown>, me: { email: string }): Promise<{ ok: boolean; text: string }> {
  const dept = readDept(rawDept);
  if (!dept) return { ok: false, text: "That department isn't one OPERATOR knows." };
  const [numbers, rows] = await Promise.all([lastNumbers(dept), goalRows(dept)]);
  const read = readGoal(raw, numbers, rows.length, new Date().toISOString().slice(0, 10));
  if ("problem" in read) return { ok: false, text: read.problem };
  const g = read.goal;
  const { error } = await db().from("goals").insert({ department: dept, title: g.title, job_id: g.jobId, number_key: g.key, target: g.target, start_value: g.start, due_on: g.due, state: "active" });
  if (error) return { ok: false, text: /department|number_key|job_id/.test(error.message) ? "Goals need the migration 20270330090000_dept_goals.sql applied first." : error.message.slice(0, 200) };
  await audit(me, "set_goal", null, { department: dept, title: g.title });
  return { ok: true, text: "Goal set." };
}

/** The owner drops a goal of this department (kept as dropped, never deleted); audited. */
export async function dropGoal(rawDept: unknown, id: unknown, me: { email: string }): Promise<{ ok: boolean; text: string }> {
  const dept = readDept(rawDept);
  if (!dept || !isUuid(id)) return { ok: false, text: "That goal isn't one OPERATOR knows." };
  const { data, error } = await db().from("goals").update({ state: "dropped", updated_at: new Date().toISOString() }).eq("id", id).ilike("department", dept.replace(/[%_\\]/g, (c) => `\\${c}`)).select("id");
  if (error || !data?.length) return { ok: false, text: "That goal isn't one OPERATOR knows." };
  await audit(me, "drop_goal", null, { department: dept, goal: id });
  return { ok: true, text: "Goal dropped." };
}
