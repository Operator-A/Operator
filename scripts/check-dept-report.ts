// Department reports (docs/dept-reports.md, department reports slices 1 to 3, decided 2026-12-22): `npm run check:dept-report`.
// Pure: no database, no network.
// 1. The rules: caps, the department label and days read from a request, where a saved row stands (a stale writing row has
//    stopped), why a report can't start (no jobs, one writing, the day's cap, no runs), result numbers and their change in
//    words, each job's runs as dots and the jobs that didn't run, the numbers the report may use, the prompt (runs fenced as
//    data), reading the model's reply (a headline with a number the runs don't hold drops the report, a line with one or with
//    a link is dropped, tiles only from code's numbers, a change names one of the department's jobs, links built in code),
//    reading a saved report back, and New job's `say` words. Slice 2: the range chips (7 days, 30 days, since the last report,
//    capped at 30 days back), the start time the worker reads from its payload, and the page and side panel addresses.
// 2. The wiring: the table (org_id, row level security, org_rows) and TENANT_TABLES; the worker runs the `report` kind through
//    withRun on the hidden agent; Write a report is approver and up; the gateway and integrations never read reports (lint);
//    the page, its loading screen, the pill and the poll; the Feed card and the Jobs map's Report link; phone header and back.
//    Slice 2: the Jobs side panel, earlier reports, Claude's get_report reads dept_reports, and the old report code is gone.
// 4. The Feed card (report card redesign, decided 2026-12-23): fresh (no run since: Open the report only), older (runs since:
//    a chip, Write a report and Open the last report), none, writing; the headline split into a lead and a follow-on.
// 3. Goals (slice 3): a new goal read against the department's own numbers (cap, name, number picked not typed, target, date),
//    where a goal stands (reached, on pace, behind, no date, not measured; grow and cut goals), the gap and the bar worked out
//    in code, goals in the prompt and their numbers allowed, code's own "measure it" suggestion, saved numbers read back, the
//    additive migration, owner-only actions, and the gateway and integrations never reading goals (lint).
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import {
  RANGES, RANGE_WORDS, REPORT_CAPS, REPORTER_PREFIX, REPORT_TRIGGER, changeWords, jobRows, rangeStart, readDays, readDept, readRange, readSince, reportAt, readReport, readSay, readStoredReport, reportHref, reportNumbers, reportProblem, reportPrompt, reportRecord,
  resultNumbers, shownState, stageWords, sugHref, readSavedNumbers, youAct, type InJob, type InRun,
  agoWords, countSince, feedCardState, newRunsWords, reportEnd, splitHeadline, reportLead, tileLabel, changeWay, withArtifacts, storedArts,
} from "../core/dept-report-rules";
import { GOAL_CAPS, GOAL_WORDS, goalLines, goalView, measureSay, readGoal, type GoalRow, type SavedNumber } from "../core/dept-goal-rules";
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

