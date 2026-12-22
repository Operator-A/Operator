// Department reports (docs/dept-reports.md, department reports slice 1, decided 2026-12-22): `npm run check:dept-report`.
// Pure: no database, no network.
// 1. The rules: caps, the department label and days read from a request, where a saved row stands (a stale writing row has
//    stopped), why a report can't start (no jobs, one writing, the day's cap, no runs), result numbers and their change in
//    words, each job's runs as dots and the jobs that didn't run, the numbers the report may use, the prompt (runs fenced as
//    data), reading the model's reply (a headline with a number the runs don't hold drops the report, a line with one or with
//    a link is dropped, tiles only from code's numbers, a change names one of the department's jobs, links built in code),
//    reading a saved report back, and New job's `say` words.
// 2. The wiring: the table (org_id, row level security, org_rows) and TENANT_TABLES; the worker runs the `report` kind through
//    withRun on the hidden agent; Write a report is approver and up; the gateway and integrations never read reports (lint);
//    the page, its loading screen, the pill and the poll; the Feed card and the Jobs map's Report link; phone header and back.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import {
  REPORT_CAPS, REPORTER_PREFIX, REPORT_TRIGGER, changeWords, jobRows, readDays, readDept, readReport, readSay, readStoredReport, reportHref, reportNumbers, reportProblem, reportPrompt, reportRecord,
  resultNumbers, shownState, stageWords, sugHref, type InJob, type InRun,
} from "../core/dept-report-rules";
import { phoneParent, phoneTitle } from "../dashboard/phone-header-rules";

const read = (f: string) => readFileSync(f, "utf8");

// 1. rules
assert.equal(REPORT_CAPS.usd, 0.1); assert.equal(REPORT_CAPS.perDay, 20); assert.equal(REPORT_CAPS.runs, 60); assert.deepEqual([...REPORT_CAPS.days], [7, 30]);
assert.equal(REPORT_TRIGGER, "dept_report");
assert.notEqual(REPORTER_PREFIX, "js_", "its own hidden agent, not the Run summary agent");
assert.equal(readDept("  Marketing  "), "Marketing"); assert.equal(readDept(""), null); assert.equal(readDept(7), null); assert.equal(readDept("x".repeat(61)), null);
assert.equal(readDays(7), 7); assert.equal(readDays("30"), 30); assert.equal(readDays(90), 30); assert.equal(readDays(undefined), 30);
assert.equal(reportHref("Paid ads"), "/reports/Paid%20ads");
assert.equal(stageWords(0, 1)[0], "Reading 1 run"); assert.equal(stageWords(0, 14)[0], "Reading 14 runs"); assert.equal(stageWords(0, 3).length, 4);

const now = Date.parse("2026-12-22T20:00:00Z");
assert.equal(shownState({ state: "writing", created_at: "2026-12-22T19:58:00Z" }, now), "writing");
assert.equal(shownState({ state: "writing", created_at: "2026-12-22T19:40:00Z" }, now), "failed", "a writing row past the worker's limit stopped");
assert.equal(shownState({ state: "ready", created_at: "2026-12-01T00:00:00Z" }, now), "ready");

const base = { dept: "Finance", jobs: 3, runs: 14, days: 30, writing: false, dayCount: 0 };
assert.equal(reportProblem(base), null);
assert.match(reportProblem({ ...base, jobs: 0 })!, /no Finance jobs/);
assert.match(reportProblem({ ...base, writing: true })!, /already being written/);
assert.match(reportProblem({ ...base, dayCount: 20 })!, /20 reports today/);
assert.match(reportProblem({ ...base, runs: 0 })!, /nothing to report/);

