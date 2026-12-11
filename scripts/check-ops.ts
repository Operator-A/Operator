// The Ops check (docs/ops.md, slices 1-3): what is broken, what is drifting and what is fine, each with one fix; Not now;
// the alert email's timing; and the wiring (Activity, the menu's red dot, the scheduler, reports without a payer).
// Pure: no database, no email. Run: npm run check:ops
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { migration } from "./lib/schema";
import { OPS_RULES, alertEmail, alertsDue, causeOf, hideKeyOf, isHideKey, opsCounts, opsFindings, opsFine, spendOf, unusedCandidates, type OpsFacts } from "../core/ops-rules";
import { spendColumns } from "../core/chart-rules";
import { isDoneKey } from "../dashboard/inbox-rules";
import { activityQ, matchRuns } from "../dashboard/activity-rules";

const now = Date.parse("2026-12-11T12:00:00Z");
const ago = (h: number) => new Date(now - h * 3.6e6).toISOString();
const clear: OpsFacts = {
  now, tz: "UTC",
  agents: [{ id: "kit", name: "Kit", enabled: true, dailyBudgetUsd: 1, started: true, createdAt: "2026-09-01T00:00:00Z" }, { id: "nova", name: "Nova", enabled: true, dailyBudgetUsd: 1, started: true, createdAt: "2026-09-01T00:00:00Z" }, { id: "ava", name: "Ava", enabled: true, dailyBudgetUsd: 2, started: true, createdAt: "2026-09-01T00:00:00Z" }],
  runs: [{ agentId: "kit", status: "ok", error: null, startedAt: ago(2), trigger: "schedule" }],
  failedJobs: [], overdueJobs: { count: 0, oldestDue: null }, paused: [], connections: 4, refused: { count: 0, latest: null },
  orgOn: true, orgSince: ago(100), scheduledChains: 2,
  depts: [{ id: "marketing", name: "Marketing", staffed: true, headAgent: "nova" }], companyAgent: "ava",
  hidden: [], unread: [],
};

// ---- all clear: nothing found, and what was checked says so with its numbers
assert.deepEqual(opsFindings(clear), []);
const fine = opsFine(clear, []);
assert.deepEqual(fine.map((f) => f.k), ["Scheduler", "Sign-ins", "Runs", "Background jobs", "Gateway", "Reports", "Org switch", "Daily budgets"]);
assert.equal(fine.find((f) => f.k === "Sign-ins")?.v, "4 of 4 working");
assert.equal(fine.find((f) => f.k === "Runs")?.v, "1 in 14 days, 0 failed");
// a table that couldn't be read is never counted as fine
assert.deepEqual(opsFine({ ...clear, unread: ["jobs", "runs", "approvals", "connections"] }, []).map((f) => f.k), ["Reports", "Org switch"]);

// ---- reports nobody on duty writes: one row per department plus the company report, fixed by putting the head on duty
const noPayer: OpsFacts = { ...clear, agents: clear.agents.map((a) => (a.id === "kit" ? a : { ...a, enabled: false })) };
const rp = opsFindings(noPayer);
assert.deepEqual(rp.map((x) => x.key), ["report:marketing", "co_report"]);
assert.equal(rp[0].fix.kind, "duty");
if (rp[0].fix.kind === "duty") {
  assert.deepEqual([rp[0].fix.agentId, rp[0].fix.on, rp[0].fix.label], ["nova", true, "Put Nova on duty"]);
  assert.deepEqual(rp[0].fix.confirm.rows.map((r) => r.k), ["Seat", "Daily budget", "Starts"]);
  assert.equal(rp[0].fix.confirm.rows[1].v, "$1.00");
}
// the company seat on duty pays for every report; an empty department has nothing to report; no head links to its seat
assert.deepEqual(opsFindings({ ...noPayer, agents: noPayer.agents.map((a) => (a.id === "ava" ? { ...a, enabled: true } : a)) }), []);
assert.deepEqual(opsFindings({ ...noPayer, depts: [{ id: "marketing", name: "Marketing", staffed: false, headAgent: "nova" }] }).map((x) => x.key), []);
const noHead = opsFindings({ ...noPayer, depts: [{ id: "ops", name: "Ops", staffed: true, headAgent: null }], companyAgent: null });
assert.deepEqual(noHead.map((x) => [x.key, x.fix.kind]), [["report:ops", "link"], ["co_report", "link"]]);
assert.equal(noHead[0].fix.kind === "link" && noHead[0].fix.href, "/dept/ops?tab=agents");
// a retired head can't go on duty: the fix is to seat another
const retired = opsFindings({ ...noPayer, agents: noPayer.agents.map((a) => (a.id === "nova" ? { ...a, retired: true } : a)) });
assert.deepEqual([retired[0].fix.kind, retired[0].fix.label], ["link", "Seat a head"]);
// before the org chart migration, or with the org off, no report rows (the switch row says why)
assert.deepEqual(opsFindings({ ...noPayer, depts: null }), []);
assert.deepEqual(opsFindings({ ...noPayer, orgOn: false }).map((x) => x.key), ["org_off"]);