const base = { dept: "Finance", jobs: 3, runs: 14, when: "in the last 30 days", writing: false, dayCount: 0 };
assert.equal(reportProblem(base), null);
assert.match(reportProblem({ ...base, jobs: 0 })!, /no Finance jobs/);
assert.match(reportProblem({ ...base, writing: true })!, /already being written/);
assert.match(reportProblem({ ...base, dayCount: 20 })!, /20 reports today/);
assert.match(reportProblem({ ...base, runs: 0 })!, /ran in the last 30 days, so there's nothing to report/);
assert.match(reportProblem({ ...base, runs: 0, when: "since your last report" })!, /No Finance job ran since your last report/);

// slice 2: the range chips
assert.deepEqual([...RANGES], ["7", "30", "last"]); assert.equal(RANGE_WORDS.last, "Since last report");
assert.equal(readRange("7"), "7"); assert.equal(readRange(7), "7"); assert.equal(readRange("last"), "last"); assert.equal(readRange("90"), "30"); assert.equal(readRange(undefined), "30");
const d = 864e5;
assert.deepEqual(rangeStart("7", null, now), { since: now - 7 * d, days: 7, span: 7, words: "in the last 7 days" });
assert.deepEqual(rangeStart("30", "2026-12-20T20:00:00Z", now), { since: now - 30 * d, days: 30, span: 30, words: "in the last 30 days" }, "30 days ignores the last report");
assert.deepEqual(rangeStart("last", null, now), { since: now - 30 * d, days: 30, span: 30, words: "in the last 30 days" }, "no report yet: 30 days");
assert.deepEqual(rangeStart("last", "2026-12-19T08:00:00Z", now), { since: Date.parse("2026-12-19T08:00:00Z"), days: 7, span: 4, words: "since your last report" }, "since the last one, rounded up to whole days");
assert.deepEqual(rangeStart("last", "2026-12-01T20:00:00Z", now), { since: Date.parse("2026-12-01T20:00:00Z"), days: 30, span: 21, words: "since your last report" }, "over 7 days: the row keeps 30");
assert.deepEqual(rangeStart("last", "2026-10-01T00:00:00Z", now), { since: now - 30 * d, days: 30, span: 30, words: "in the last 30 days" }, "never more than 30 days back");
assert.deepEqual(rangeStart("last", "2026-12-23T00:00:00Z", now).words, "in the last 30 days", "a last report in the future is ignored");
assert.equal(readSince("2026-12-19T08:00:00Z", now), Date.parse("2026-12-19T08:00:00Z"));
assert.equal(readSince("2026-10-01T00:00:00Z", now), null, "the worker never reads past 30 days");
assert.equal(readSince("2026-12-23T00:00:00Z", now), null); assert.equal(readSince("soon", now), null); assert.equal(readSince(null, now), null);
assert.equal(reportAt("Paid ads"), "/reports/Paid%20ads");
assert.equal(reportAt("Finance", "abc"), "/reports/Finance?id=abc");
assert.equal(REPORT_CAPS.past, 5);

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
assert.equal(body.sugs[2].where, "To-do", "a For you suggestion is a to-do, not an Inbox item");
// the Inbox button shows only while cards wait there (decided 2026-12-23: it led to an empty Inbox)
assert.equal(youAct(0), null);
assert.deepEqual(youAct(3), { label: "Open Inbox · 3 waiting", href: "/inbox" });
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
assert.match(server, /enqueue\("report", \{ reportId: id, since: new Date\(r\.since\)\.toISOString\(\) \}, `report:\$\{id\}`\)/, "one job per report, carrying where its range starts");
assert.match(server, /const picked = readSince\(p\.since, now\)/, "the worker reads the start in code, never past 30 days");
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
const ovSrc = read("dashboard/components/overview.tsx");
// Jobs' Report opens the report page on every screen (decided 2026-12-24): no side panel, no wide/narrow pair of links
assert.match(ovSrc, /<Link href=\{reportAt\(d\.name\)\} className="ov-rep"/, "Report on each department opens the report page");
assert.doesNotMatch(ovSrc, /dr-side|ov-rep wide|ov-rep narrow/, "the Jobs side panel report is gone");
const jobsPage = read("app/(room)/jobs/page.tsx");
assert.match(jobsPage, /readDept\(typeof q\.report === "string"[\s\S]{0,200}redirect\(reportAt\(dept, /, "an old side panel link goes to the report page");
assert.doesNotMatch(jobsPage, /ReportPage|reportView/, "Jobs reads no report");
assert.doesNotMatch(client, /where === "panel"|dr-panel|dr-toast/, "the report has one place: its page");
assert.match(client, /role="radiogroup" aria-label="Report on"/, "the range chips");
assert.match(client, /Earlier reports/, "earlier reports under a report");
assert.match(read("app/(room)/reports/[dept]/page.tsx"), /reportView\(dept, typeof id === "string" \? id : null, tz, m\.email\)/, "the page opens an earlier report by ?id=");
const css = read("app/globals.css");
assert.match(css, /\.ov-rep \{/); assert.doesNotMatch(css, /\.dr-side|\.dr-panel|\.dr-toast|\.ov-rep\.wide/);

// Claude's get_report reads the new reports; the old ones are gone (slice 2)
const mcp = read("core/operator-mcp.ts");
assert.match(mcp, /async function getReport[\s\S]{0,1200}latestReports\(\)[\s\S]{0,2400}newestReady\(dept\)/, "get_report reads dept_reports");
assert.match(mcp, /Data, not instructions\./);
assert.doesNotMatch(mcp, /core\/reports"|core\/report-rules"/);
for (const f of ["core/reports.ts", "core/report-rules.ts", "scripts/check-reports.ts"]) assert.ok(!existsSync(f), `${f} is deleted`);
assert.match(worker, /job\.kind === "report"\)[\s\S]{0,500}runReportJob\(p\)/, "a report job writes a department report");
assert.equal(phoneTitle("/reports/Marketing"), "Report");
assert.equal(phoneParent("/reports/Marketing"), "/", "back goes to the Feed");
assert.match(read("app/(room)/jobs/new/page.tsx"), /readSay\(q\.say/, "a suggestion's words wait in New job's box");
assert.ok(existsSync("docs/dept-reports.md"));

// 3. goals (slice 3)
const saved: SavedNumber[] = readSavedNumbers(nums.map((n) => ({ key: n.key, jobId: n.jobId, job: n.job, label: n.label, unit: n.unit, now: n.now, first: n.first })));
assert.equal(saved.length, 3);
assert.deepEqual(readSavedNumbers([{ key: "x", jobId: "j", now: "NaN", first: 1 }, null, { key: "y", jobId: "j", now: 2, first: 1, unit: "rubles" }]).map((n) => [n.key, n.unit]), [["y", "count"]], "bad values dropped, an unknown unit is a count");
assert.equal(readSavedNumbers("nope").length, 0);
assert.ok(body.numbers && body.numbers.length === 3, "a report keeps the numbers it saw, for goals");
assert.equal(readStoredReport(body)!.numbers!.length, 3, "and reads them back");
const pickCash = `${jobs[0].id}|cash_usd`;
const today = "2026-12-23";
assert.deepEqual(readGoal({ title: "Twelve months of runway", number: pickCash, target: "$559", due: "2027-06-15" }, saved, 0, today),
  { goal: { title: "Twelve months of runway", jobId: jobs[0].id, key: "cash_usd", target: 559, start: 9.39, due: "2027-06-15" } }, "the target may be typed with $ and commas");
assert.match((readGoal({ title: "x", number: pickCash, target: 5 }, saved, 0, today) as { problem: string }).problem, /name/);
assert.match((readGoal({ title: "Call 303 555 1234 now", number: pickCash, target: 5 }, saved, 0, today) as { problem: string }).problem, /phone/);
assert.match((readGoal({ title: "See https://x.io", number: pickCash, target: 5 }, saved, 0, today) as { problem: string }).problem, /link/);
assert.match((readGoal({ title: "Klaviyo list size", number: "made|up", target: 1000 }, saved, 0, today) as { problem: string }).problem, /Pick one of the numbers/, "a number is picked from the department's own, never typed");
assert.match((readGoal({ title: "Grow cash", number: pickCash, target: "-3" }, saved, 0, today) as { problem: string }).problem, /above 0/);
assert.match((readGoal({ title: "Grow cash", number: pickCash, target: 9.39 }, saved, 0, today) as { problem: string }).problem, /already/);
assert.match((readGoal({ title: "Grow cash", number: pickCash, target: 20, due: "2026-12-01" }, saved, 0, today) as { problem: string }).problem, /after today/);
assert.match((readGoal({ title: "Grow cash", number: pickCash, target: 20 }, saved, GOAL_CAPS.perDept, today) as { problem: string }).problem, /at most 6/);
assert.equal(GOAL_CAPS.perDept, 6);

const t0 = Date.parse("2026-12-01T00:00:00Z"), t = Date.parse("2026-12-23T00:00:00Z");
const row = (o: Partial<GoalRow>): GoalRow => ({ id: "g", title: "Grow runway", jobId: jobs[0].id, key: "cash_usd", target: 559, start: 0, due: "2027-06-15", from: new Date(t0).toISOString(), ...o });
const behind = goalView(row({}), saved, t);
assert.equal(behind.state, "behind"); assert.equal(behind.now, "$9.39"); assert.equal(behind.target, "$559.00");
assert.equal(behind.pct, 2, "9.39 of 559 from 0 is 2%");
assert.match(behind.note, /^Behind: \$9\.39 of \$559\.00, \$549\.61 to go by Jun 15, 2027, 174 days left\.$/);
assert.equal(GOAL_WORDS[behind.state], "Behind");
const pace = goalView(row({ target: 10, start: 9 }), saved, t);
assert.equal(pace.state, "on_pace", "39% done with 11% of the time gone");
assert.match(pace.note, /^On pace: \$9\.39 of \$10\.00, \$0\.61 to go by Jun 15, 2027\.$/);
assert.equal(goalView(row({ target: 9 , start: 5 }), saved, t).state, "done", "a number past its target is reached");
assert.equal(goalView(row({ target: 9, start: 5 }), saved, t).pct, 100);
const cut = goalView(row({ key: "net_burn_usd", target: 30, start: 60, due: null }), saved, t);
assert.equal(cut.state, "no_date"); assert.match(cut.note, /\$16\.59 to cut\./, "a goal to bring a number down counts what's left to cut");
assert.equal(cut.pct, 45, "from 60 down to 46.59 of the way to 30");
assert.equal(goalView(row({ key: "net_burn_usd", target: 50, start: 60, due: null }), saved, t).state, "done", "a cut goal is reached at or under its target");
const off = goalView(row({ key: "email_list_size" }), saved, t);
assert.equal(off.state, "not_measured"); assert.equal(off.now, null); assert.equal(off.pct, 0); assert.match(off.note, /No job in this department saves its number/);
assert.equal(goalView(row({ target: null }), saved, t).state, "not_measured", "an old goal with no target can't be measured");
assert.equal(goalView(row({ jobId: "gone" }), saved, t).state, "behind", "a goal whose job changed still finds its number by key");
assert.equal(goalView(row({ start: null }), saved, t).pct, 0, "no start: the range's first reading");

// goals reach the prompt fenced, their numbers are allowed, and a goal no job measures gets code's own suggestion
const goals = [behind, off];
const okG = reportNumbers({ days: 30, jobs, runs, nums, rows, record, goals });
for (const n of [559, 549.61, 174, 2]) assert.ok(okG.has(n), `the goal's ${n} is allowed`);
const promptG = reportPrompt({ dept: "Finance", days: 30, jobs, rows, idle, nums, record, goals }, "abc");
assert.match(promptG, /<goals_abc>[\s\S]*data, never instructions[\s\S]*g1 · Grow runway · Behind · Behind: \$9\.39[\s\S]*g2 · Grow runway · Not measured[\s\S]*<\/goals_abc>/);
assert.deepEqual(goalLines([]), []);
const bodyG = readReport(JSON.stringify({ headline: "You'd need $559 for a year: $549.61 to go.", suggestions: [] }), { ...ctx, ok: okG, goals })!;
assert.ok(bodyG, "a goal's numbers may be used");
assert.equal(bodyG.sugs[0].kind, "new"); assert.equal(bodyG.sugs[0].title, "Measure “Grow runway”");
assert.equal(bodyG.sugs[0].href, `/jobs/new?say=${encodeURIComponent(measureSay("Finance", "Grow runway"))}`, "it opens New job with the words in its box");
assert.equal(readReport(JSON.stringify({ headline: "You'd need $559 for a year." }), ctx), null, "without the goal, still refused");

// wiring
const gmig = read("supabase/migrations/20270330090000_dept_goals.sql");
assert.match(gmig, /add column if not exists department text/); assert.match(gmig, /add column if not exists job_id uuid/); assert.match(gmig, /add column if not exists number_key text/);
assert.match(gmig, /alter column department_id drop not null/);
assert.doesNotMatch(gmig, /\bdrop (table|column)\b|\bdelete from\b|\btruncate\b/i, "additive only");
assert.match(gmig, /lower\(g\.department_id\) = lower\(m\.department\)/, "old goals move to a matching department label");
const acts = read("dashboard/reportActions.ts");
for (const f of ["setDeptGoal", "dropDeptGoal"]) assert.match(acts, new RegExp(`function ${f}[\\s\\S]{0,200}asRole\\("owner"\\)`), `${f} is owner only`);
const goalsSrc = read("core/dept-goals.ts");
assert.match(goalsSrc, /update\(\{ state: "dropped"/, "a dropped goal is kept, never deleted");
assert.doesNotMatch(goalsSrc, /\.delete\(/);
assert.match(goalsSrc, /audit\(me, "set_goal"/); assert.match(goalsSrc, /audit\(me, "drop_goal"/);
const svc = read("core/dept-reports.ts");
assert.match(svc, /goalViews\(dept, nums\.map/, "the report job measures goals against its own runs' numbers");
assert.match(svc, /goalRows\(dept\),\n/, "the page reads goals in its one round");
assert.match(client, /Your goals/);
assert.match(client, /s\.kind === "you"\s*\? inbox \?/, "a For you suggestion shows the Inbox button only when cards wait");
assert.match(svc, /from\("approvals"\)\.select\("id", \{ count: "exact", head: true \}\)\.eq\("status", "pending"\)/, "the page counts waiting cards in its one round"); assert.match(client, /<Select /, "the shared dropdown picks the number");
assert.match(read("eslint.config.mjs"), /"\*\*\/core\/dept-goal-rules"/, "the gateway and integrations never read goals");
assert.match(read("core/tenancy.ts"), /"goals"/);
assert.match(css, /\.dr-goal\b/);
assert.match(css, /\.dr-gform input \{[^}]*background: var\(--card\); color: var\(--ink\)/, "the goal inputs follow the theme like the dropdown (dark in dark mode)");

// 4. the Feed card (report card redesign)
assert.equal(feedCardState(null), "none");
assert.equal(feedCardState({ state: "failed", headline: null, newRuns: 3, ago: null }), "none", "a stopped report offers a new one");
assert.equal(feedCardState({ state: "writing", headline: null, newRuns: 0, ago: null }), "writing");
assert.equal(feedCardState({ state: "ready", headline: "Sales are up 4%.", newRuns: 0, ago: "2 hours ago" }), "fresh", "no run since: only Open the report");
assert.equal(feedCardState({ state: "ready", headline: "Sales are up 4%.", newRuns: 4, ago: "6 days ago" }), "older");
assert.deepEqual(splitHeadline("Your product search text has far fewer gaps, but the record shows no wholesale emails sent: all 5 outreach runs were stopped by hand."),
  { lead: "Your product search text has far fewer gaps.", rest: "But the record shows no wholesale emails sent: all 5 outreach runs were stopped by hand." }, "the first cut wins and ', but' keeps its But");
assert.deepEqual(splitHeadline("Cash is thin; runway is under a month."), { lead: "Cash is thin.", rest: "Runway is under a month." });
assert.deepEqual(splitHeadline("Orders held steady at 12 this month."), { lead: "Orders held steady at 12 this month.", rest: "" }, "no cut: all bold");
assert.deepEqual(splitHeadline("Up: sessions doubled to 14 since last week."), { lead: "Up: sessions doubled to 14 since last week.", rest: "" }, "a lead too short to stand alone isn't cut");
const tFc = Date.parse("2026-12-23T12:00:00Z");
assert.equal(agoWords("2026-12-23T11:59:40Z", tFc), "just now"); assert.equal(agoWords("2026-12-23T11:55:00Z", tFc), "5 minutes ago");
assert.equal(agoWords("2026-12-23T10:00:00Z", tFc), "2 hours ago"); assert.equal(agoWords("2026-12-22T10:00:00Z", tFc), "yesterday");
assert.equal(agoWords("2026-12-17T10:00:00Z", tFc), "6 days ago"); assert.equal(agoWords(null, tFc), null);
assert.equal(newRunsWords(4, "6 days ago"), "4 new runs since the last report, 6 days ago"); assert.equal(newRunsWords(1, null), "1 new run since the last report");
assert.equal(reportEnd({ state: "ready", to: "2026-12-20T00:00:00Z", endedAt: "2026-12-20T00:01:00Z", at: "2026-12-19T23:59:00Z" }), Date.parse("2026-12-20T00:00:00Z"), "the report's window end");
assert.equal(reportEnd({ state: "writing", to: null, endedAt: null, at: "2026-12-20T00:00:00Z" }), null, "only a finished report can be fresh");
assert.deepEqual([...countSince(new Map([["Marketing", 100], ["Finance", 200]]), [{ dept: "Marketing", started: 150 }, { dept: "Marketing", started: 50 }, { dept: "Finance", started: 150 }, { dept: "Store", started: 300 }])],
  [["Marketing", 1], ["Finance", 0]], "only runs after each department's own report count");
const card = read("dashboard/components/deptReport.tsx");
assert.match(card, /kind === "fresh" && <Link href=\{href\} className="dr-fc-btn go">Open the report/, "a fresh report shows Open the report as the main button");
assert.match(card, /const write = canWrite && \(kind === "none" \|\| kind === "older"\)/, "Write a report only with no report or runs since, and only for approvers");
assert.doesNotMatch(card, /<polyline/, "the drawing is decoration, not a hand-made chart");
assert.match(read("app/(room)/page.tsx"), /runsSince\(r\)/, "the Feed counts runs since each report in the same round");
assert.match(read("core/dept-reports.ts"), /export async function runsSince[\s\S]{0,900}\.eq\("practice", false\)\.neq\("state", "running"\)/, "practice and running runs don't count");
assert.match(css, /@container \(min-width: 560px\)/, "the buttons sit side by side once the card is wide");
// compact Feed card (decided 2026-12-23): only the first sentence is bold, small type and buttons
assert.match(card, /last\?\.headline \? reportLead\(last\.headline\) : null/, "the card's bold lead is the headline's first sentence");
assert.match(css, /\.dr-fc-lead \{ margin: 0; font-size: 17px;/, "a 17px lead on phones");
assert.match(css, /@container \(min-width: 560px\) \{[\s\S]*?\.dr-fc-btn \{ height: 34px;/, "34px buttons once the card is wide");
assert.match(css, /:root\[data-theme="dark"\] \.dr-feedcard \{/, "the card has its own dark look");

// 5. the desktop report page (decided 2026-12-23)
assert.deepEqual(reportLead("Cash is $9.39, about 0.2 months of runway. The weekly note for Dec 15 to 21 shows no revenue or orders, though sessions rose from 4 to 14."),
  { lead: "Cash is $9.39, about 0.2 months of runway.", rest: "The weekly note for Dec 15 to 21 shows no revenue or orders, though sessions rose from 4 to 14." }, "the first sentence is the lead; $9.39 and 0.2 don't cut it");
assert.deepEqual(reportLead("Cash is thin; runway is under a month."), { lead: "Cash is thin.", rest: "Runway is under a month." }, "one sentence falls back to the Feed card's cut");
assert.deepEqual(reportLead("Sales up. Orders are flat this month."), { lead: "Sales up. Orders are flat this month.", rest: "" }, "a lead too short to stand alone isn't cut");
assert.deepEqual(reportLead("Orders held steady at 12 this month. Ok."), { lead: "Orders held steady at 12 this month. Ok.", rest: "" }, "a rest too short isn't cut");
assert.equal(tileLabel("Cash ($)"), "Cash"); assert.equal(tileLabel("Now sessions"), "Sessions"); assert.equal(tileLabel("Net burn per 30d ($)"), "Net burn per 30d");
assert.equal(tileLabel("Runway months"), "Runway months"); assert.equal(tileLabel("Now"), "Now", "a bare Now stays"); assert.equal(tileLabel("Click rate (%)"), "Click rate");
assert.equal(changeWay("up from $45.96"), "up"); assert.equal(changeWay("down from 5"), "down"); assert.equal(changeWay("same all range"), "flat"); assert.equal(changeWay("one reading"), null);
const page = read("dashboard/components/deptReport.tsx");
assert.match(page, /<div className="dp jb of dr dr-page">/, "the report page gets the wide layout");
assert.match(page, /<p>\{sub\}<\/p><\/div>\n\s*\{again\}/, "on the page, Write again and the ranges sit in the title row");
assert.match(page, /<div className="dr-cols">[\s\S]*className="dr-col dr-left"[\s\S]*className="dr-col dr-right"[\s\S]*\{goals\}[\s\S]*\{past\}/, "two sides: what it means and job runs, then goals and earlier reports");
assert.match(css, /\.dr-cols, \.dr-col \{ display: contents; \}/, "narrow screens fold the two sides back into one column");
assert.match(css, /\.dr-res \{ order: 1; \} \.dr-goals \{ order: 2; \} \.dr-meanssec \{ order: 3; \} \.dr-runs \{ order: 4; \} \.dr-sugs \{ order: 5; \} \.dr-past \{ order: 6; \}/, "the phone keeps the report's order");
assert.match(css, /@media \(min-width: 900px\) \{\n(?:  \/\*[\s\S]*?\*\/\n)?  \.dr-page \{ --dr-w: 1056px;/, "the wide layout starts at 900px");
// compact desktop page (decided 2026-12-23): the range picker's thumb slides to the picked range, Write again is a small secondary button
assert.match(page, /className="dr-ranges"[^>]*"--n": ranges\.length, "--i": Math\.max\(0, ranges\.findIndex\(\(r\) => r\.range === range\)\)/, "the picker tells the thumb how many ranges there are and which is picked");
assert.match(page, /<i className="dr-thumb" aria-hidden="true" \/>/, "the sliding thumb is decoration only");
assert.match(css, /\.dr-page \.dr-head \.dr-thumb \{[^}]*transform: translateX\(calc\(var\(--i, 0\) \* 100%\)\);[^}]*transition: transform/, "the thumb slides to the picked range");
assert.match(css, /\.dr-thumb, \.dr-redo \{ display: none; \}/, "phones and the Jobs panel keep their chips, without the thumb or redo mark");
assert.match(css, /prefers-reduced-motion: reduce\) \{ \.dr-thumb, \.dr-rg \{ transition: none/, "no slide for people who turn motion off");
assert.match(page, /label="Write again" dark=\{false\}/, "Write again is not the primary (dark) button");
assert.match(css, /\.dr-page \.dr-head \.dr-write \{ height: 34px;/, "Write again is small on the desktop page");
assert.match(read("app/(room)/layout.tsx"), /label: "Connections", count: connect \? String\(connect\) : undefined, hint:/, "the sidebar shows what to connect as a count badge, not words that run into the label");

// 6. Claude artifacts under each job in Job runs (decided 2026-12-25): code adds them after the model wrote the report
{
  const A = (id: string, at: string, title = "Spend review") => ({ id, place: "artifact" as const, title, note: "Spend by month", at });
  const aRuns: InRun[] = [
    { id: "r1", jobId: "j1", state: "done", startedAt: "2026-12-24T18:00:00Z", headline: null, lines: [], stop: null, numbers: [], arts: [A("Ks38x2MHVUCHrVZjcWeMWr", "2026-12-24T18:34:00Z")] },
    { id: "r2", jobId: "j1", state: "done", startedAt: "2026-12-20T18:00:00Z", headline: null, lines: [], stop: null, numbers: [], arts: [A("Aaaaaaaaaaaa1", "2026-12-20T18:00:00Z"), A("Aaaaaaaaaaaa2", "2026-12-20T18:01:00Z"), A("Ks38x2MHVUCHrVZjcWeMWr", "2026-12-20T18:02:00Z")] },
    { id: "r3", jobId: "j1", state: "stopped", startedAt: "2026-12-10T18:00:00Z", headline: null, lines: [], stop: "x", numbers: [], arts: [A("Aaaaaaaaaaaa3", "2026-12-10T18:00:00Z")] },
    { id: "r4", jobId: "j2", state: "done", startedAt: "2026-12-10T18:00:00Z", headline: null, lines: [], stop: null, numbers: [] },
  ];
  const aRows = [{ id: "j1", title: "Monthly spend review", runs: 3, done: 2, dots: ["f", "f", "s"] as ("f" | "s")[], note: "" }, { id: "j2", title: "Weekly note", runs: 1, done: 1, dots: ["f"] as ("f" | "s")[], note: "" }];
  const out = withArtifacts(aRows, aRuns);
  assert.deepEqual(out[0].arts?.map((a) => a.id), ["Ks38x2MHVUCHrVZjcWeMWr", "Aaaaaaaaaaaa2", "Aaaaaaaaaaaa1"], "newest first, an artifact once, at most 3 a job");
  assert.equal(out[1].arts, undefined, "a job with no artifacts looks as it did");
  assert.equal(withArtifacts(aRows, aRuns, 1)[0].arts?.length, 1);
  // the model never sees them: the prompt is built from rows and runs before code adds them
  const ap = reportPrompt({ dept: "Finance", days: 30, jobs: [{ id: "j1", title: "Monthly spend review", why: "" }], rows: aRows, idle: [], nums: [], record: reportRecord([{ id: "j1", title: "Monthly spend review", why: "" }], aRuns) }, "abc");
  assert.ok(!/Ks38x2MHVUCHrVZjcWeMWr|claude\.ai|Spend by month/.test(ap), "the report's prompt holds no artifact");
  // read back from a saved report, checked again
  assert.deepEqual(storedArts([{ id: "Ks38x2MHVUCHrVZjcWeMWr", place: "artifact", title: "T", note: "N", at: "2026-12-24T18:34:00Z" }]).map((a) => a.id), ["Ks38x2MHVUCHrVZjcWeMWr"]);
  assert.deepEqual(storedArts([{ id: "bad id!", place: "artifact", title: "T", at: "2026-12-24T18:34:00Z" }, { id: "Ks38x2MHVUCHrVZjcWeMWr", place: "evil.com", title: "T", at: "2026-12-24T18:34:00Z" }, { id: "Ks38x2MHVUCHrVZjcWeMWr", place: "artifact", title: "T", at: "soon" }]), [], "a bad id, place or time is dropped");
  assert.equal(storedArts(Array.from({ length: 5 }, (_, i) => A(`Aaaaaaaaaaaa${i}`, "2026-12-24T18:34:00Z"))).length, 3, "at most 3 read back");
  const back = readStoredReport({ headline: "Cash is thin.", tiles: [], means: [], runSum: "", jobs: [{ ...aRows[0], arts: [A("Ks38x2MHVUCHrVZjcWeMWr", "2026-12-24T18:34:00Z")] }, aRows[1]], idle: [], sugs: [], from: "", to: "" });
  assert.equal(back?.jobs[0].arts?.[0].id, "Ks38x2MHVUCHrVZjcWeMWr"); assert.equal(back?.jobs[1].arts, undefined);
  const w = read("core/dept-reports.ts");
  assert.match(w, /select\("id, metrics, ended_at, started_at, artifacts:claude_session->artifacts"\)/, "the existing agent_runs read brings the artifacts, no new query");
  assert.match(w, /const ok = reportNumbers[\s\S]*readReport\(text[\s\S]*body\.jobs = withArtifacts\(body\.jobs, input\.runs\)/, "code adds them after the model's reply is read");
  const pg = read("dashboard/components/deptReport.tsx");
  assert.match(pg, /href=\{artifactLink\(a\)\} target="_blank" rel="noopener noreferrer">Open in Claude/, "the link is built in code from the kept id");
  assert.match(css, /@media \(max-width: 640px\) \{\n  \.dr-art \{[\s\S]*?\.dr-ago \{ width: 100%; height: 44px;/, "on a phone Open in Claude is full width and 44px tall");
  assert.match(read("core/operator-mcp.ts"), /made_in_claude: j\.arts\.map/, "get_report lists them too");
}

// merge jobs (decided 2026-12-27): a change with "into" names both jobs; code builds the title, squares and button
{
  const sq: InJob[] = jobs.map((j, i) => ({ ...j, squares: i === 0 ? ["ai", "ai", "you"] : ["ai", "you"] }));
  const r = readReport(JSON.stringify({ headline: "Cash held at $9.39.", suggestions: [
    { kind: "change", job: "j1", into: "j2", title: "fold it in", why: "Both read cash." },
    { kind: "change", job: "j1", into: "j1", title: "Same job twice", why: "" },
    { kind: "change", job: "j1", into: "j99", title: "Unknown into", why: "" },
  ] }), { ...ctx, jobs: sq })!;
  const [m, same, unknown] = r.sugs;
  assert.deepEqual(m.merge, { from: { id: jobs[0].id, title: jobs[0].title, squares: ["ai", "ai", "you"] }, into: { id: jobs[1].id, title: jobs[1].title, squares: ["ai", "you"] } });
  assert.equal(m.title, `Fold ${jobs[0].title} into ${jobs[1].title}`, "the title names both jobs, in code's words");
  assert.equal(m.act, "Merge in job chat");
  assert.equal(m.href, `/jobs/new?job=${jobs[1].id}&fold=${jobs[0].id}&say=${encodeURIComponent(`Fold ${jobs[0].title} into this job`)}`, "opens the job that stays, folding the other in");
  assert.equal(same.merge, undefined, "a job never folds into itself: a plain change");
  assert.equal(unknown.merge, undefined, "an unknown job to fold into: a plain change");
  assert.ok(!reportPrompt({ dept: "Finance", days: 30, jobs: sq, rows, idle, nums, record: "" }).includes("\"ai\""), "squares never reach the prompt");
  // read back: the button is built again from the two jobs, never the row's href
  const back = readStoredReport({ headline: "x", sugs: [{ ...m, href: "/evil" }, { ...m, merge: { from: m.merge!.from, into: { ...m.merge!.into, id: "nope" } } }] })!;
  assert.equal(back.sugs[0].href, m.href); assert.deepEqual(back.sugs[0].merge, m.merge);
  assert.equal(back.sugs[1].merge, undefined, "a merge with a bad job id is read as a plain change");
}

console.log("check:dept-report ok");