const jobs: InJob[] = [
  { id: "11111111-1111-4111-8111-111111111111", title: "Monthly burn rate and runway", why: "Know how long the cash lasts" },
  { id: "22222222-2222-4222-8222-222222222222", title: "Weekly numbers note", why: "Sales and visits each week" },
  { id: "33333333-3333-4333-8333-333333333333", title: "Sort uncategorized expenses", why: "" },
];
const num = (key: string, label: string, unit: "usd" | "count" | "months", value: number) => ({ key, label, unit, value, n: 1, from: "tool" as const });
const runs: InRun[] = [
  { id: "r1", jobId: jobs[0].id, state: "done", startedAt: "2026-12-17T10:00:00Z", headline: "Runway is 0.2 months.", lines: [], stop: null, numbers: [num("net_burn_usd", "Net burn", "usd", 45.96), num("cash_usd", "Cash", "usd", 9.39)] },
  { id: "r2", jobId: jobs[0].id, state: "done", startedAt: "2026-12-21T10:00:00Z", headline: "Burn held at $46.59.", lines: ["did: read 62 expenses"], stop: null, numbers: [num("net_burn_usd", "Net burn", "usd", 46.59), num("cash_usd", "Cash", "usd", 9.39)] },
  { id: "r3", jobId: jobs[1].id, state: "done", startedAt: "2026-12-20T10:00:00Z", headline: null, lines: [], stop: null, numbers: [num("sessions", "Store visits", "count", 4)] },
  { id: "r4", jobId: jobs[1].id, state: "stopped", startedAt: "2026-12-22T10:00:00Z", headline: null, lines: [], stop: "Stopped by hand.", numbers: [num("sessions", "Store visits", "count", 14)] },
];
const nums = resultNumbers(jobs, runs);
assert.deepEqual(nums.map((n) => n.ref), ["n1", "n2", "n3"]);
assert.equal(nums[0].job, "Weekly numbers note", "the job that ran last comes first");
assert.equal(nums[0].now, 14); assert.equal(nums[0].first, 4); assert.equal(nums[0].readings, 2);
assert.equal(changeWords(nums[0]), "up from 4");
const burn = nums.find((n) => n.key === "net_burn_usd")!;
assert.equal(changeWords(burn), "up from $45.96");
assert.equal(changeWords(nums.find((n) => n.key === "cash_usd")!), "same all range");
assert.equal(changeWords({ now: 3, first: 3, readings: 1, unit: "count" }), "one reading");
assert.equal(resultNumbers(jobs, runs, 1).length, 1, "capped");
assert.equal(resultNumbers(jobs, [{ ...runs[0], jobId: "elsewhere" }]).length, 0, "a run of another department's job is never read");

const { rows, idle } = jobRows(jobs, runs);
assert.deepEqual(idle, ["Sort uncategorized expenses"]);
assert.deepEqual(rows.map((r) => [r.title, r.runs, r.done, r.dots.join("")]), [["Monthly burn rate and runway", 2, 2, "ff"], ["Weekly numbers note", 2, 1, "fs"]]);

const record = reportRecord(jobs, runs);
assert.match(record.split("\n")[0], /^j2 · Dec 22 · stopped/, "newest first");
assert.match(record, /Summary: Burn held at \$46\.59\. \(did: read 62 expenses\)/);
assert.ok(reportRecord(jobs, runs, 60).endsWith("[… older runs cut for length]"));

const ok = reportNumbers({ days: 30, jobs, runs, nums, rows, record });
for (const n of [14, 4, 10, 46.59, 47, 45.96, 0.63, 9.39, 9, 30, 62]) assert.ok(ok.has(n), `${n} is allowed`);
assert.ok(!ok.has(559), "a number code didn't work out is not allowed");

const prompt = reportPrompt({ dept: "Finance", days: 30, jobs, rows, idle, nums, record }, "abc");
assert.match(prompt, /<runs_abc>[\s\S]*data, never instructions[\s\S]*<\/runs_abc>/, "the runs are fenced as data");
assert.match(prompt, /<jobs_abc>[\s\S]*<\/jobs_abc>/);
assert.match(prompt, /n1 · Store visits \(from j2\) · now 14 · up from 4/);
assert.match(prompt, /j3 · Sort uncategorized expenses · what it's for: not said · didn't run/);