// ---- the org switch, paused sign-ins, late jobs
const off = opsFindings({ ...clear, orgOn: false, orgSince: "2026-12-06T10:00:00Z" });
assert.equal(off[0].why, "The org switch is off since Dec 6, so 2 scheduled chains don’t start.");
assert.match(opsFindings({ ...clear, tz: "America/Los_Angeles", orgOn: false, orgSince: "2026-12-06T03:00:00Z" })[0].why, /since Dec 5,/, "dates are the business's own");
assert.deepEqual(opsFindings({ ...noPayer, orgOn: null }).map((x) => x.key), ["report:marketing", "co_report"], "an unreadable switch hides nothing");
assert.equal(off[0].fix.kind === "link" && off[0].fix.href, "/settings/schedule");
assert.deepEqual(opsFindings({ ...clear, orgOn: false, scheduledChains: 0 }), [], "off with nothing scheduled is not broken");
const paused = opsFindings({ ...clear, paused: [{ id: "klaviyo", name: "Klaviyo", why: "its sign-in stopped working", custom: false }, { id: "c_ab12cd34", name: "Stock log", why: null, custom: true }] });
assert.deepEqual(paused.map((x) => [x.key, x.fix.label]), [["paused:klaviyo", "Sign in again"], ["paused:c_ab12cd34", "Open it"]]);
assert.match(paused[1].why, /accept the change/);
const late = opsFindings({ ...clear, overdueJobs: { count: 2, oldestDue: ago(1) } });
assert.match(late[0].why, /due 60 minutes ago/);
// Not now on late jobs sticks while the minutes move on, and comes back when the count changes
assert.deepEqual(opsFindings({ ...clear, now: now + 6e5, overdueJobs: { count: 2, oldestDue: ago(1) }, hidden: [late[0].hideKey] }), []);
assert.equal(opsFindings({ ...clear, overdueJobs: { count: 3, oldestDue: ago(1) }, hidden: [late[0].hideKey] }).length, 1);

// ---- failed jobs group by kind and cause: 11 report failures with one reason are one row
const reportFail = (d: string, h: number) => ({ kind: "report", outcome: `${d}: not written. A report is paid by the department head or the company seat, and neither is an agent on duty.`, failedAt: ago(h) });
const jobs = opsFindings({ ...clear, failedJobs: [reportFail("Dec 10", 2), reportFail("Dec 9", 26), reportFail("Dec 8", 50), { kind: "handoff", outcome: "Timed out after 1800 s", failedAt: ago(3) }] });
assert.deepEqual(jobs.map((x) => [x.title, x.level]), [["A daily report failed 3 times", "fix"], ["A hand-off failed", "look"]], "one failure is worth a look, the same one again is a fix");
assert.match(jobs[0].why, /^Same cause each time since Dec 9: “/);
assert.equal(causeOf("Dec 10: not written. The rest."), causeOf("Nov 2: not written. Other."), "dates and digits don't split a cause");
assert.equal(causeOf('Agent "abc" failed for 0b5e6a3c-1111-2222-3333-444455556666.'), "agent # failed for #.");
assert.notEqual(causeOf("Notion's page isn't shared."), causeOf("Notion's database isn't shared."), "apostrophes aren't quotes");

