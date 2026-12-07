// Goal numbers from your own tools (core/goal-number-rules.ts, docs/custom-servers.md; goals from connector numbers
// slice 1). Pure: no database, no network. Code calls each turned-on tool with its pins only, finds every plain finite
// number in its reply, and offers each as a goal measure; a number marked by hand before keeps its key and label.
// Run: npm run check:goal-numbers
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FIELD, MAX_SEEN, findNumbers, isNumberKey, keptDefs, labelOfField, metricOf, numberDefs, numberFrom, numberKey, numberSources, readMetric, readSeen, unitOfField, unpinned } from "../core/goal-number-rules";
import { acceptTools, type CustomServer, type CustomTool, type ToolOn } from "../core/custom-mcp-rules";
import { measureOf, planGoal, progress } from "../core/goal-rules";

const tool = (inputs: CustomTool["inputs"] = []): CustomTool => ({ name: "green_cover", title: "Days of green cover", about: "", readOnly: true, inputs, fingerprint: "fp1" });
const on = (p: Partial<ToolOn> = {}): ToolOn => ({ label: "Days of green cover", line: "Days each lot lasts.", pins: {}, fingerprint: "fp1", ...p });
const good = { field: "numbers.lowest_days_of_cover", label: "Lowest days of green cover", unit: "days", shape: "floor" };

// ---- the field and the setup checks
for (const f of ["value", "numbers.lowest_days_of_cover", "a.b.c", "_x"]) assert.ok(FIELD.test(f), f);
for (const f of ["", "a.b.c.d", "a..b", "1a", "a-b", "a[0]", "__proto__.x".replace("__proto__", "a b"), "x".repeat(65)]) assert.ok(!FIELD.test(f), f);
// code calls a tool with no model: only when every required input is pinned
const needsDays = tool([{ name: "days", kind: "integer", required: true, about: "" }, { name: "note", kind: "text", required: false, about: "" }]);
assert.deepEqual(unpinned(needsDays, on()), ["days"]);
assert.deepEqual(unpinned(needsDays, on({ pins: { days: 30 } })), []);

// ---- finding the numbers in a reply
const lotsReply = { data: { lots: [{ code: "A", lb: 40 }] }, numbers: { lots: 9, listed_lots: 7, green_on_hand_lb: 412.5 } };
assert.deepEqual(findNumbers(lotsReply), [{ field: "numbers.lots", value: 9 }, { field: "numbers.listed_lots", value: 7 }, { field: "numbers.green_on_hand_lb", value: 412.5 }], "only what is under numbers, in order");
assert.deepEqual(findNumbers(JSON.stringify(lotsReply)), findNumbers(lotsReply), "a JSON text reply is read the same");
assert.deepEqual(findNumbers({ open_orders: 12, paid: 3, name: "x", list: [1, 2] }), [{ field: "open_orders", value: 12 }, { field: "paid", value: 3 }], "no numbers object: the top level, lists and text skipped");
assert.deepEqual(findNumbers({ numbers: { a: { b: { c: 1, d: { e: 2 } } } } }), [], "at most three names deep (numbers.a.b.c is four)");
assert.deepEqual(findNumbers({ a: { b: { c: 1, d: { e: 2 } } } }), [{ field: "a.b.c", value: 1 }]);
assert.deepEqual(findNumbers({ numbers: { x: NaN, y: Infinity, z: 2e9, w: "34", ok: -3 } }), [{ field: "numbers.ok", value: -3 }], "only plain finite numbers under the limit");
assert.deepEqual(findNumbers({ "bad key": 1, "a-b": 2, ok: 3 }), [{ field: "ok", value: 3 }], "a key that isn't a plain name is skipped");
assert.equal(findNumbers({ numbers: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`n${i}`, i])) }).length, MAX_SEEN);
for (const bad of [null, 5, "not json", "[1,2]", [1], { numbers: [1, 2] }]) assert.deepEqual(findNumbers(bad).filter((n) => n.field.startsWith("numbers")), [], String(bad));
// names and units made in code
assert.equal(labelOfField("numbers.lots"), "Lots");
assert.equal(labelOfField("numbers.green_on_hand_lb"), "Green on hand (lb)");
assert.equal(labelOfField("numbers.reorder_cost_usd"), "Reorder cost ($)");
assert.equal(labelOfField("numbers.lowest_days_of_cover"), "Lowest days of cover");
assert.ok(labelOfField(`numbers.${"a_".repeat(40)}b`).length <= 60);
assert.deepEqual(["numbers.reorder_cost_usd", "numbers.lowest_days_of_cover", "numbers.runway_months", "numbers.lots", "numbers.green_on_hand_lb"].map(unitOfField), ["usd", "days", "months", "count", "count"]);
// the saved column is read defensively
assert.deepEqual(readSeen({ t: { at: "2026-12-07T00:00:00Z", numbers: [{ field: "numbers.lots", value: 9 }, { field: "x y", value: 1 }, { field: "z", value: "2" }] }, u: { numbers: [] }, v: "x" }),
  { t: { at: "2026-12-07T00:00:00Z", numbers: [{ field: "numbers.lots", value: 9 }] } });
