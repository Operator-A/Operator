// Activity (docs/activity.md): the Ops check and every run on one page. `npm run check:activity`.
// Pure: the filters, who each run was, day groups and totals, then the files (redirects, the menu, what the page reads).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import type { JobStep } from "../core/jobmap-rules";
import { whoLine } from "../core/run-who-rules";
import { ACTIVITY_HREF, NO_DEPT, STARTS, activityHref, activityQ, byDay, deptLabels, filtered, matchRuns, runTitle, runWhy, totalsLine, whoOf, type RunIn, type WhoJob } from "../dashboard/activity-rules";

const read = (p: string) => readFileSync(p, "utf8");

// ---- filters from the address: a department is a job's label; anything odd is "all"
const labels = ["Marketing", "Ops"];
assert.deepEqual(activityQ({}, labels), { dept: "all", result: "all", start: "all", q: "" });
assert.deepEqual(activityQ({ dept: "Ops", status: "failed", trigger: "job", q: "  receipts " }, labels), { dept: "Ops", result: "failed", start: "job", q: "receipts" });
assert.equal(activityQ({ dept: NO_DEPT }, labels).dept, NO_DEPT, "runs with no department label have their own chip");
assert.deepEqual(activityQ({ dept: "company", status: "running", trigger: "chain" }, labels), { dept: "all", result: "all", start: "all", q: "" }, "old links (company, chain) and unknown values are all");
for (const t of ["cron", "manual", "handoff"]) assert.equal(activityQ({ trigger: t }, labels).start, "all", `the old start ${t} is gone`);
assert.equal(activityQ({ q: "x".repeat(300) }, labels).q.length, 100, "search is cut to 100 characters");
const all = activityQ({}, labels);
assert.equal(activityHref(all), "/activity");
assert.equal(activityHref(all, { dept: "Ops", result: "failed" }), "/activity?dept=Ops&status=failed");
assert.equal(activityHref(activityQ({ dept: "Ops", q: "a b" }, labels), { dept: "all" }), "/activity?q=a+b", "a filter put back to all leaves the address");
assert.ok(!filtered(all) && filtered(activityQ({ trigger: "approval" }, labels)));
assert.deepEqual([...STARTS], ["job", "approval", "other"]);

// ---- who each run was: a job's step by its job and step, a teammate as itself, anything else by name
const step = (key: string, title: string, extra: Record<string, unknown>) => ({ key, title, goesIn: "", comesOut: "", doneWhen: "", waitsOn: [], ...extra }) as unknown as JobStep;
const jobs: WhoJob[] = [
  { id: "j1", title: "Restock list", department: "Ops", steps: [step("a", "Find what runs out soon", { kind: "model", doer: "s_aaa" }), step("b", "Write it", { kind: "model", teammate: "s_mate", doer: "s_mate" }), step("c", "Ask Claude", { kind: "claude", task: "ct_1" })] },
  { id: "j2", title: "Ad check", department: null, steps: [step("a", "Compare captions", { kind: "compare", doer: "s_c1", doerB: "s_c2" })] },
  { id: "j0", title: "Old copy of Restock list", department: "Ops", steps: [step("a", "Old step", { kind: "model", doer: "s_aaa" })] },
];
const who = whoOf(jobs, { s_mate: "Copywriter", jd_1: "Job drafter", s_gone: "Old step name" }, new Set(["s_mate"]));
assert.deepEqual(who("s_aaa"), { name: "Restock list", sub: "Find what runs out soon", jobId: "j1", dept: "Ops" }, "the first job listed wins");
assert.deepEqual(who("s_c2"), { name: "Ad check", sub: "Compare captions", jobId: "j2", dept: null }, "a compare step's second doer is the same step");
assert.equal(who("ct_1").name, "Restock list", "a Claude task step reads as its job");
assert.deepEqual(who("s_mate"), { name: "Copywriter", sub: "Teammate", jobId: null, dept: null }, "a teammate reads as itself");
assert.equal(who("jd_1").name, "Job drafter");
assert.equal(who("s_gone").sub, "A step of a job that was changed", "a doer no saved job names says so");
assert.equal(who("cfo").name, "cfo", "an unknown id falls back to itself");
assert.equal(whoLine(who("s_aaa")), "Restock list · Find what runs out soon");
assert.equal(whoLine(who("s_mate")), "Copywriter");
assert.deepEqual(deptLabels([{ department: "Ops" }, { department: " Marketing " }, { department: null }, { department: "Ops" }]), ["Marketing", "Ops"]);

// ---- matching runs
const run = (id: string, agent: string, status: string, trigger: string, at: string, summary: string | null = null, error: string | null = null, cost = 0.01): RunIn =>
  ({ id, agent_id: agent, status, trigger, started_at: at, summary, error, cost_usd: cost });
