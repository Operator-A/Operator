// Checks projects that start from a number (docs/projects.md, decided 2026-12-11, slice 1): the number step's refusals (a
// number from the list, an aim, a target that moves it, a date not past and inside the month for a monthly number, a value
// code read), the name, Done when and pace code writes, where the number stands each morning (reached, on pace, behind
// after a quarter of the time, missed, the date passed, not read) and what that does to the light, a stored metric read
// back safely, how many steps Start project starts, and the wiring: the migration (metric, project_readings with org_id,
// row level security, org_rows), the table in TENANT_TABLES, the daily reading beside the goals' with no model, the page
// owner only with asRole first, the start value read again on the server, the old New project panel and its ?new
// addresses gone, and the docs and the hard rule.
// Run: npm run check:project-metric
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  checkMetric, cleanNumber, dirOf, flowLines, metricDoneWhen, metricPace, metricState, metricTitle, monthEnd, numberLight, optimizeAim, readMetric, startDue, startTargetFor, startsAtOnce,
  type MetricPick, type ProjectMetric,
} from "../core/project-metric-rules";
import { healthOf, PROJECT_CAPS } from "../core/project-rules";

const read = (f: string) => readFileSync(f, "utf8");
const orders: MetricPick = { key: "orders_month", label: "Orders this month", unit: "count", shape: "month", from: "Shopify", server: "shopify" };
const list: MetricPick = { key: "email_list_size", label: "Email list size", unit: "count", shape: "floor", from: "Klaviyo", server: "klaviyo" };
const cpa: MetricPick = { key: "n_meta_cpa", label: "Cost per purchase", unit: "usd", shape: "ceiling", from: "Meta Ads", server: "meta" };
const today = "2026-12-11";

// ---- small rules
assert.equal(cleanNumber("$1,200"), 1200); assert.equal(cleanNumber(""), null); assert.equal(cleanNumber("abc"), null);
assert.equal(optimizeAim("ceiling"), "down"); assert.equal(optimizeAim("month"), "up"); assert.equal(optimizeAim("floor"), "up");
assert.equal(monthEnd("2026-12-11"), "2026-12-31"); assert.equal(monthEnd("2027-02-03"), "2027-02-28");
assert.equal(startDue(today, true), "2026-12-31"); assert.equal(startDue(today, false), "2026-12-25");
assert.equal(startTargetFor("count", 212, "up"), 254); assert.equal(startTargetFor("count", 2, "up"), 3, "at least one more");
assert.equal(startTargetFor("usd", 18.4, "down"), 14.72); assert.equal(startTargetFor("count", null, "up"), null);