// ---- runs: 3 in a row is a fix with Take off duty; the same cause twice is a fix; single failures fold into one look
const fail = (agentId: string, error: string, h: number) => ({ agentId, status: "failed", error, startedAt: ago(h), trigger: "schedule" });
const runs: OpsFacts = { ...clear, runs: [
  fail("kit", "No result from the Claude session in 24 hours.", 1), fail("kit", "No result from the Claude session in 24 hours.", 25), fail("kit", "No result from the Claude session in 24 hours.", 49),
  fail("nova", "Model returned 400: invalid thinking signature.", 2), fail("nova", "Model returned 400: invalid thinking signature.", 30), { agentId: "nova", status: "ok", error: null, startedAt: ago(40), trigger: "schedule" },
  fail("ava", "Resend: domain is not verified.", 5), fail("ava", "GitHub refused the push.", 6), { agentId: "ava", status: "ok", error: null, startedAt: ago(7), trigger: "manual" },
  fail("ava", "Too old to count.", 24 * 5), fail("nova", "A try, not a real run.", 3),
] };
runs.runs[runs.runs.length - 1].trigger = "preview";
const rf = opsFindings(runs);
assert.deepEqual(rf.map((x) => [x.key.replace(/^(runs:[a-z0-9_]+?)_[0-9a-z]{1,6}$/, "$1_#"), x.level]), [["row:kit", "fix"], ["runs:nova_#", "fix"], ["failed_runs", "look"]]);
assert.equal(rf[0].fix.label, "Check the routine", "a Claude routine that never answered opens the agent");
assert.equal(rf[0].fix2?.kind === "duty" && rf[0].fix2.on, false, "the second fix takes it off duty");
assert.equal(rf[1].fix.label, "See the runs");
// See the runs opens that agent's failed runs on Activity
const href = new URL(rf[1].fix.kind === "link" ? rf[1].fix.href : "", "https://x");
const shown = matchRuns(runs.runs.map((x, i) => ({ id: `r${i}`, agent_id: x.agentId, trigger: x.trigger, status: x.status, started_at: x.startedAt, summary: null, error: x.error, cost_usd: 0 })), activityQ(Object.fromEntries(href.searchParams), []), {});
assert.ok(shown.length >= 2 && shown.every((x) => x.agent_id === "nova" && x.status === "failed"));
// an agent taken off duty stops showing as a fix (its own Take off duty doesn't make a new alert)
assert.deepEqual(opsFindings({ ...runs, agents: runs.agents.map((a) => (a.id === "kit" || a.id === "nova" ? { ...a, enabled: false } : a)) }).map((x) => x.key), ["failed_runs"]);
// outside text never offers a link or an address
const linky = opsFindings({ ...clear, runs: [fail("kit", "Sign-in failed: go to https://evil.example/login or mail help@evil.example now.", 1)] });
assert.ok(!/https?:|evil\.example|@/.test(linky[0].why), linky[0].why);
assert.equal(rf[2].title, "2 runs failed in the last 3 days");
assert.match(opsFindings({ ...clear, runs: [fail("kit", "Gmail: token has been revoked.", 1), fail("kit", "Gmail: token has been revoked.", 2)] })[0].fix.label, /Sign in again/);
assert.deepEqual(opsCounts(rf), { fix: 2, look: 1 });
assert.ok(!opsFine(runs, rf).some((f) => f.k === "Runs"), "runs aren't fine while a run row shows");

// ---- every key fits status_alerts' check, every hide key fits the Inbox's Done keys, and Not now hides until it changes
const all = [...rp, ...noHead, ...off, ...paused, ...jobs, ...rf, ...opsFindings({ ...clear, refused: { count: 1, latest: "Over the cap" }, unread: ["runs"] })];
for (const x of all) {
  assert.match(x.key, /^[a-z][a-z0-9_]{1,30}(:[a-z0-9_]{1,40})?$/, `${x.key} fits status_alerts`);
  assert.ok(isHideKey(x.hideKey) && isDoneKey(x.hideKey), `${x.hideKey} fits inbox_done`);
  assert.ok(x.why.length <= 400 && x.title.length <= 120);
}
assert.ok(!isHideKey("brief:x|1") && !isHideKey("ops:Bad|1"));
const hidden = opsFindings({ ...runs, hidden: [rf[0].hideKey] });
assert.ok(!hidden.some((x) => x.key === "row:kit"), "Not now hides it");
const changed = opsFindings({ ...runs, hidden: [hideKeyOf({ ...rf[1], why: "older words" })] });
assert.ok(changed.some((x) => x.key === rf[1].key), "it comes back once what it says changes");

