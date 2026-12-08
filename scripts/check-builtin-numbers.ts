// Checks goal numbers from built-in connectors (goals from connector numbers slice 3, core/builtin-number-rules.ts):
// which built-in tools code may call on its own, with what input, which numbers it keeps, their keys and names, and
// that it only reads. No database, no network.
// Run: npm run check:builtin-numbers
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NEED_SERVER, builtinKey, builtinSources, defaultInput, keepNumbers, readBuiltinSeen, sampleable, serverOfTool, toolsToSample, MAX_BUILTIN_TOOLS } from "../core/builtin-number-rules";
import { isNumberKey, metricOf, readMetric, keptDefs, numberDefs } from "../core/goal-number-rules";
import { MCP_SERVERS } from "../core/mcp-rules";
import type { ToolDef } from "../core/tools/types";

const read = (f: string) => readFileSync(f, "utf8");
const run = async () => ({ data: null, numbers: { open_orders: 12 } });
const tool = (o: Partial<ToolDef>): ToolDef => ({ id: "x", label: "Open orders", detail: "", kind: "read", group: "shopify", params: [], trusted: true, needs: ["SHOPIFY_CONNECTED"], costUsd: 0, run, ...o });

// every need it maps is a real built-in server
for (const s of Object.values(NEED_SERVER)) assert.ok(s in MCP_SERVERS, s);
assert.equal(serverOfTool(tool({})), "shopify");
assert.equal(serverOfTool(tool({ needs: ["SHOPIFY_CONNECTED", "SUPABASE_URL"] })), null, "a tool that also needs our own tables isn't a connector's");
assert.equal(serverOfTool(tool({ needs: ["SHOPIFY_CONNECTED", "ANALYTICS_CONNECTED"] })), null, "two connectors: not one connector's number");
assert.equal(serverOfTool(tool({ needs: [] })), null);

// which tools code may call on its own
assert.ok(sampleable(tool({})));
assert.ok(sampleable(tool({ kind: "calculate", params: [{ name: "days", type: "int", min: 1, max: 90, default: 30, description: "" }] })), "an int has a default");
assert.ok(sampleable(tool({ params: [{ name: "period", type: "enum", options: ["week", "month"], default: "month", description: "" }] })));
assert.ok(!sampleable(tool({ params: [{ name: "period", type: "enum", options: ["week", "month"], description: "" }] })), "an enum with no default must be given");
assert.ok(!sampleable(tool({ params: [{ name: "q", type: "text", maxLength: 50, description: "" }] })), "a required text must be given");
assert.ok(sampleable(tool({ params: [{ name: "q", type: "text", maxLength: 50, optional: true, description: "" }] })));
assert.ok(!sampleable(tool({ kind: "action" })) && !sampleable(tool({ kind: "report" })), "only read and calculate tools");
assert.ok(!sampleable(tool({ costUsd: 0.01 })), "never a tool that costs money");
assert.ok(!sampleable(tool({ run: undefined })), "only tools with code to run");
assert.ok(!sampleable(tool({ seat: "head" })) && !sampleable(tool({ codeOnly: true })) && !sampleable(tool({ paramsFor: () => [] })));
assert.ok(!sampleable(tool({ server: { type: "web_search_20260209", maxUses: 1 } })), "never a server-side web tool");
assert.deepEqual(defaultInput([{ name: "days", type: "int", min: 1, max: 90, default: 30, description: "" }, { name: "p", type: "enum", options: ["a"], default: "a", description: "" }, { name: "q", type: "text", maxLength: 5, optional: true, description: "" }]), { days: 30, p: "a" }, "defaults only, nothing typed");

// which numbers are kept
assert.deepEqual(keepNumbers({ open_orders: 12, to_ship: 3, bad: Number.NaN, huge: 1e12, "a.b": 1, text: "4" as unknown as number }), [{ field: "open_orders", value: 12 }, { field: "to_ship", value: 3 }]);
assert.equal(keepNumbers(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`n${i}`, i]))).length, 12, "at most 12 a tool");
assert.deepEqual(keepNumbers(null), []); assert.deepEqual(keepNumbers([1, 2]), []);
assert.deepEqual(readBuiltinSeen({ tools: { shopify_open_orders: { at: "2026-12-08T10:00:00Z", numbers: [{ field: "open_orders", value: 12 }, { field: "x", value: "no" }] } } }),
  { shopify_open_orders: { at: "2026-12-08T10:00:00Z", numbers: [{ field: "open_orders", value: 12 }] } });
assert.deepEqual(readBuiltinSeen(null), {}); assert.deepEqual(readBuiltinSeen({ tools: [1] }), {});

