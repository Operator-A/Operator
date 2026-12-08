// Checks the goal form (goals from connector numbers slice 2, core/goal-form-rules.ts and its wiring): which numbers a
// department sees, what the form fills in, the preview worked out by the same progress code as a saved goal, who may
// save, the goal cap, and that opening the form calls no connector. No database, no network.
// Run: npm run check:goal-form
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { goalWords, possessive, previewOf, startShape, startTarget, titleFor, visibleGroups, type FormGroup, type FormMetric } from "../core/goal-form-rules";

const read = (f: string) => readFileSync(f, "utf8");
const today = "2026-12-08";
const row = (o: Partial<FormMetric>): FormMetric => ({ key: "n_000000000001", label: "Lots", sub: "Items on hand", unit: "count", shape: "floor", shapes: ["floor", "ceiling", "total"], value: 9, scoped: true, ...o });

// which numbers show: the department's own, and the rest only under Show all connectors
const groups: FormGroup[] = [
  { id: "c1", name: "Own server", note: "a server you added", mark: null, rows: [row({}), row({ key: "n_2", label: "Open orders", scoped: false })] },
  { id: "klaviyo", name: "Klaviyo", note: "", mark: { server: "klaviyo" }, rows: [row({ key: "email_list_size", label: "Email list size", sub: "Built in", scoped: false })] },
];
let v = visibleGroups(groups, false, "Sales");
assert.deepEqual(v.map((g) => g.id), ["c1"], "a group with nothing the department reads is left out");
assert.deepEqual(v[0].rows.map((r) => r.key), ["n_000000000001"]);
v = visibleGroups(groups, true, "Sales");
assert.equal(v.length, 2);
assert.equal(v[1].note, "not used by Sales’ agents", "a group nobody here reads says so");
assert.equal(v[0].note, "a server you added");
assert.equal(possessive("Finance"), "Finance’s");

// what a pick fills in
assert.equal(startShape(row({}), null), "floor");
assert.equal(startShape(row({}), "ceiling"), "ceiling", "an edit keeps the goal's direction");
assert.equal(startShape(row({ shape: "month", shapes: ["month", "floor"] }), "ceiling"), "month", "a direction the measure doesn't allow falls back");
assert.equal(startTarget(row({}), "floor"), 9, "a line to hold starts at today's value");
assert.equal(startTarget(row({ value: 0 }), "floor"), 1, "a floor is never zero");
assert.equal(startTarget(row({ value: 0 }), "ceiling"), 0);
assert.equal(startTarget(row({ value: 84 }), "month"), 101, "a goal to reach starts a fifth higher");
assert.equal(startTarget(row({ value: 2 }), "total"), 3, "at least one more");
assert.equal(startTarget(row({ value: null }), "floor"), null, "no value yet: the owner types one");
assert.equal(titleFor(row({}), "floor", 6), "Always have at least 6 lots");
assert.equal(titleFor(row({ label: "Open orders" }), "ceiling", 15), "Keep at most 15 open orders");
assert.equal(titleFor(row({ label: "Orders this month" }), "month", 300), "Reach 300 orders this month", "no “this month this month”");
assert.equal(titleFor(row({ label: "Lowest days of cover", unit: "days" }), "floor", 21), "Keep lowest days of cover at or above 21 days");
assert.equal(titleFor(row({ label: "Revenue this month", unit: "usd" }), "month", 3000), "Get revenue to $3,000 this month");
assert.ok(titleFor(row({ label: "x".repeat(200) }), "floor", 1).length <= 120, "a name fits a goal's 120 characters");
assert.equal(goalWords("count", "floor", 6, null), "at least 6");
assert.equal(goalWords("days", "ceiling", 21, null), "at most 21 days");
assert.equal(goalWords("count", "total", 300, "2027-02-20"), "300 by Feb 20");
assert.equal(goalWords("count", "month", 300, null), "300 by month end");