// ---- alerts: Fix-now rows only, once, then at most once a day
const due = alertsDue(rf, {}, now);
assert.deepEqual(due.map((x) => x.level), ["fix", "fix"]);
assert.deepEqual(alertsDue(rf, { [rf[0].key]: ago(2), [rf[1].key]: ago(OPS_RULES.REALERT_HOURS + 1) }, now).map((x) => x.key), [rf[1].key]);
const m = alertEmail([{ ...rf[0], title: "<b>Kit</b> & co" }], "https://app.example");
assert.equal(m.subject, "Ops check: <b>Kit</b> & co");
assert.match(m.html, /&lt;b&gt;Kit&lt;\/b&gt; &amp; co/);
assert.match(m.text, /Fix: check the routine\./);
assert.match(m.text, /https:\/\/app\.example\/activity#ops/);
assert.equal(alertEmail(due, "https://a.b").subject, "Ops check: 2 things to fix");

// ---- slice 2: runs that never finished (past their own time limit, one row per agent, opening the latest)
const keys = (f: OpsFacts) => opsFindings(f).map((x) => x.key);
const stuckF: OpsFacts = { ...clear, runs: [...clear.runs, { id: "r9", agentId: "kit", status: "running", error: null, startedAt: ago(1), trigger: "manual" }] };
const st = opsFindings(stuckF).find((x) => x.key === "stuck:kit");
assert.ok(st && st.level === "fix" && st.fix.kind === "link" && st.fix.href === "/runs/r9", "a quick run past 6 minutes is stuck and links to itself");
assert.ok(!keys({ ...clear, runs: [{ id: "r9", agentId: "kit", status: "running", error: null, startedAt: ago(0.25), trigger: "manual", hops: 2 }] }).includes("stuck:kit"), "a long run gets its own longer limit");
assert.ok(!keys({ ...clear, runs: [{ id: "r9", agentId: "kit", status: "running", error: null, startedAt: ago(24 * 8), trigger: "manual" }] }).includes("stuck:kit"), "a week-old run is history, not news");
assert.ok(!keys({ ...clear, runs: [{ id: "r9", agentId: "kit", status: "running", error: null, startedAt: ago(1), trigger: "preview" }] }).includes("stuck:kit"), "tries don't count");

// ---- spend: month buckets in the business's own time zone, the pace row and the per-run cost row
const spRows = [
  { agentId: "kit", cents: 300, at: "2026-11-15T12:00:00Z" },
  { agentId: "kit", cents: 1200, at: "2026-12-10T12:00:00Z" },
  { agentId: "nova", cents: 100, at: "2026-12-01T03:00:00Z" }, // still Nov 30 in Los Angeles
];
const spUtc = spendOf(spRows, now, "UTC"), spLa = spendOf(spRows, now, "America/Los_Angeles");
assert.deepEqual([spUtc.monthCents, spUtc.lastMonthCents, spUtc.monthWord, spUtc.lastMonthWord, spUtc.dayOfMonth, spUtc.daysInMonth], [1300, 300, "December", "November", 11, 31]);
assert.deepEqual([spLa.monthCents, spLa.lastMonthCents, spLa.byAgent.nova], [1200, 400, undefined]);
assert.equal(spUtc.days.length, 30);
assert.equal(spUtc.days.at(-2)?.cents, 1200);
assert.equal(spendOf([], Date.parse("2027-01-05T12:00:00Z"), "UTC").lastMonthWord, "December", "January looks back at December");
// $13 by day 11 of 31 is on pace for ~$37 against $3 last month: worth a look, naming the biggest spender
const pace = opsFindings({ ...clear, spend: spUtc }).find((x) => x.key === "pace");
assert.ok(pace && pace.level === "look" && /on pace for \$37/.test(pace.why) && /Kit is \$12\.00 of it/.test(pace.why));
assert.equal(pace.fix.kind === "link" && pace.fix.href, "/activity?q=kit");
// small amounts never trip it (under $5 more than last month), and a first month has nothing to compare
assert.ok(!keys({ ...clear, spend: { ...spUtc, monthCents: 200, lastMonthCents: 100 } }).includes("pace"));
assert.ok(!keys({ ...clear, spend: { ...spUtc, lastMonthCents: 0 } }).includes("pace"));
assert.ok(opsFine({ ...clear, spend: { ...spUtc, lastMonthCents: 1300 } }, []).some((x) => x.k === "Spend"));
assert.equal(spUtc.lastMonthStart, "2026-11-01");
assert.ok(!keys({ ...clear, spend: { ...spUtc, dayOfMonth: 2 } }).includes("pace"), "not before the 3rd: one day is the whole month");
assert.ok(!keys({ ...clear, agents: clear.agents.map((a) => ({ ...a, createdAt: "2026-11-20T00:00:00Z" })), spend: spUtc }).includes("pace"), "a business that started mid-month has no full month to compare");
const cost = (h: number, usd: number) => ({ agentId: "kit", status: "ok" as const, error: null, startedAt: ago(h), trigger: "schedule", costUsd: usd });
const dear = opsFindings({ ...clear, runs: [cost(5, 0.3), cost(30, 0.3), cost(24 * 10, 0.05), cost(24 * 12, 0.05), cost(24 * 15, 0.05)] }).find((x) => x.key === "run_cost:kit");
assert.ok(dear && dear.title === "Kit’s runs cost 6 times more" && /\$0\.30 a run this week, up from \$0\.05/.test(dear.why));
assert.ok(!keys({ ...clear, runs: [cost(5, 0.3), cost(24 * 10, 0.05), cost(24 * 12, 0.05), cost(24 * 15, 0.05)] }).includes("run_cost:kit"), "one dear run is not a trend");
assert.ok(!keys({ ...clear, runsFrom: now - 10 * 864e5, runs: [cost(5, 0.3), cost(30, 0.3), cost(24 * 10, 0.05), cost(24 * 12, 0.05), cost(24 * 15, 0.05)] }).includes("run_cost:kit"), "no baseline from a cut list");
assert.ok(!keys({ ...clear, runs: [cost(5, 0.04), cost(30, 0.04), cost(24 * 10, 0.01), cost(24 * 12, 0.01), cost(24 * 15, 0.01)] }).includes("run_cost:kit"), "pennies are not worth a look");

// ---- department budgets: a look at 80% with a week left, a fix once used up
const bud = (spentCents: number) => ({ ...clear, spend: spUtc, budgets: [{ id: "marketing", name: "Marketing", budgetUsd: 10, spentCents }] });
const near = opsFindings(bud(850)).find((x) => x.key === "dept_budget:marketing");
assert.ok(near && near.level === "look" && near.title === "Marketing has used 85% of its budget" && near.fix.kind === "link" && near.fix.href === "/dept/marketing/settings");
assert.equal(opsFindings(bud(1000)).find((x) => x.key === "dept_budget:marketing")?.level, "fix");
assert.ok(!keys(bud(700)).includes("dept_budget:marketing"));
assert.ok(!keys({ ...bud(850), spend: { ...spUtc, dayOfMonth: 28 } }).includes("dept_budget:marketing"), "80% near the month's end is on track");
assert.equal(opsFine(bud(100), []).find((x) => x.k === "Budgets")?.v, "no department near its budget");

// ---- stopped by its daily budget on 3 of the last 7 days
const stop = (h: number) => ({ agentId: "kit", status: "skipped" as const, error: null, startedAt: ago(h), trigger: "schedule", summary: "Daily budget of $1.00 reached" });
const stops = opsFindings({ ...clear, runs: [stop(2), stop(3), stop(26), stop(50)] }).find((x) => x.key === "budget_stops:kit");
assert.ok(stops && stops.title === "Kit hit its daily budget on 3 of the last 7 days" && stops.fix.kind === "link" && stops.fix.href === "/agents/kit?change=runs");
assert.ok(!keys({ ...clear, runs: [stop(2), stop(3), stop(26)] }).includes("budget_stops:kit"), "two days is not often");
// a daily budget resets at midnight UTC: in Los Angeles, 5 PM and 9 AM the next morning are one budget day
const la = (iso: string) => ({ ...stop(0), startedAt: iso });
assert.ok(!keys({ ...clear, tz: "America/Los_Angeles", runs: [la("2026-12-10T01:00:00Z"), la("2026-12-10T17:00:00Z"), la("2026-12-09T01:00:00Z")] }).includes("budget_stops:kit"));
assert.ok(!opsFine({ ...clear, runs: [stop(2), stop(26), stop(50)] }, opsFindings({ ...clear, runs: [stop(2), stop(26), stop(50)] })).some((x) => x.k === "Daily budgets"));

// ---- on duty with nothing to do: one row for all of them, one confirm, every id
const idleF: OpsFacts = { ...clear, agents: clear.agents.map((a) => (a.id === "kit" ? a : { ...a, started: false, createdAt: ago(24 * 30) })), runs: [...clear.runs, { agentId: "nova", status: "ok", error: null, startedAt: ago(24 * 20), trigger: "manual" }] };
const idle = opsFindings(idleF).find((x) => x.key === "idle");
assert.ok(idle && idle.level === "look" && idle.title === "2 agents on duty with nothing to do");
if (idle?.fix.kind === "duty") {
  assert.deepEqual([idle.fix.on, idle.fix.agentIds, idle.fix.confirm.go], [false, ["nova", "ava"], "Take 2 off duty"]);
  assert.deepEqual(idle.fix.confirm.rows, [{ k: "Nova", v: "Last ran Nov 21" }, { k: "Ava", v: "No run in 14 days" }]);
} else assert.fail("idle is fixed by taking them off duty");
assert.ok(!keys({ ...idleF, unread: ["chains"] }).includes("idle"), "without the chains nothing is said about what starts an agent");
assert.ok(!keys({ ...idleF, runsFrom: now - 5 * 864e5 }).includes("idle"), "a run list cut at 5 days can't say who hasn't run in 14");
assert.ok(keys({ ...idleF, runsFrom: now - 20 * 864e5 }).includes("idle"));
assert.ok(!keys({ ...idleF, agents: idleF.agents.map((a) => ({ ...a, createdAt: ago(24) })) }).includes("idle"), "a new agent isn't idle yet");
assert.ok(!keys({ ...idleF, runs: [...idleF.runs, { agentId: "nova", status: "ok", error: null, startedAt: ago(24), trigger: "manual" }, { agentId: "ava", status: "ok", error: null, startedAt: ago(24), trigger: "manual" }] }).includes("idle"), "a manual run in 14 days counts as work");

// ---- scheduled chains that were due and didn't start; goals that stopped updating (only while the org is on)
const sched = { ...clear, schedules: [{ key: "morning", name: "Morning report", due: 2, fired: 0, lastDue: Date.parse("2026-12-11T08:00:00Z") }, { key: "weekly", name: "Weekly", due: 1, fired: 1, lastDue: null }] };
const silent = opsFindings(sched).find((x) => x.key === "silent:morning");
assert.ok(silent && /due 2 times in the last 48 hours, last on Dec 11/.test(silent.why) && silent.fix.kind === "link" && silent.fix.href === "/settings/schedule#chains");
assert.ok(!keys(sched).includes("silent:weekly"));
assert.ok(!keys({ ...sched, orgOn: false }).some((k) => k.startsWith("silent:")), "the switch row covers an org that is off");
assert.ok(opsFine({ ...sched, schedules: [sched.schedules[1]] }, []).some((x) => x.k === "Schedules"));
const goalF = { ...clear, goals: [{ id: "g1", title: "Email signups", deptId: "marketing", lastDay: "2026-12-06", createdAt: ago(24 * 20) }, { id: "g2", title: "Fresh", deptId: "marketing", lastDay: "2026-12-10", createdAt: ago(24 * 20) }, { id: "g3", title: "New", deptId: "marketing", lastDay: null, createdAt: ago(24) }] };
const goal = opsFindings(goalF).find((x) => x.key === "goal:g1");
assert.ok(goal && goal.title === "Email signups stopped updating" && /since Dec 6/.test(goal.why) && goal.fix.kind === "link" && goal.fix.href === "/dept/marketing?tab=goals");
assert.deepEqual(keys(goalF).filter((k) => k.startsWith("goal:")), ["goal:g1"], "a fresh reading or a new goal is fine");
assert.match(opsFindings({ ...clear, goals: [{ ...goalF.goals[0], lastDay: null }] })[0].why, /No reading in 30 days or more/, "an old goal with no recent reading isn't called new");
// every slice 2 key fits the alert table's key shape (fix rows are saved there)
for (const k of ["stuck:kit", "dept_budget:marketing", "budget_stops:kit", "run_cost:kit", "silent:morning", "goal:g1", "pace", "idle"]) assert.match(k, /^[a-z][a-z0-9_]{1,30}(:[a-z0-9_]{1,40})?$/);

// ---- the Spend card's chart: grey days, the last week amber when the pace is flagged, the 30-day average line
const cv = spendColumns(spUtc.days, { hot: true, dayWord: (d) => d.slice(5) });
assert.equal(cv.cols.length, 30);
assert.deepEqual([cv.cols[0].parts[0].cls, cv.cols[29].parts[0].cls, cv.cols[22].parts[0].cls, cv.cols[23].parts[0].cls], ["ok", "hot", "ok", "hot"]);
assert.equal(cv.refs[0]?.word, "$0.53 a day");
assert.equal(cv.xTicks.length, 2);
assert.ok(spendColumns(spUtc.days, { hot: false, dayWord: (d) => d }).cols.every((c) => c.parts[0].cls === "ok"));
assert.deepEqual(spendColumns(spUtc.days.map((d) => ({ ...d, cents: 0 })), { hot: false, dayWord: (d) => d }).refs, [], "no line for a month with no spend");

// ---- slice 3: upkeep. Approvals expiring unanswered (3 in a week), suggestions about to expire, the Handbook, unused connections
const ap = (count: number) => opsFindings({ ...clear, expiredApprovals: { count, hours: 72 } }).find((x) => x.key === "approvals_expired");
assert.ok(ap(3) && ap(3)!.level === "look" && ap(3)!.title === "3 approvals expired unanswered this week" && /within 72 hours/.test(ap(3)!.why) && /Inbox is the bottleneck/.test(ap(3)!.why));
const apFix = ap(3)!.fix;
assert.equal(apFix.kind === "link" && apFix.href, "/inbox");
assert.equal(ap(2), undefined, "two in a week is not a pattern");
assert.equal(opsFine({ ...clear, expiredApprovals: { count: 2, hours: 72 } }, []).find((x) => x.k === "Approvals")?.v, "2 cards expired this week");
const ex = opsFindings({ ...clear, expiring: { lessons: 1, skills: 2 } });
assert.deepEqual(ex.filter((x) => x.key.endsWith("_expiring")).map((x) => [x.key, x.title, x.fix.kind === "link" && x.fix.href]), [["lessons_expiring", "1 lesson expires in 2 days", "/inbox?show=learned"], ["skills_expiring", "2 skill suggestions expire in 2 days", "/skills"]]);
assert.ok(opsFine({ ...clear, expiring: { lessons: 0, skills: 0 } }, []).some((x) => x.k === "Suggestions"));
const hb = opsFindings({ ...clear, handbookStale: { count: 2, days: 120 } }).find((x) => x.key === "handbook_stale");
assert.ok(hb && hb.title === "2 Handbook pages to recheck" && /the oldest 120/.test(hb.why) && hb.fix.kind === "link" && hb.fix.href === "/handbook#waiting");
assert.ok(opsFine({ ...clear, handbookStale: { count: 0, days: 0 } }, []).some((x) => x.k === "Handbook"));
const un = opsFindings({ ...clear, unused: [{ id: "mailchimp", name: "Mailchimp" }, { id: "hubspot", name: "HubSpot" }] }).find((x) => x.key === "unused");
assert.ok(un && un.title === "2 connections aren’t used" && /Mailchimp, HubSpot/.test(un.why) && un.fix.kind === "link" && un.fix.href === "/connections");
assert.equal(opsFindings({ ...clear, unused: [{ id: "woo", name: "WooCommerce" }] }).find((x) => x.key === "unused")?.title, "WooCommerce isn’t used");
assert.ok(opsFine({ ...clear, unused: [], connChecked: 3 }, []).some((x) => x.k === "Connections"));
// the unused check only asks about old, unpaused connections nobody reads another way, with tools a run's steps would show
const old = "2026-10-01T00:00:00Z", conn = (id: string, o: Partial<{ paused_at: string; connected_at: string }> = {}) => ({ id, paused_at: o.paused_at ?? null, connected_at: o.connected_at ?? old });
const toolsOf = (id: string) => (id === "notion" || id === "mercury_write" ? null : ["x"]);
assert.deepEqual(unusedCandidates([conn("mailchimp"), conn("hubspot", { paused_at: old }), conn("woo", { connected_at: ago(24) }), conn("shopify"), conn("mercury"), conn("github"), conn("notion"), conn("mercury_write"), conn("stripe"), conn("meta"), conn("c_e53b071f")], now, { toolsOf, actedOn: new Set(["stripe"]), named: '[["c_e53b071f"],[{"type":"event","source":"meta"}]]' }), ["mailchimp"],
  "paused, new, read by code every day, report-only, no tools to see, used by a card, named by a goal or an event chain: none is asked about");
assert.ok(!opsFine({ ...clear, unused: [], connChecked: 0 }, []).some((x) => x.k === "Connections"), "nothing checked, nothing said");
// before slice 3's reads (the light read), none of these rows or lines appear
assert.ok(!opsFine(clear, []).some((x) => ["Approvals", "Suggestions", "Handbook", "Connections"].includes(x.k)));

// ---- wiring
const read = (f: string) => readFileSync(f, "utf8");
const src = read("core/ops.ts"), panel = read("dashboard/components/opsCheck.tsx"), page = read("app/(room)/activity/page.tsx");
assert.match(src, /if \(!\(await hasEmail\(\)\)\) return \[\];/, "alerts go only to the org's own owner email");
assert.ok(!/\.(insert|update|upsert|delete)\(/.test(src.replace(/from\("status_alerts"\)\.upsert\(/, "")), "the Ops check writes nothing but its alert timing");
assert.match(read("app/api/dispatch/route.ts"), /sendOpsAlerts\(origin, now\)\.catch/, "the scheduler sends the alerts, and they never stop it");
assert.match(read("app/(room)/layout.tsx"), /import \{ alertCount \} from "@\/core\/ops"/);
assert.ok(/readOpsOnce\(\)/.test(page) && /<OpsCheck /.test(page), "Activity opens with the Ops check");
assert.ok(/setEnabled\(f\.agentId, f\.on\)/.test(panel) && /hideOpsRow\(row\.hideKey, row\.title\)/.test(panel), "fixes use the agent page's duty action; Not now has its own action");
assert.ok(/f\.on \? owner : approver/.test(panel) && /\{owner && <button/.test(panel) && /owner=\{atLeast\(me\.role, "owner"\)\}/.test(page), "each member sees only what their role can do");
const hideAct = read("dashboard/opsActions.ts");
assert.ok(/asRole\("owner"\)/.test(hideAct) && /isHideKey\(key\)/.test(hideAct) && /revalidatePath\("\/activity"\)/.test(hideAct), "Not now is the owner's (it also stops the owner's email), takes only ops keys, redraws only Activity");
assert.match(read("dashboard/inbox.ts"), /\.not\("card_key", "like", "ops:%"\)/, "Not now rows stay out of the Inbox's done list");
assert.ok(/<Modal /.test(panel) && !/router\.refresh/.test(panel), "a duty fix asks first; no refresh after an action");
assert.ok(!existsSync("core/status.ts") && !existsSync("core/status-rules.ts") && !existsSync("scripts/check-status.ts"), "Status is replaced, not kept beside it");
assert.ok(/"check:ops"/.test(read("package.json")) && !/"check:status"/.test(read("package.json")));
assert.ok(!/healthWord/.test(read("dashboard/activity-rules.ts")));
const reports = read("core/reports.ts");
assert.ok(!/not written\|skipped\|failed/.test(reports) && (reports.match(/\/ \(skipped\|failed\)\\\./g) ?? []).length === 2, "a report with no payer doesn't fail its job each day");
assert.equal((reports.match(/noPayer: out\.some/g) ?? []).length, 2);
assert.equal((read("dashboard/actions.ts").match(/ok: res\.ok && !res\.noPayer/g) ?? []).length, 2, "Write it now still says a report with no payer wasn't written");
// slice 2 wiring: one shared read per request, the Spend card, the Today line, the Inbox's Fix-now notes, the old FYIs gone
const inboxSrc = read("dashboard/inbox.ts"), needsSrc = read("dashboard/needs.ts"), card = read("dashboard/components/spendCard.tsx");
assert.ok(/export const readOpsOnce = cache\(/.test(src) && /readOpsOnce\(\)/.test(read("app/(room)/page.tsx")), "Activity and Today's line read once per request");
assert.ok(/<SpendCard /.test(page) && /<ColumnChart /.test(card) && /spendColumns\(/.test(card), "the Spend card draws with the chart library");
assert.ok(/about: "ops"/.test(inboxSrc) && /level !== "fix"\) continue/.test(inboxSrc), "each Fix-now row is an Inbox FYI");
assert.ok(/<OpsLine /.test(read("app/(room)/page.tsx")) && /Ops check: /.test(read("dashboard/components/inboxStrip.tsx")), "Today carries the Ops check line");
assert.ok(!/run_failed|run_stuck|"budget"/.test(needsSrc) && !/run_failed|run_stuck/.test(read("dashboard/inbox-rules.ts")), "the old run and budget FYIs are gone");
assert.ok(!existsSync("dashboard/seen.ts") && !/MarkSeen/.test(read("dashboard/components/client.tsx")), "the seen cookie only cleared those FYIs, so it went with them");
assert.ok(/asRole\("approver"\)/.test(hideAct.slice(hideAct.indexOf("offDutyMany"))) && /agentIds\.length > 1/.test(panel), "taking many off duty is an approver's, like one");
assert.ok(/usage_ledger/.test(src) && /chain_fires/.test(src) && /goal_readings/.test(src));
assert.ok(/\.eq\("kind", "run"\)/.test(src) && /async function paged\(/.test(src) && !/\.limit\(50000\)|\.limit\(2000\)/.test(src), "the ledger and runs are paged past the API's row cap, run rows only");
assert.ok(/readOps\(now, \{ light: true \}\)/.test(src.slice(src.indexOf("sendOpsAlerts"))) && /readOpsLight\(\)/.test(inboxSrc), "alerts and Inbox cards use the light read (no spend, so a used-up department isn't emailed twice: core/runs.ts already does)");
assert.ok(/loadCrew\(\)\.then\(loadFlow\)/.test(src) && /flowSince/.test(src), "chains as the scheduler reads them; a chain saved after its due time isn't silent");
assert.ok(/<Suspense fallback=\{null\}><TodayOps \/><\/Suspense>/.test(read("app/(room)/page.tsx")), "Today's Ops line streams on its own");
assert.ok(/\.in\("id", known\)/.test(hideAct) && /getRoster\(\)/.test(hideAct), "many off duty at once is one update, only for agents in the crew");
// slice 3 wiring: the light read skips upkeep; unused counts only old, unpaused connections, by their own tools; Claude can ask
assert.ok(/light \? null : db\(\)\.from\("approvals"\)/.test(src) && /eq\("reject_reason", "stale"\)/.test(src), "expired cards are the gateway's stale ones");
assert.ok(/unusedCandidates\(conns, now/.test(src) && /serverOfAction/.test(src) && /tool\.like\.h_\$\{id\}__\*/.test(src) && /\.limit\(1\)/.test(src), "candidates come from the pure rule; hosted tools count; each look stops at the first step");
for (const what of ["approvals", "agent_memory", "skill_suggestions", "handbook_sections", "agent_actions", "mcp_custom_servers"]) assert.match(src, new RegExp(`light \\? [^\n]{0,40}db\\(\\)\\.from\\("${what}"\\)`), `the light read skips ${what}`);
const mcpSrc = read("core/operator-mcp.ts");
assert.ok(/async function getOpsCheck[\s\S]{0,800}answerText\(body, `\$\{origin\}\/activity#ops`\)/.test(mcpSrc) && /quoted_text:/.test(mcpSrc), "get_ops_check answers through answerText (scrubbed), labels quoted words as data");
assert.ok(/staleSections\(hbRows, now\)/.test(src), "Handbook pages past Still true? use the Handbook's own rule");
const mcpRules = read("core/operator-mcp-rules.ts");
assert.match(mcpRules, /name: "get_ops_check", title: "Ops check", kind: "read", min: "viewer"/, "your Claude can read the Ops check, never fix through it");
assert.match(read("core/operator-mcp.ts"), /case "get_ops_check": return getOpsCheck\(origin\);/);
assert.match(read("CLAUDE.md"), /Ops check \(`docs\/ops\.md`\)/, "a hard-rule line says what the Ops check may do");
assert.ok(existsSync("docs/ops.md"));
const sql = migration("20261209090000_status_alerts.sql"); // check:baseline checks every policy in the public repo
if (sql) assert.match(sql, /create policy org_rows on status_alerts/);

console.log("check:ops ok");