// ---- the number step's refusals
const ok = (r: ReturnType<typeof checkMetric>) => { assert.ok("ok" in r, JSON.stringify(r)); return (r as { ok: ProjectMetric }).ok; };
const no = (r: ReturnType<typeof checkMetric>, re: RegExp) => { assert.ok("refuse" in r, "should refuse"); assert.match((r as { refuse: string }).refuse, re); };
no(checkMetric({ key: "orders_month", aim: "reach", target: "300" }, null, 212, today, "2026-12-20"), /Pick a number/);
no(checkMetric({ key: "other", aim: "reach", target: "300" }, orders, 212, today, "2026-12-20"), /Pick a number/, );
no(checkMetric({ key: "orders_month", aim: "sideways", target: "300" }, orders, 212, today, "2026-12-20"), /Hit a number or Push it up/);
no(checkMetric({ key: "orders_month", aim: "reach", target: "300" }, orders, 212, today, ""), /date to get there by/);
no(checkMetric({ key: "orders_month", aim: "reach", target: "300" }, orders, 212, today, "2026-02-31"), /isn’t a day/);
no(checkMetric({ key: "orders_month", aim: "reach", target: "300" }, orders, 212, today, "2026-12-10"), /already passed/);
no(checkMetric({ key: "orders_month", aim: "reach", target: "300" }, orders, 212, today, "2027-01-05"), /starts again each month/);
no(checkMetric({ key: "orders_month", aim: "reach", target: "300" }, orders, null, today, "2026-12-20"), /couldn’t read orders this month/);
no(checkMetric({ key: "orders_month", aim: "reach", target: "" }, orders, 212, today, "2026-12-20"), /number to reach/);
no(checkMetric({ key: "orders_month", aim: "reach", target: "-4" }, orders, 212, today, "2026-12-20"), /number to reach/);
no(checkMetric({ key: "orders_month", aim: "reach", target: "212" }, orders, 212, today, "2026-12-20"), /already 212/);
const m1 = ok(checkMetric({ key: "orders_month", aim: "reach", target: "300" }, orders, 212, today, "2026-12-20"));
assert.deepEqual(m1, { key: "orders_month", label: "Orders this month", unit: "count", from: "Shopify", server: "shopify", aim: "reach", target: 300, start: 212, startDay: today, month: true });
const m2 = ok(checkMetric({ key: "email_list_size", aim: "up", target: "999" }, list, 4310, today, "2027-01-15"));
assert.equal(m2.aim, "up"); assert.equal(m2.target, null, "push it up keeps no target"); assert.equal(m2.month, false, "a list isn't monthly, so the date may pass the month");
const m3 = ok(checkMetric({ key: "n_meta_cpa", aim: "up", target: "" }, cpa, 18.4, today, "2026-12-20"));
assert.equal(m3.aim, "down", "a cost is pushed down whatever the client sent");
const m4 = ok(checkMetric({ key: "n_meta_cpa", aim: "reach", target: "$14" }, cpa, 18.4, today, "2026-12-20"));
assert.equal(dirOf(m4), -1); assert.equal(dirOf(m1), 1); assert.equal(dirOf(m3), -1);

// ---- words code writes
assert.equal(metricTitle(m1, "2026-12-20"), "Orders this month to 300 by Dec 20");
assert.equal(metricTitle(m2, "2027-01-15"), "Push email list size up by Jan 15");
assert.equal(metricTitle(m3, "2026-12-20"), "Bring cost per purchase down by Dec 20");
assert.equal(metricTitle(m4, "2026-12-20"), "Cost per purchase to $14.00 or less by Dec 20");
assert.ok(metricTitle({ ...m1, label: "A very long number name that goes on and on and on forever" }, "2026-12-20").length <= PROJECT_CAPS.titleChars, "the name fits the column");
assert.equal(metricDoneWhen(m1, "2026-12-20"), "Orders this month is at 300 or more by Dec 20, as code reads it from Shopify.");
assert.equal(metricDoneWhen(m4, "2026-12-20"), "Cost per purchase is at $14.00 or less by Dec 20, as code reads it from Meta Ads.");
assert.equal(metricDoneWhen(m2, "2027-01-15"), "Email list size as high as it goes by Jan 15, from 4,310 on Dec 11, as code reads it from Klaviyo.");
assert.equal(metricPace(m1, today, "2026-12-20"), "88 more in 9 days, about 10 a day. Lately it’s been 19 a day.", "the monthly rate is what it made each day so far");
assert.equal(metricPace(m4, today, "2026-12-20"), "$4.40 lower in 9 days, about $0.49 a day.");
assert.equal(metricPace(m2, today, "2027-01-15"), "Measured as the rise from 4,310.");
assert.equal(metricPace(m3, today, "2026-12-20"), "Measured as the drop from $18.40.");

