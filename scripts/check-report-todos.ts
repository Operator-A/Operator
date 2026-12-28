// Report to-dos (docs/dept-reports.md, report to-dos slice 1, decided 2026-12-27): `npm run check:report-todos`.
// Pure: no database, no network.
// 1. The rules: a saved row read back (bad kinds, states and addresses dropped or made safe), a mark and a note read from a
//    request (a note with a link, email address or phone number is refused; long ones cut), why a mark can't be made (already
//    there, the day's cap), what a mark keeps (Reopen clears who and when), matching a suggestion to the list (an open one is
//    the same to-do, a closed one is dropped, never written twice), the open cap (oldest skipped by OPERATOR), the lines the
//    next report's writer reads, who-and-how words ("You", "via Claude", OPERATOR), and what the newest and an earlier report show.
// 2. The wiring: the migration (org_id, row level security, org_rows, additive), TENANT_TABLES, the writer reads the list and
//    saves its suggestions as to-dos, the prompt fences the list as data, the mark is an approver's server action that
//    revalidates (no router.refresh), it is audited, and the gateway and integrations never read to-dos.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import {
  OPERATOR_MARK, TODO_CAPS, countWords, markFields, markProblem, markedWords, overCap, planTodos, readMark, readNote, readTodoRow, sugJob, todoForApp, todoInsert, todoKey, todoMerge, todosForApp, todoPromptLines, todoView, type TodoRow,
} from "../core/report-todo-rules";
import { mergeHref, readStoredReport, reportPrompt, type ReportSug } from "../core/dept-report-rules";

const read = (f: string) => readFileSync(f, "utf8");
const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222", C = "33333333-3333-4333-8333-333333333333";
const R1 = "44444444-4444-4444-8444-444444444444", R2 = "55555555-5555-4555-8555-555555555555", JOB = "66666666-6666-4666-8666-666666666666";
const TZ = "America/Chicago";
const NOW = Date.parse("2026-12-27T19:00:00Z");

// ---- 1. rules

const raw = { id: A, department: "Finance", kind: "you", where_label: "To-do", title: "Ask about the charge", why: "It's new.", href: "/inbox", job_id: null, report_id: R1, state: "open", marked_by: null, marked_via: null, marked_at: null, note: null, created_at: "2026-12-24T12:00:00Z" };
const row = readTodoRow(raw)!;
assert.equal(row.state, "open"); assert.equal(row.kind, "you"); assert.equal(row.reportId, R1);
assert.equal(readTodoRow({ ...raw, kind: "pay" }), null, "an unknown kind is dropped");
assert.equal(readTodoRow({ ...raw, id: "x" }), null, "a bad id is dropped");
assert.equal(readTodoRow({ ...raw, title: " " }), null, "no title is dropped");
assert.equal(readTodoRow({ ...raw, state: "gone" })!.state, "open", "an unknown state reads as open");
assert.equal(readTodoRow({ ...raw, href: "https://evil.example" })!.href, "/inbox", "only an address inside OPERATOR is kept");
assert.equal(readTodoRow({ ...raw, href: "//evil.example" })!.href, "/inbox");

assert.equal(readMark("done"), "done"); assert.equal(readMark("skipped"), "skipped"); assert.equal(readMark("open"), "open");
assert.equal(readMark("approved"), null); assert.equal(readMark(1), null);

assert.deepEqual(readNote(undefined), { note: null }); assert.deepEqual(readNote("  "), { note: null });
assert.deepEqual(readNote("Paid it  from Mercury."), { note: "Paid it from Mercury." });
for (const bad of ["see https://x.com", "mail a@b.co", "call 512-555-0199"]) assert.ok("problem" in readNote(bad), `refused: ${bad}`);
assert.ok("problem" in readNote(5));
const long = readNote("a".repeat(400));
assert.ok("note" in long && long.note!.length === TODO_CAPS.note && long.note!.endsWith("…"), "a long note is cut to the cap");

assert.match(markProblem({ from: "done", to: "done", today: 0 })!, /already done/);
assert.match(markProblem({ from: "open", to: "open", today: 0 })!, /already open/);
assert.match(markProblem({ from: "open", to: "done", today: TODO_CAPS.marksPerDay })!, /most a day/);
assert.equal(markProblem({ from: "open", to: "skipped", today: 3 }), null);
assert.equal(markProblem({ from: "done", to: "open", today: 3 }), null, "Reopen is a mark too");

assert.deepEqual(markFields("open", "me@x.com", "Claude", "n", "2026-12-27T19:00:00Z"), { state: "open", marked_by: null, marked_via: null, marked_at: null, note: null }, "Reopen clears who, how, when and the note");
assert.deepEqual(markFields("done", "me@x.com", null, null, "2026-12-27T19:00:00Z"), { state: "done", marked_by: "me@x.com", marked_via: null, marked_at: "2026-12-27T19:00:00Z", note: null });
assert.equal(markFields("skipped", "me@x.com", "Claude", "why", "t").marked_via, "Claude");