const now = Date.parse("2026-11-24T18:00:00Z");
const runs = [
  run("r1", "s_aaa", "failed", "job", "2026-11-24T15:10:00Z", null, "Gmail sign-in expired"),
  run("r2", "jd_1", "ok", "job_chat", "2026-11-24T14:00:00Z", "Drafted a job"),
  run("r3", "s_c1", "ok", "job", "2026-11-23T22:15:00Z", "Found 6 shops"),
  run("r4", "s_aaa", "skipped", "job", "2026-11-23T20:00:00Z", null, null, 0),
  run("r5", "s_c2", "ok", "approval", "2026-11-20T20:00:00Z", "Applied a tag"),
];
const ids2 = (q: Parameters<typeof matchRuns>[1]) => matchRuns(runs, q, who).map((r) => r.id);
assert.deepEqual(ids2(all), ["r1", "r2", "r3", "r4", "r5"]);
assert.deepEqual(ids2({ ...all, dept: "Ops" }), ["r1", "r4"]);
assert.deepEqual(ids2({ ...all, dept: NO_DEPT }), ["r2", "r3", "r5"]);
assert.deepEqual(ids2({ ...all, start: "job" }), ["r1", "r3", "r4"]);
assert.deepEqual(ids2({ ...all, start: "other" }), ["r2"]);
assert.deepEqual(ids2({ ...all, result: "ok", start: "approval" }), ["r5"]);
assert.deepEqual(ids2({ ...all, q: "GMAIL" }), ["r1"], "search reads errors too, any case");
assert.deepEqual(ids2({ ...all, q: "restock" }), ["r1", "r4"], "search reads the job's name");

// ---- a run's title and Trigger line
assert.equal(runTitle("job"), "Job step");
assert.equal(runTitle("nope"), "Other");
assert.equal(runWhy("chat", "hello"), "A message in a chat: “hello”");
assert.equal(runWhy("weird"), "weird");

// ---- day groups (Chicago) and the totals line
assert.deepEqual(byDay(runs, "America/Chicago", now).map((g) => [g.day, g.runs.map((r) => r.id)]), [["Today", ["r1", "r2"]], ["Yesterday", ["r3", "r4"]], ["Fri, Nov 20", ["r5"]]]);
assert.equal(totalsLine(runs), "5 runs · 3 OK · 1 failed · 1 skipped");
assert.equal(totalsLine([runs[1]]), "1 run · 1 OK · 0 failed · 0 skipped");

// ---- files
const page = read("app/(room)/activity/page.tsx"), layout = read("app/(room)/layout.tsx");
assert.equal(ACTIVITY_HREF, "/activity");
// the month-long redirects went 2026-12-24 (department pages slice 13): old /runs, /status and /approvals links now 404
for (const p of ["app/(room)/runs/page.tsx", "app/(room)/status/page.tsx", "app/(room)/approvals/page.tsx"]) assert.ok(!existsSync(p), `${p} is gone`);
assert.ok(existsSync("app/(room)/runs/[id]/page.tsx"), "a run's replay stays at /runs/<id>");
assert.ok(!existsSync("dashboard/components/RunTable.tsx"), "the Runs table is gone");
for (const bit of ["readOpsOnce()", "<OpsCheck ", "getRunWho()", "matchRuns(roster.runs, q, runWho.who)", "byDay(", "`/runs/${r.id}`", "runWho.depts"])
  assert.ok(page.includes(bit), `Activity reads and shows: ${bit}`);
for (const gone of ["recentEvents(", 'id="live-events"', "roster.byId", "deptOfAgents", "roster.chart", '"Company"'])
  assert.ok(!page.includes(gone), `Activity no longer has ${gone} (decided 2026-12-15)`);
assert.ok(!existsSync("app/(room)/settings/schedule"), "Settings > Schedule moved into General");
const replay = read("app/(room)/runs/[id]/page.tsx");
assert.ok(/runTitle\(run\.trigger\)/.test(replay) && /runWhy\(run\.trigger, asked\)/.test(replay), "a run's replay names its start from one list");
assert.ok(!/getFloor\(\)/.test(page), "Activity reads only its pieces, not the whole floor (card 304)");
assert.ok(/label: "Activity", dot: broken/.test(layout) && /alertCount\(\)/.test(layout), "Activity in the menu carries a red dot while something is broken");
assert.ok(!/label: "Runs"|label="Status"|href="\/status"/.test(layout), "Runs and Status left the menu");
const opsRules = read("core/ops-rules.ts");
assert.ok(!/href: "\/(runs|status)/.test(opsRules), "what the Ops check lists opens Activity, never the old pages");
assert.ok(!/healthWord|act-health/.test(page + read("dashboard/activity-rules.ts") + read("app/globals.css")), "the old health strip is gone");

console.log("check:activity ok");