// ---- where it stands, and the light
assert.equal(metricState(m1, null, today, "2026-12-20").status, "unread");
assert.equal(metricState(m1, 300, "2026-12-15", "2026-12-20").status, "reached");
assert.equal(metricState(m1, 305, "2026-12-25", "2026-12-20").status, "reached", "reached stays reached after the date");
assert.equal(metricState(m1, 280, "2026-12-21", "2026-12-20").status, "missed");
assert.equal(metricState(m1, 213, "2026-12-12", "2026-12-20").status, "on", "behind only counts once a quarter of the time is gone");
const b = metricState(m1, 220, "2026-12-17", "2026-12-20");
assert.equal(b.status, "behind"); assert.equal(b.pct, 9); assert.match(b.why ?? "", /^Behind: 220 of 300, 9% of the way with 67% of the time used\.$/);
assert.equal(metricState(m1, 280, "2026-12-17", "2026-12-20").status, "on");
assert.equal(metricState(m4, 14, "2026-12-15", "2026-12-20").status, "reached", "a falling target is reached at or under it");
assert.equal(metricState(m4, 19, "2026-12-21", "2026-12-20").status, "missed");
assert.equal(metricState(m2, 4300, "2026-12-30", "2027-01-15").status, "behind", "pushed up but it went down");
assert.equal(metricState(m2, 4400, "2026-12-30", "2027-01-15").line, "4,400, up 90 since Dec 11");
assert.equal(metricState(m2, 4400, "2027-01-16", "2027-01-15").status, "ended");
assert.equal(metricState(m3, 17, "2026-12-18", "2026-12-20").status, "on", "a cost going down is on pace");
assert.equal(numberLight(metricState(m1, 280, "2026-12-21", "2026-12-20"))?.light, "off");
assert.equal(numberLight(b)?.light, "risk");
assert.equal(numberLight(metricState(m1, 300, "2026-12-15", "2026-12-20"))?.light, "on");
assert.equal(numberLight(metricState(m1, 280, "2026-12-17", "2026-12-20")), null, "on pace leaves the light to the tasks");
const facts = { state: "active", due_on: "2026-12-20", created_at: "2026-12-11T10:00:00Z", budget_usd: 5, spent_usd: 0, fail_streak: 0 };
const now = Date.parse("2026-12-17T12:00:00Z");
assert.equal(healthOf(facts, [], "2026-12-17", now, null, numberLight(b)).light, "risk", "behind pace is At risk");
assert.equal(healthOf(facts, [], "2026-12-21", now, null, numberLight(metricState(m1, 280, "2026-12-21", "2026-12-20"))).light, "off", "a missed number is Off track");
assert.equal(healthOf({ ...facts, spent_usd: 5 }, [], "2026-12-17", now, null, numberLight(b)).why, "The budget is spent. Raise it to start more tasks.", "a worse task reason comes first");
assert.equal(healthOf({ ...facts, state: "paused" }, [], "2026-12-17", now, null, numberLight(b)).light, "paused");
assert.match(healthOf(facts, [], "2026-12-15", now, null, numberLight(metricState(m1, 301, "2026-12-15", "2026-12-20"))).why, /^Reached:/);

// ---- a stored metric
assert.deepEqual(readMetric(JSON.parse(JSON.stringify(m1))), m1);
assert.equal(readMetric(null), null); assert.equal(readMetric([]), null);
assert.equal(readMetric({ ...m1, aim: "sideways" }), null); assert.equal(readMetric({ ...m1, target: null }), null, "reach needs a target");
assert.equal(readMetric({ ...m1, startDay: "2026-13-01" }), null); assert.equal(readMetric({ ...m2, target: 5 })?.target, null, "up keeps no target");

// ---- Start project
assert.equal(startsAtOnce("ask", 4), PROJECT_CAPS.doing); assert.equal(startsAtOnce("ask", 2), 2); assert.equal(startsAtOnce("watch", 4), 0); assert.equal(startsAtOnce("ask", 0), 0);
assert.equal(flowLines("ask", "Nova", 4)[0].what, "Steps 1 to 3 start, 3 at a time. The rest wait in To do.");
assert.equal(flowLines("ask", "Nova", 1)[0].what, "Step 1 starts.");
assert.equal(flowLines("watch", "Nova", 4)[0].what, "All steps wait in To do.");
assert.match(flowLines("ask", "Nova", 4)[1].what, /Nova sees it and plans next steps; you tap Go/);
assert.equal(flowLines("ask", "Nova", 4)[3].what, "Is its own approval card, at that agent’s Can do level.");