assert.deepEqual(readSeen(null), {}); assert.deepEqual(readSeen([1]), {});

// ---- reading the number out of a reply: only a plain finite number counts
const reply = { data: { lots: [] }, numbers: { lowest_days_of_cover: 34, lots_under_21_days: 0 } };
assert.deepEqual(numberFrom(reply, "numbers.lowest_days_of_cover"), { value: 34 });
assert.deepEqual(numberFrom(JSON.stringify(reply), "numbers.lowest_days_of_cover"), { value: 34 }, "a JSON text reply is read the same");
assert.match((numberFrom(reply, "numbers.missing") as { error: string }).error, /no numbers.missing/);
assert.match((numberFrom({ numbers: { x: "34" } }, "numbers.x") as { error: string }).error, /isn't a number/, "a number written as text doesn't count");
assert.match((numberFrom({ x: NaN }, "x") as { error: string }).error, /isn't a number/);
assert.match((numberFrom({ x: 2e9 }, "x") as { error: string }).error, /too big/);
assert.match((numberFrom({ x: [1] }, "x.0") as { error: string }).error, /isn't a plain field|no x\.0/);
assert.match((numberFrom("not json", "x") as { error: string }).error, /isn't JSON/);
assert.match((numberFrom({ x: 1 }, "constructor") as { error: string }).error, /no constructor/, "inherited properties aren't fields");
assert.match((numberFrom({ a: { b: 5 } }, "a.b.c") as { error: string }).error, /no a\.b\.c/);

// ---- keys: stable across renames, distinct per server, tool and field, and fit the goals table's check
const k = numberKey("c_ab12cd34", "green_cover", good.field);
assert.ok(isNumberKey(k) && /^[a-z][a-z0-9_]{1,40}$/.test(k), k);
assert.equal(k, numberKey("c_ab12cd34", "green_cover", good.field));
assert.notEqual(k, numberKey("c_ab12cd35", "green_cover", good.field));
assert.notEqual(k, numberKey("c_ab12cd34", "green_cover", "numbers.lots_under_21_days"));
assert.ok(!isNumberKey("lowest_cover_days") && !isNumberKey("n_xyz"));

// ---- the picker and the goal: every found number becomes a measure, only for the business whose server it is
const marked = { field: good.field, label: good.label, unit: "days" as const, shape: "floor" as const };
const at = "2026-12-07T15:00:00Z";
const server: CustomServer = { id: "c_ab12cd34", name: "Roastery stock", url: "https://example.com/api/agents-mcp", auth: "key", scopes: [], scopesOffered: [], tools: [tool()],
  toolsOn: { green_cover: on({ number: marked }), green_lots: on({ label: "Green lots on hand" }), off_tool: on({ label: "Not sampled" }) },
  seen: { green_cover: { at, numbers: [{ field: good.field, value: 18 }, { field: "numbers.lots_under_21_days", value: 2 }] }, green_lots: { at, numbers: [{ field: "numbers.lots", value: 9 }] }, gone: { at, numbers: [{ field: "x", value: 1 }] } } } as CustomServer;
const src = numberSources([server]);
assert.deepEqual(src.map((x) => [x.tool, x.number.field, x.number.label, x.value]), [
  ["green_cover", good.field, good.label, 18], ["green_cover", "numbers.lots_under_21_days", "Lots under 21 days", 2], ["green_lots", "numbers.lots", "Lots", 9],
], "a hand-marked number keeps its label; every other found number is listed; a tool that isn't on gives none");
assert.equal(src[0].key, k, "the key a hand-marked number had is unchanged, so goals on it keep working");
assert.deepEqual(numberSources([{ ...server, seen: {} }]).map((x) => x.key), [k], "before code has called the tools, only the hand-marked number");
assert.equal(new Set(src.map((x) => x.key)).size, src.length);
const defs = numberDefs(src);
assert.deepEqual([defs[0].key, defs[0].label, defs[0].unit, defs[0].shape, defs[0].available, defs[0].hint, defs[0].tool, defs[0].server], [k, good.label, "days", "floor", true, "own", "Days of green cover", "Roastery stock"]);
assert.deepEqual([defs[2].label, defs[2].unit, defs[2].shape], ["Lots", "count", "floor"], "a found number starts as a level to stay at or above");
assert.match(defs[0].how, /numbers\.lowest_days_of_cover.*Roastery stock/);
assert.equal(measureOf(k), null, "not a measure without the business's own list");
assert.equal(measureOf(k, defs)?.label, good.label);
const today = "2026-11-19";
assert.match((planGoal({ title: "Keep green stocked", measure: k, target: "45" }, today) as { error: string }).error, /Pick a measure/);
const plan = planGoal({ title: "Keep green stocked", measure: k, target: "45" }, today, defs);
assert.ok("plan" in plan && plan.plan.measure === k && plan.plan.target === 45);
const row = { measure: k, target: 45, start_value: null, due_on: null, state: "active" as const, paced_from: "2026-11-01T18:00:00Z" };
assert.equal(progress(row, { value: 50 }, today, defs).status, "on_track");
assert.equal(progress(row, { value: 30 }, today, defs).status, "behind");
assert.equal(progress(row, { error: "Roastery stock is paused" }, today, defs).status, "unreadable");
// a goal keeps its number's metric, so it still has a name when the tool stops listing it
const lotsKey = src[2].key, m = metricOf(src[2]);
assert.deepEqual(readMetric(m), m);
assert.deepEqual(readMetric(JSON.parse(JSON.stringify(m))), m);
for (const bad of [null, [], { ...m, unit: "kg" }, { ...m, shape: "month" }, { ...m, field: "a b" }, { ...m, label: "" }, { ...m, label: "x".repeat(61) }]) assert.equal(readMetric(bad), null);
assert.deepEqual(keptDefs([{ measure: lotsKey, metric: m }], defs), [], "listed now: nothing kept");
const kept = keptDefs([{ measure: lotsKey, metric: m }, { measure: lotsKey, metric: m }, { measure: "orders_month", metric: null }, { measure: numberKey("c_x", "t", "f"), metric: null }], []);
assert.deepEqual(kept.map((d) => [d.key, d.label, d.available]), [[lotsKey, "Lots", true]]);
assert.match(kept[0].how, /no longer finds it/);
assert.equal(progress({ ...row, measure: lotsKey, target: 6 }, { error: "that number isn’t in the tool’s reply any more" }, today, kept).status, "unreadable", "Couldn't read, not No measure yet");

// accepting a changed tool keeps the goal number (the tool check pauses the server until then)
assert.deepEqual(acceptTools(server.toolsOn, [{ ...tool(), fingerprint: "fp2" }]).on.green_cover.number, server.toolsOn.green_cover.number);

// ---- wiring: only core/tools/custom.ts calls the tool, through the same tool check as a run
const custom = readFileSync("core/tools/custom.ts", "utf8");
assert.match(custom, /export async function readOwnNumber[\s\S]*readyCustomServers\(\[s\.serverId\]\)[\s\S]*callCustomToolData\(r\.server\.id, s\.tool, \{\}\)/);
assert.match(readFileSync("eslint.config.mjs", "utf8"), /importNames: \["callCustomTool", "callCustomToolData"[,\]]/);
assert.match(readFileSync("dashboard/connectionActions.ts", "utf8"), /export async function customNumbers\([^\n]*\n\s+const \{ me, no \} = await asRole\("owner"\)/);
// finding numbers: only integrations/mcp.ts calls the tools, pins only, and saves them on the server's row
const mcp = readFileSync("integrations/mcp.ts", "utf8");
assert.match(mcp, /export async function sampleCustomNumbers[\s\S]*!unpinned\(t, on\)\.length[\s\S]*findNumbers\(await callCustomToolData\(id, tool, \{\}\)\)[\s\S]*updateCustom\(id, \{ seen \}\)/);
assert.match(mcp, /await sampleCustomNumbers\(id, \[tool\]\)/, "turning a tool on finds its numbers");
assert.ok(!/setCustomNumber|checkGoalNumber/.test(mcp), "numbers are no longer marked by hand");
assert.match(readFileSync("core/goal-readings.ts", "utf8"), /refreshOwnNumbers\(now\)/, "the daily goal reading finds them again");
assert.ok(!/GoalNumberForm/.test(readFileSync("dashboard/components/customClient.tsx", "utf8")), "the hand-marking form is gone");
assert.match(readFileSync("supabase/migrations/20270201090000_connector_numbers.sql", "utf8"), /add column if not exists seen jsonb[\s\S]*alter table goals add column if not exists metric jsonb/);

// ---- the morning brief no longer lists marked numbers: each goal's line already shows its number
assert.ok(!/ownNumber/.test(readFileSync("core/brief/index.ts", "utf8")));

console.log("check:goal-numbers ok");