// the preview is progress() on today's value: the goal as it would read today
let p = previewOf(row({}), "floor", 6, null, today)!;
assert.equal(p.word, "On track"); assert.ok(p.good); assert.equal(p.pct, 100); assert.equal(p.line, "Today 9 · goal at least 6");
p = previewOf(row({ value: 18, unit: "days", label: "Lowest days of cover" }), "floor", 21, null, today)!;
assert.equal(p.word, "Behind"); assert.ok(!p.good); assert.equal(p.pct, 86);
p = previewOf(row({ value: 12 }), "ceiling", 15, null, today)!;
assert.equal(p.word, "On track"); assert.equal(p.line, "Today 12 · goal at most 15");
assert.equal(previewOf(row({ value: 20 }), "ceiling", 15, null, today)!.word, "Behind");
assert.equal(previewOf(row({ value: 9 }), "total", 12, "2027-02-20", today)!.word, "On track", "a total paces from today, so it starts on track");
assert.equal(previewOf(row({ value: null }), "floor", 6, null, today), null, "no value, no preview");
assert.equal(previewOf(row({ value: 9 }), "total", 12, null, today), null, "reach by a date waits for the date");
assert.equal(previewOf(row({}), "floor", null, null, today), null, "no target, no preview");
assert.equal(previewOf(row({}), "floor", 0, null, today), null, "a zero floor isn't a goal");
assert.ok(previewOf(row({ value: 0 }), "ceiling", 0, null, today), "at most zero is");

// wiring: the form reads only what code saved; saving checks the role; the cap holds
const loader = read("core/goal-form.ts");
assert.match(loader, /^import "server-only";/);
for (const call of ["callCustomTool", "sampleCustomNumbers", "readMeasures", "readOwnNumber", "callMcpTool", "refreshOwnNumbers"]) assert.ok(!loader.includes(call), `opening the form never calls a connector (${call})`);
assert.match(loader, /\.eq\("active", true\)/, "a department's tools are its agents' live versions");
assert.match(loader, /statuses\[src\]\?\.connected/, "a core measure shows only when its connector is connected");
const rules = read("core/goal-form-rules.ts");
assert.ok(!/from "node:|server-only|@\/integrations/.test(rules), "the rules load in the browser");
const actions = read("dashboard/goalActions.ts");
for (const fn of ["saveGoal", "setGoal"]) {
  const body = actions.split(`export async function ${fn}(`)[1].split("\nexport ")[0];
  assert.match(body, /asRole\("approver"\)/, `${fn} is for the owner and approvers`);
  assert.match(body, /audit\(me, /, `${fn} is audited`);
}
assert.match(actions, /closeGoalProposal\(from, dept, id/, "saving from a head's card closes that proposal");
const goals = read("core/goals.ts");
assert.match(goals, /open\.length >= MAX_GOALS_PER_DEPT/, "a department holds at most 3 goals");
const props = read("core/proposals.ts");
assert.match(props, /p\.change === "new" \|\| p\.change === "change"\) throw new Error\("Open it in the goal form/, "a head's new or changed goal isn't applied on Approve: it opens the form");
assert.match(props.split("export async function closeGoalProposal")[1].split("\n}\n")[0], /pr\.payload\.goalId !== goalId/, "a change closes only for the goal it names");

// pages and links
for (const f of ["app/(room)/dept/[id]/goals/new/page.tsx", "app/(room)/dept/[id]/goals/new/loading.tsx", "app/(room)/goals/[id]/edit/page.tsx", "app/(room)/goals/[id]/edit/loading.tsx"]) assert.ok(existsSync(f), f);
const dept = read("app/(room)/dept/[id]/page.tsx");
assert.ok(!/by telling/.test(dept), "the Goals tab no longer sends the owner to the chat");
assert.match(dept, /newGoalHref\(id\)/, "New goal opens the form");
assert.match(read("dashboard/components/goalTiles.tsx"), /goalPageHref\(g\.id\)/, "a tile opens the goal's page");
const page = read("app/(room)/goals/[id]/page.tsx");
for (const s of ['"paused"', '"active"', '"done"', '"dropped"', "editGoalHref"]) assert.ok(page.includes(s), `the goal page has ${s}`);
assert.match(page, /kind: "danger"/, "Remove asks to confirm");
assert.ok(!/Open \{v\.deptName\}’s chat/.test(page), "the goal page's ask-in-chat card is gone");
assert.match(read("dashboard/components/changeCard.tsx"), /c\.formHref && <Link href=\{c\.formHref\}/, "a goal card opens the form");
const form = read("dashboard/components/goalForm.tsx");
assert.ok(!/router\.refresh\(/.test(form), "no router.refresh after a save (docs/speed.md)");
assert.ok(!/setInterval|setTimeout/.test(form), "no timers");

console.log("goal form: ok");