// ---- wiring
const mig = read("supabase/migrations/20270222090000_project_metric.sql");
assert.match(mig, /alter table projects add column if not exists metric jsonb/);
assert.match(mig, /create table project_readings \([\s\S]*org_id uuid not null references orgs\(id\)[\s\S]*project_id uuid not null references projects\(id\) on delete cascade/);
assert.match(mig, /alter table project_readings enable row level security;/); assert.match(mig, /create policy org_rows on project_readings/);
assert.match(read("core/tenancy.ts"), /"project_readings"/, "the table is in TENANT_TABLES");
const store = read("core/projects.ts");
assert.match(store, /export async function saveProjectReadings[\s\S]*?readMeasures\(/, "the number is read in code, the same reads as goals");
assert.match(store, /noMetricCol\(p0\.error\) \?/, "before the migration, projects are read without the column");
assert.match(read("core/goal-readings.ts"), /saveProjectReadings\(day, now\)[\s\S]*?if \(!active\.length\)/, "project numbers are read even when there are no goals");
const rules = read("core/project-metric-rules.ts");
assert.ok(!/server-only|from "@\/core\/db"|integrations\//.test(rules), "the rules are pure");
const actions = read("dashboard/projectActions.ts");
assert.match(actions, /export async function numberNow\(key: string\): Promise<\{[^}]*\}> \{\n  const \{ no \} = await asRole\("owner"\);/, "a live read is owner only, asRole first");
assert.match(actions, /export async function newProject\(input: NewProjectInput\): Promise<Result> \{\n  const \{ me, no \} = await asRole\("owner"\);/, "Start project is owner only, asRole first");
assert.match(actions, /const read = pick \? \(await readMeasures\(\[pick\.key\]\)\)/, "the start value is read again on the server, never taken from the page");
assert.match(actions, /startsAtOnce\(mode, steps\.length\)[\s\S]*?if \(n && controlsOn\(\)\)[\s\S]*?startTask\(t\.id/, "Ask me starts the first steps through startTask, only with real runs on");
assert.ok(!/mode: "go"|mode === "go"/.test(actions.slice(actions.indexOf("export async function newProject"), actions.indexOf("/** Add a task"))), "a new project never starts at Go");
const page = read("app/projects/new/page.tsx");
assert.match(page, /if \(!atLeast\(me\.role, "owner"\)\) redirect\("\/projects"\)/, "the page is owner only");
const client = read("dashboard/components/newProject.tsx");
assert.ok(!/router\.refresh/.test(client), "no refresh from the client");
assert.match(client, /useTransition/, "a live read and Start show busy at once");
assert.ok(!existsSync("dashboard/components/newProjectPanel.tsx") && !/NewProjectPanel/.test(read("dashboard/components/projectsClient.tsx") + read("dashboard/components/projects.tsx")), "the old New project panel is gone");
assert.ok(!/pj-panel|pj-starts/.test(read("app/globals.css")), "its CSS is gone");
assert.match(read("app/(room)/projects/page.tsx"), /if \(sp\.new === "draft"\) redirect\(DRAFT_HREF\);\n  if \(sp\.new\) redirect\(NEW_PROJECT_HREF\);/, "the old ?new addresses go to the new page");
assert.match(read("core/project-rules.ts"), /DRAFT_HREF = "\/projects\/new\?draft=1"/);
const docs = read("docs/projects.md");
assert.match(docs, /## Starting from a number/); assert.match(docs, /project_readings/);
assert.match(read("CLAUDE.md"), /A project may start from one of the business's numbers/, "the hard rule says the number is read in code");

console.log("check:project-metric ok");
