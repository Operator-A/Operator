// The Ops check (docs/ops.md, slice 1): what is broken, what is drifting and what is fine, each with one fix; Not now;
// the alert email's timing; and the wiring (Activity, the menu's red dot, the scheduler, reports without a payer).
// Pure: no database, no email. Run: npm run check:ops
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { migration } from "./lib/schema";
import { OPS_RULES, alertEmail, alertsDue, causeOf, hideKeyOf, isHideKey, opsCounts, opsFindings, opsFine, type OpsFacts } from "../core/ops-rules";
import { isDoneKey } from "../dashboard/inbox-rules";
import { activityQ, matchRuns } from "../dashboard/activity-rules";

const now = Date.parse("2026-12-11T12:00:00Z");
const ago = (h: number) => new Date(now - h * 3.6e6).toISOString();
const clear: OpsFacts = {
  now, tz: "UTC",
  agents: [{ id: "kit", name: "Kit", enabled: true, dailyBudgetUsd: 1 }, { id: "nova", name: "Nova", enabled: true, dailyBudgetUsd: 1 }, { id: "ava", name: "Ava", enabled: true, dailyBudgetUsd: 2 }],
  runs: [{ agentId: "kit", status: "ok", error: null, startedAt: ago(2), trigger: "schedule" }],
  failedJobs: [], overdueJobs: { count: 0, oldestDue: null }, paused: [], connections: 4, refused: { count: 0, latest: null },
  orgOn: true, orgSince: ago(100), scheduledChains: 2,
  depts: [{ id: "marketing", name: "Marketing", staffed: true, headAgent: "nova" }], companyAgent: "ava",
  hidden: [], unread: [],
};

// ---- all clear: nothing found, and what was checked says so with its numbers
assert.deepEqual(opsFindings(clear), []);
const fine = opsFine(clear, []);
assert.deepEqual(fine.map((f) => f.k), ["Scheduler", "Sign-ins", "Runs", "Background jobs", "Gateway", "Reports", "Org switch"]);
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

// ---- wiring
const read = (f: string) => readFileSync(f, "utf8");
const src = read("core/ops.ts"), panel = read("dashboard/components/opsCheck.tsx"), page = read("app/(room)/activity/page.tsx");
assert.match(src, /if \(!\(await hasEmail\(\)\)\) return \[\];/, "alerts go only to the org's own owner email");
assert.ok(!/\.(insert|update|upsert|delete)\(/.test(src.replace(/from\("status_alerts"\)\.upsert\(/, "")), "the Ops check writes nothing but its alert timing");
assert.match(read("app/api/dispatch/route.ts"), /sendOpsAlerts\(origin, now\)\.catch/, "the scheduler sends the alerts, and they never stop it");
assert.match(read("app/(room)/layout.tsx"), /import \{ alertCount \} from "@\/core\/ops"/);
assert.ok(/readOps\(\)/.test(page) && /<OpsCheck /.test(page), "Activity opens with the Ops check");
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
assert.ok(existsSync("docs/ops.md"));
const sql = migration("20261209090000_status_alerts.sql"); // check:baseline checks every policy in the public repo
if (sql) assert.match(sql, /create policy org_rows on status_alerts/);

console.log("check:ops ok");