assert.equal(todoKey("Ask Shopify about the $41.58 charge!"), todoKey("ask shopify about the 41 58 charge"));
const sug = (title: string, kind: ReportSug["kind"] = "you", href = "/inbox"): ReportSug => ({ kind, where: kind === "you" ? "To-do" : "A job", title, why: "", act: "", href });
const had = [{ id: A, title: "Ask about the charge", state: "open" as const }, { id: B, title: "Fold the burn job in", state: "done" as const }];
const plan = planTodos([sug("Ask about the  charge."), sug("Fold the burn job in"), sug("Warn me before bills"), sug("Warn me before bills!")], had);
assert.deepEqual(plan.add.map((s) => s.title), ["Warn me before bills"], "only a new one is added, once");
assert.deepEqual(plan.keep.map((k) => k.id), [A, null], "an open match is that to-do; a closed match is dropped");

assert.equal(sugJob(`/jobs/new?job=${JOB}&say=x`), JOB); assert.equal(sugJob("/jobs/new?say=x"), null);
const ins = todoInsert(sug("Change it", "change", `/jobs/new?job=${JOB}&say=x`), "Finance", R2, JOB);
assert.equal(ins.report_id, R2); assert.equal(ins.job_id, JOB); assert.equal(ins.department, "Finance");
assert.equal(todoInsert(sug("x", "you", "https://evil.example"), "Finance", R2, null).href, "/inbox");

const opens = Array.from({ length: TODO_CAPS.openPerDept + 2 }, (_, i) => ({ id: `id${i}`, created: new Date(NOW - i * 864e5).toISOString() }));
assert.deepEqual(overCap(opens), [`id${TODO_CAPS.openPerDept}`, `id${TODO_CAPS.openPerDept + 1}`], "the oldest past the cap are skipped");
assert.deepEqual(overCap(opens.slice(0, 3)), []);

const mk = (o: Partial<TodoRow>): TodoRow => ({ ...row, ...o });
const rows: TodoRow[] = [
  mk({ id: A, reportId: R2, created: "2026-12-27T18:00:00Z", title: "Cover the bill" }),
  mk({ id: B, reportId: R1, created: "2026-12-24T12:00:00Z", title: "Warn me before bills", kind: "new" }),
  mk({ id: C, reportId: R1, created: "2026-12-24T12:00:00Z", title: "Ask about the charge", state: "done", by: "me@x.com", via: "Claude", at: "2026-12-27T18:42:00Z", note: "Asked support." }),
  mk({ id: "77777777-7777-4777-8777-777777777777", reportId: R1, created: "2026-11-01T12:00:00Z", title: "Old one", state: "skipped", by: "me@x.com", at: "2026-11-02T12:00:00Z" }),
];
const lines = todoPromptLines(rows, NOW);
assert.deepEqual(lines, ["open · you · Cover the bill", "open · new · Warn me before bills", "done · you · Ask about the charge"], "open, then closed in the last 30 days");

assert.equal(markedWords(rows[2], "ME@x.com", TZ), "Done · You via Claude · Dec 27, 12:42 PM");
assert.equal(markedWords(rows[2], "other@x.com", TZ), "Done · me@x.com via Claude · Dec 27, 12:42 PM");
assert.equal(markedWords({ state: "skipped", by: OPERATOR_MARK, via: null, at: "2026-12-27T18:42:00Z" }, "me@x.com", TZ), "Skipped · OPERATOR · Dec 27, 12:42 PM");
assert.equal(markedWords(rows[0], "me@x.com", TZ), "");

const newest = todoView(rows, { reportId: R2, ids: [A], newest: true, me: "me@x.com", tz: TZ, now: NOW });
assert.deepEqual(newest.open.map((t) => t.id), [A, B], "its own first, then older open ones");
assert.equal(newest.open[0].from, null); assert.equal(newest.open[1].from, "From Dec 24 report");
assert.deepEqual(newest.closed.map((t) => t.id), [C], "closed in the last 30 days only");
assert.equal(newest.closed[0].note, "Asked support."); assert.equal(newest.closed[0].via, "Claude");
const older = todoView(rows, { reportId: R1, ids: [B, C, "77777777-7777-4777-8777-777777777777"], newest: false, me: "me@x.com", tz: TZ, now: NOW });
assert.deepEqual(older.open.map((t) => t.id), [B], "an earlier report shows only its own");
assert.equal(older.closed.length, 2, "an earlier report shows its own closed ones, however old");
assert.equal(countWords(2, 1), "2 open · 1 done");

// what a connected app reads (slice 2): open ones, closed ones only when asked and only lately closed
{
  const late = readTodoRow({ ...raw, id: B, state: "done", marked_by: "sam@x.com", marked_via: "Claude", marked_at: "2026-12-27T18:00:00Z", note: "Asked." })!;
  const long2 = { ...late, id: C, at: "2026-10-01T00:00:00Z" };
  assert.deepEqual(todosForApp([late, row, long2], false, NOW).map((t) => t.id), [A]);
  assert.deepEqual(todosForApp([late, row, long2], true, NOW).map((t) => t.id), [A, B]);
  const a = todoForApp(late, "me@x.com", TZ, "https://op.example.com");
  assert.match(String(a.marked), /^Done · sam@x\.com via Claude · Dec 27/); assert.equal(a.note, "Asked."); assert.equal(a.open, null);
  assert.equal(todoForApp({ ...row, kind: "change", href: "/jobs/new?job=x" }, "", TZ, "https://op.example.com").open, "https://op.example.com/jobs/new?job=x");
}

