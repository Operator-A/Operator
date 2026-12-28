import "server-only";
// Report to-dos (docs/dept-reports.md, report to-dos slice 1, decided 2026-12-27): the department's to-do list in
// `report_todos`, read for its report page and the next report's writer, added to when a report is written, and marked done,
// skipped or open again by an approver (dashboard/reportActions.ts checks the role). Every rule is in
// core/report-todo-rules.ts. A mark is audited and changes nothing else: no job, card, run, cap or level moves because of it.
import { db } from "@/core/db";
import { audit } from "@/core/audit";
import type { ReportSug } from "@/core/dept-report-rules";
import { OPERATOR_MARK, TODO_CAPS, isUuid, markFields, markProblem, overCap, planTodos, readMark, readNote, readTodoRow, sugJob, todoInsert, todosForApp, type TodoRow } from "@/core/report-todo-rules";

const COLS = "id, department, kind, where_label, title, why, href, job_id, report_id, state, marked_by, marked_via, marked_at, note, created_at";
export const TODOS_MISSING = "To-dos need the migration 20270331090000_report_todos.sql applied first.";

/** A department's to-dos, newest first (open ones and the recently closed); null before the migration. */
export async function deptTodos(dept: string): Promise<TodoRow[] | null> {
  const { data, error } = await db().from("report_todos").select(COLS).eq("department", dept).order("created_at", { ascending: false }).limit(80);
  if (error) return null;
  return ((data ?? []) as unknown[]).flatMap((x) => { const t = readTodoRow(x); return t ? [t] : []; });
}

/** The to-dos an app may list (report to-dos slice 2): one department's (case aside) or every department's; null before the migration. */
export async function appTodos(dept: string | null, closed: boolean, now: number = Date.now()): Promise<TodoRow[] | null> {
  const from = new Date(now - TODO_CAPS.closedDays * 864e5).toISOString();
  const [open, shut] = await Promise.all([
    db().from("report_todos").select(COLS).eq("state", "open").order("created_at", { ascending: false }).limit(200),
    closed ? db().from("report_todos").select(COLS).neq("state", "open").gte("marked_at", from).order("marked_at", { ascending: false }).limit(200) : null,
  ]);
  if (open.error || shut?.error) return null;
  const rows = ([...(open.data ?? []), ...(shut?.data ?? [])] as unknown[]).flatMap((x) => { const t = readTodoRow(x); return t ? [t] : []; });
  return todosForApp(dept ? rows.filter((t) => t.dept.toLowerCase() === dept.toLowerCase()) : rows, closed, now);
}

/**
 * A new report's suggestions kept as to-dos: a suggestion matching one already on the list is that to-do (an open one) or is
 * dropped (a closed one); the rest are added. Past the open cap the oldest open to-dos are skipped by OPERATOR. Returns the
 * suggestions, each carrying its to-do id; before the migration, the suggestions as they were.
 */
export async function saveTodos(dept: string, reportId: string, sugs: readonly ReportSug[], had: readonly TodoRow[] | null): Promise<ReportSug[]> {
  if (!had) return [...sugs];
  const plan = planTodos(sugs, had);
  let made: { id: string; title: string }[] = [];
  if (plan.add.length) {
    const ins = await db().from("report_todos").insert(plan.add.map((s) => todoInsert(s, dept, reportId, s.kind === "change" ? sugJob(s.href) : null))).select("id, title");
    if (ins.error) return [...sugs];
    made = (ins.data ?? []) as { id: string; title: string }[];
  }
  const byTitle = new Map(made.map((m) => [m.title, m.id]));
  const out = plan.keep.flatMap(({ sug, id }) => { const todo = id ?? byTitle.get(sug.title.slice(0, TODO_CAPS.title)); return todo ? [{ ...sug, todo }] : [sug]; });
  const open = [...had.filter((t) => t.state === "open").map((t) => ({ id: t.id, created: t.created })), ...made.map((m) => ({ id: m.id, created: new Date().toISOString() }))];
  const drop = overCap(open);
  if (drop.length) await db().from("report_todos").update(markFields("skipped", OPERATOR_MARK, null, null, new Date().toISOString())).in("id", drop).eq("state", "open");
  return out;
}

/**
 * Marks one to-do done or skipped, or open again. `via` is the connected app's name when a member's app marks it (slice 2),
 * null in OPERATOR; the note is checked in code. Audited.
 */
export async function markTodo(rawId: unknown, rawTo: unknown, me: { email: string }, via: string | null, rawNote?: unknown): Promise<{ ok: boolean; text: string; dept?: string; title?: string }> {
  const to = readMark(rawTo);
  if (!isUuid(rawId) || !to) return { ok: false, text: "That to-do isn't one OPERATOR knows." };
  const note = readNote(rawNote);
  if ("problem" in note) return { ok: false, text: note.problem };
  const midnight = new Date(new Date().setUTCHours(0, 0, 0, 0)).toISOString();
  const [row, today] = await Promise.all([
    db().from("report_todos").select(COLS).eq("id", rawId).maybeSingle(),
    db().from("report_todos").select("id", { count: "exact", head: true }).gte("marked_at", midnight),
  ]);
  if (row.error) return { ok: false, text: TODOS_MISSING };
  const t = readTodoRow(row.data);
  if (!t) return { ok: false, text: "That to-do isn't one OPERATOR knows." };
  const problem = markProblem({ from: t.state, to, today: today.count ?? 0 });
  if (problem) return { ok: false, text: problem, dept: t.dept };
  const { data, error } = await db().from("report_todos").update(markFields(to, me.email, via, note.note, new Date().toISOString())).eq("id", t.id).eq("state", t.state).select("id");
  if (error || !data?.length) return { ok: false, text: "Someone marked it at the same time. Look again.", dept: t.dept };
  await audit(me, "mark_todo", null, { todo: t.id, department: t.dept, to, ...(via ? { via } : {}) });
  return { ok: true, text: to === "open" ? "Reopened." : to === "done" ? "Marked done." : "Skipped.", dept: t.dept, title: t.title };
}