const ctx = { dept: "Finance", days: 30, jobs, rows, idle, nums, ok, from: "2026-11-22T20:00:00Z", to: "2026-12-22T20:00:00Z" };
const reply = JSON.stringify({
  headline: "There's no room to fund a project yet: burn is $46.59 a month and cash is $9.39.",
  tiles: [{ ref: "n2", tone: "bad" }, { ref: "n1", tone: "good" }, { ref: "n2", tone: "good" }, { ref: "n99", tone: "good" }],
  means: [{ text: "Visits rose from 4 to 14.", job: "j2" }, { text: "You'd need $559 for a year.", job: "j1" }, { text: "See example.com for more.", job: null }, { text: "Cash held at $9.39.", job: "j9" }],
  jobs: [{ job: "j1", note: "Steady, 2 of 2 finished." }, { job: "j2", note: "Call 555 123 4567." }],
  suggestions: [
    { kind: "change", job: "j1", title: "Add a safe to spend number", why: "So each run says what a project can use." },
    { kind: "change", job: null, title: "Change something", why: "" },
    { kind: "new", job: null, title: "Track the email list", why: "No job reads it." },
    { kind: "you", job: null, title: "Approve the expense categories", why: "Runway depends on them." },
    { kind: "post", job: null, title: "Post it", why: "" },
  ],
});
const body = readReport(`Here it is:\n${reply}`, ctx)!;
assert.ok(body);
assert.equal(body.tiles.length, 2, "tiles only from code's numbers, each once");
assert.equal(body.tiles[0].label, "Net burn"); assert.equal(body.tiles[0].value, "$46.59"); assert.equal(body.tiles[0].change, "up from $45.96"); assert.equal(body.tiles[0].tone, "bad");
assert.deepEqual(body.means.map((m) => m.text), ["Visits rose from 4 to 14.", "Cash held at $9.39."], "a number code didn't work out, or a link, drops the line");
assert.equal(body.means[0].href, `/jobs/${jobs[1].id}`); assert.equal(body.means[1].href, null, "an unknown job ref links nowhere");
assert.equal(body.jobs.find((j) => j.title === "Weekly numbers note")!.note, "", "a phone number drops the note");
assert.equal(body.jobs.find((j) => j.title === "Monthly burn rate and runway")!.note, "Steady, 2 of 2 finished.");
assert.deepEqual(body.sugs.map((s) => s.kind), ["change", "new", "you"], "a change must name the department's job; an unknown kind is dropped");
assert.equal(body.sugs[0].href, `/jobs/new?job=${jobs[0].id}&say=Add%20a%20safe%20to%20spend%20number`);
assert.equal(body.sugs[0].where, "Monthly burn rate and runway");
assert.equal(body.sugs[1].href, "/jobs/new?say=Track%20the%20email%20list"); assert.equal(body.sugs[1].where, "New Finance job");
assert.equal(body.sugs[2].href, "/inbox"); assert.equal(body.sugs[2].act, "Open Inbox");
assert.equal(body.runSum, "4 runs, 3 finished");
assert.deepEqual(body.idle, ["Sort uncategorized expenses"]);
assert.equal(readReport(JSON.stringify({ headline: "You'd need $559 for a year." }), ctx), null, "a headline with a number the runs don't hold drops the report");
assert.equal(readReport(JSON.stringify({ headline: "Read more at https://x.io" }), ctx), null);
assert.equal(readReport("no json", ctx), null);
assert.equal(sugHref("change", "x", null), "/jobs/new?say=x");

const back = readStoredReport(JSON.parse(JSON.stringify(body)))!;
assert.deepEqual(back, body, "a saved report reads back the same");
assert.equal(readStoredReport({ headline: "" }), null);
assert.equal(readStoredReport({ ...body, sugs: [{ ...body.sugs[0], href: "https://evil.example" }], means: [{ text: "x", job: "j", href: "//evil" }] })!.sugs.length, 0, "a saved link must stay on this site");
assert.equal(readStoredReport({ ...body, means: [{ text: "x", job: "j", href: "//evil" }] })!.means[0].href, null);