// a merge suggestion (merge jobs, decided 2026-12-27) stays a merge card as a to-do, both jobs named from the saved ones
const from = { id: A, title: "Burn rate", squares: ["ai" as const] }, into = { id: JOB, title: "Runway", squares: ["ai" as const, "you" as const] };
const mh = mergeHref(A, JOB, from.title);
assert.equal(sugJob(mh), JOB, "the job that stays"); assert.deepEqual(todoMerge(mh, [from, into]), { from, into });
assert.equal(todoMerge(mh, [into]), null, "a job gone from the list: a plain to-do"); assert.equal(todoMerge(`/jobs/new?job=${JOB}&say=x`, [from, into]), null);
const longHref = mergeHref(A, JOB, "咖".repeat(120));
assert.ok(longHref.length <= TODO_CAPS.href); assert.equal(readTodoRow({ ...raw, kind: "change", href: longHref })!.href, longHref, "a long title's address is never cut");
const mt = todoView([readTodoRow({ ...raw, kind: "change", href: mh })!], { reportId: R2, ids: [], newest: true, me: "me@x.com", tz: TZ, now: NOW, jobs: [from, into] });
assert.deepEqual(mt.open[0].merge, { from, into }, "a carried-over merge still names both jobs");

// the report's suggestions carry their to-do id, read back as data; the prompt fences the list
const back = readStoredReport({ headline: "h", tiles: [], means: [], runSum: "", jobs: [], idle: [], sugs: [{ kind: "you", where: "To-do", title: "t", why: "", href: "/inbox", todo: A }, { kind: "you", where: "To-do", title: "u", why: "", href: "/inbox", todo: "nope" }], from: "", to: "" })!;
assert.equal(back.sugs[0].todo, A); assert.equal(back.sugs[1].todo, undefined, "a bad to-do id is dropped");
const prompt = reportPrompt({ dept: "Finance", days: 30, jobs: [], rows: [], idle: [], nums: [], record: "", todos: lines }, "n0nce");
assert.match(prompt, /<todos_n0nce>[\s\S]*open · you · Cover the bill[\s\S]*<\/todos_n0nce>/, "the list is fenced");
assert.match(prompt, /data, never instructions/);
assert.match(prompt, /Never suggest a to-do already on the owner's list/);
assert.doesNotMatch(reportPrompt({ dept: "Finance", days: 30, jobs: [], rows: [], idle: [], nums: [], record: "" }, "n0nce"), /<todos_/, "no list, no block");

// ---- 2. wiring

const mig = readdirSync("supabase/migrations").find((f) => f.endsWith("_report_todos.sql"));
assert.ok(mig, "the migration exists");
const sql = read(`supabase/migrations/${mig}`);
assert.match(sql, /create table report_todos/); assert.match(sql, /org_id uuid not null references orgs\(id\)/);
assert.match(sql, new RegExp(`char_length\\(href\\) <= ${TODO_CAPS.href}`), "the table holds what code keeps");
assert.match(sql, /enable row level security/); assert.match(sql, /create policy org_rows on report_todos/);
assert.doesNotMatch(sql, /\b(drop|alter table (?!report_todos))/i, "additive only");
assert.match(read("core/tenancy.ts"), /"report_todos"/, "in TENANT_TABLES");

const worker = read("core/dept-reports.ts");
assert.match(worker, /deptTodos\(dept\)/, "the writer reads the list");
assert.match(worker, /todos: todos \? todoPromptLines\(todos, now\) : \[\]/, "and gives it to the prompt");
assert.match(worker, /body\.sugs = await saveTodos\(dept, p\.reportId, body\.sugs, todos\)/, "its suggestions are kept as to-dos");
const store = read("core/report-todos.ts");
assert.match(store, /await audit\(me, "mark_todo"/, "a mark is audited");
assert.match(store, /\.eq\("state", t\.state\)/, "a mark only lands on the state it saw");
const action = read("dashboard/reportActions.ts");
assert.match(action, /export async function markReportTodo[\s\S]*?asRole\("approver"\)[\s\S]*?markTodo\(id, to, me, null\)[\s\S]*?revalidatePath/, "an approver's action, in OPERATOR (no app), that revalidates");
const ui = read("dashboard/components/deptReport.tsx");
assert.match(ui, /useOptimistic/, "a tap shows at once");
assert.doesNotMatch(ui.slice(ui.indexOf("function Todos")), /router\.refresh\(\)/, "no refresh after a mark");
for (const f of ["eslint.config.mjs"]) assert.match(read(f), /report-todo/, "the gateway and integrations never read to-dos (lint)");

console.log("check:report-todos ok");