// keys and names: a stable key in its own namespace, the connector's name and mark
const k = builtinKey("shopify", "shopify_open_orders", "open_orders");
assert.ok(isNumberKey(k), "a built-in number is a goal number key, so goals keep and read it like one");
assert.equal(k, builtinKey("shopify", "shopify_open_orders", "open_orders"));
assert.notEqual(k, builtinKey("shopify", "shopify_open_orders", "to_ship"));
const tools = { shopify_open_orders: tool({ id: "shopify_open_orders" }), h_mercury__getBalance: tool({}) };
const seen = { shopify_open_orders: { at: "2026-12-08T10:00:00Z", numbers: [{ field: "open_orders", value: 12 }] }, gone_tool: { at: "2026-12-08T10:00:00Z", numbers: [{ field: "n", value: 1 }] }, h_mercury__listAccountsSummary: { at: "2026-12-08T10:00:00Z", numbers: [{ field: "numbers.total_usd", value: 5 }] }, h_klaviyo__get_x: { at: "2026-12-08T10:00:00Z", numbers: [{ field: "count", value: 2 }] } };
const src = builtinSources(seen, tools, { h_mercury__listAccountsSummary: "Accounts summary" });
assert.deepEqual(src.map((s) => [s.serverId, s.tool, s.number.field, s.number.label, s.value]), [["shopify", "shopify_open_orders", "open_orders", "Open orders", 12], ["mercury", "h_mercury__listAccountsSummary", "numbers.total_usd", "Total ($)", 5]],
  "a tool no longer on the list and a hosted extra no longer turned on are left out");
assert.ok(src.every((s) => s.builtin && s.server === MCP_SERVERS[s.serverId as keyof typeof MCP_SERVERS].name));
const def = numberDefs(src)[0];
assert.equal(def.source, "shopify", "a built-in number shows its connector's mark");
assert.match(def.how, /Code calls the tool with its usual inputs/);
const m = metricOf(src[0]);
assert.equal(m.builtin, true);
assert.deepEqual(readMetric(JSON.parse(JSON.stringify(m))), m, "a goal keeps that its number is a built-in one");
assert.equal(keptDefs([{ measure: src[0].key, metric: m }], [])[0].source, "shopify", "a kept built-in number keeps its mark");

// what a look calls
const held = ["shopify_open_orders", "h_mercury__listAccountsSummary", "h_klaviyo__get_x", "not_a_tool"];
const on = () => true;
assert.deepEqual(toolsToSample(held, tools, on, {}, Date.parse("2026-12-08T12:00:00Z"), 0, { h_mercury__listAccountsSummary: "Accounts summary" }), ["shopify_open_orders", "h_mercury__listAccountsSummary"]);
assert.deepEqual(toolsToSample(held, tools, (s) => s !== "shopify", {}, 0, 0), [], "only on connected servers");
assert.deepEqual(toolsToSample(held, tools, on, seen, Date.parse("2026-12-08T12:00:00Z"), 20 * 3600_000), [], "looked at in the last 20 hours: waits");
const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`t${i}`, tool({})]));
assert.equal(toolsToSample(Object.keys(many), many, on, {}, 0, 0).length, MAX_BUILTIN_TOOLS, "a look calls at most 24 tools");

// wiring: reads only, never on page load, kept per business
const store = read("core/builtin-numbers.ts");
assert.match(store, /^import "server-only";/);
assert.ok(!/callWriteTool|core\/gateway/.test(store), "nothing here writes to a connector");
assert.match(store, /db\(\)\.from\("policies"\)/, "kept in the business's own policies row (tenant table)");
assert.match(store, /defaultInput\(t\.params\)/, "called with default inputs only");
assert.match(read("core/goal-readings.ts"), /sampleBuiltinNumbers\(false, now\)/, "looked at once a day before the goal reading");
assert.match(read("core/measures.ts"), /mine\.builtin \? readBuiltinNumber\(mine\)/, "a goal on one is read the same way");
const form = read("core/goal-form.ts");
assert.ok(!/sampleBuiltinNumbers|readBuiltinNumber/.test(form), "opening the goal form calls no tool");
assert.match(form, /NEED_SERVER\[n\]/, "a core measure counts as the department's when an agent there reads its connector");
const acts = read("dashboard/goalActions.ts");
assert.match(acts.split("export async function refreshGoalNumbers(")[1].split("\nexport ")[0], /asRole\("approver"\)/, "Refresh numbers is for the owner and approvers");
assert.match(read("core/tools/custom.ts"), /export async function sampleHostedTool[\s\S]*callHostedTool\(h\.server, h\.name, \{\}\)/, "a hosted extra is called with its pins only");

console.log("built-in numbers: ok");