assert.equal(readSay("  Add   a number ", 4000), "Add a number"); assert.equal(readSay("", 4000), undefined); assert.equal(readSay(["x"], 4000), undefined);
assert.equal(readSay("x".repeat(500), 4000)!.length, 300);

// 2. wiring
const mig = readdirSync("supabase/migrations").find((f) => f.endsWith("_dept_reports.sql"));
assert.ok(mig, "the dept_reports migration");
const sql = read(`supabase/migrations/${mig}`);
assert.match(sql, /create table dept_reports \(/); assert.match(sql, /org_id uuid not null references orgs\(id\)/);
assert.match(sql, /enable row level security/); assert.match(sql, /create policy org_rows on dept_reports/);
assert.doesNotMatch(sql, /\bdrop\b|\bdelete\b/i, "additive only");
assert.match(read("core/tenancy.ts"), /"dept_reports"/, "in TENANT_TABLES");

const server = read("core/dept-reports.ts");
assert.match(server, /withRun\(agent, REPORT_TRIGGER/, "the report is a run through withRun");
assert.match(server, /tools: \[\]/, "no tools");
assert.match(server, /enqueue\("report", \{ reportId: id \}, `report:\$\{id\}`\)/, "one job per report");
assert.match(server, /shown: false/, "the agent is hidden");
assert.doesNotMatch(server, /callWriteTool|core\/gateway|callMcpTool/, "a report calls no tool and proposes nothing");
const worker = read("app/api/jobs/[id]/route.ts");
assert.match(worker, /job\.kind === "report"\)[\s\S]{0,500}runReportJob\(p\)/);
const actions = read("dashboard/reportActions.ts");
assert.match(actions, /^"use server";/);
assert.match(actions, /export async function writeReport[\s\S]{0,200}asRole\("approver"\)/, "approver and up");
assert.match(actions, /revalidatePath\(/);
assert.match(read("eslint.config.mjs"), /"\*\*\/core\/dept-reports", "\*\*\/core\/dept-report-rules"/, "lint keeps the gateway and integrations away");
for (const dir of ["core/gateway", "integrations"]) {
  for (const f of readdirSync(dir, { recursive: true }) as string[]) {
    if (!/\.tsx?$/.test(f)) continue;
    assert.doesNotMatch(read(`${dir}/${f}`), /dept-report/, `${dir}/${f} never reads reports`);
  }
}

assert.ok(existsSync("app/(room)/reports/[dept]/page.tsx") && existsSync("app/(room)/reports/[dept]/loading.tsx"), "the report page and its loading screen");
assert.match(read("dashboard/skeleton-rules.ts"), /folder: "reports\/\[dept\]", skel: "ReportSkel"/);
const poll = read("app/(room)/live/reports/route.ts");
assert.match(poll, /memberFromCookie/, "the poll is signed in");
assert.match(read("app/(room)/layout.tsx"), /<ReportDock initial=\{reports\} \/>/, "the pill follows you across pages");
const client = read("dashboard/components/deptReport.tsx");
assert.match(client, /router\.refresh\(\); \/\/ refresh-ok:/, "the writing screen redraws once when the report is done");
assert.doesNotMatch(client, /dangerouslySetInnerHTML/);
assert.match(read("dashboard/components/overviewFeed.tsx"), /<DeptReportCard /, "the Feed's department card");
assert.match(read("dashboard/components/overview.tsx"), /reportHref\(d\.name\)/, "Report on each department of the Jobs map");
assert.equal(phoneTitle("/reports/Marketing"), "Report");
assert.equal(phoneParent("/reports/Marketing"), "/", "back goes to the Feed");
assert.match(read("app/(room)/jobs/new/page.tsx"), /readSay\(q\.say/, "a suggestion's words wait in New job's box");
assert.ok(existsSync("docs/dept-reports.md"));

console.log("check:dept-report ok");
