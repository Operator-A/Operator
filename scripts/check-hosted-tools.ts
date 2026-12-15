// A hosted server's other tools (connections at a glance slice 4b, decided 2026-12-05): the owner may turn on one
// that only reads, on a read sign-in with no write tools, and give it to agents like a custom server's tool. Checks
// the pure rules (which servers, the Off list, what can be turned on, what a tap saves, what a tool check keeps, the
// granted id) and, read from source, the wiring: the tool check saves the list, only core/tools/custom.ts calls a
// hosted tool, the turn-on action is owner only, and the migration adds the columns. No database.
// Run: npm run check:hosted-tools
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EXTRA_SERVERS, cantTurnOnHosted, hostedToolId, isAddedToolId, isExtraServer, isHostedToolId, keepOn, offList, otherTools, partsOfHostedId, plainName, turnOn } from "../core/hosted-tool-rules";
import { MCP_SERVERS } from "../core/mcp-rules";
import type { CustomTool } from "../core/custom-mcp-rules";

const read = (p: string) => readFileSync(p, "utf8");
const tool = (name: string, over: Partial<CustomTool> = {}): CustomTool => ({ name, title: "", about: `Reads ${name}. More words here.`, readOnly: true, inputs: [], fingerprint: `fp-${name}`, ...over });

// ---- which servers: hosted read sign-ins with no write tools
assert.deepEqual([...EXTRA_SERVERS].sort(), ["klaviyo", "mercury"]);
for (const id of EXTRA_SERVERS) { assert.equal(MCP_SERVERS[id].auth, "oauth"); assert.equal(MCP_SERVERS[id].writeTools.length, 0); }
for (const id of ["mercury_write", "mercury_files", "klaviyo_drafts", "gmail", "shopify", "notion"]) assert.equal(isExtraServer(id), false, `${id} never has extra tools`);
assert.match(cantTurnOnHosted("mercury_write", tool("requestSendMoney")) ?? "", /read sign-in/);

// ---- the Off list: tools the profile doesn't name, minus those turned on, read-only first
const named = MCP_SERVERS.mercury.readTools[0];
const listed = [tool(named), tool("listCards"), tool("requestSendMoney", { readOnly: false }), tool("getBudget"), tool("odd", { inputs: [{ name: "q", kind: "other", required: true } as never] })];
assert.deepEqual(otherTools("mercury", listed).map((t) => t.name), ["listCards", "requestSendMoney", "getBudget", "odd"], "a named tool isn't Off");
const off = offList("mercury", listed, { getBudget: turnOn(tool("getBudget")) });
assert.deepEqual(off.map((t) => t.name), ["listCards", "odd", "requestSendMoney"], "read-only, turnable ones first; turned-on ones gone");
assert.equal(off[0].why, null);
assert.match(off.find((t) => t.name === "requestSendMoney")!.why ?? "", /changes things/, "a tool that may write stays off");
assert.match(off.find((t) => t.name === "odd")!.why ?? "", /inputs/, "inputs agents can't fill safely");
assert.equal(off[0].label, "List cards", "plain name from the tool name");

// ---- what can be turned on
assert.equal(cantTurnOnHosted("mercury", tool("listCards")), null);
assert.match(cantTurnOnHosted("mercury", undefined) ?? "", /last check/);
assert.match(cantTurnOnHosted("mercury", tool(named)) ?? "", /already named/);
assert.match(cantTurnOnHosted("mercury", tool("x", { readOnly: false })) ?? "", /changes things/);

// ---- what a tap saves: a clean label and line, no links or tags, the fingerprint
const on = turnOn(tool("get_thing", { title: "Get <b>thing</b>", about: "Reads a thing. See https://evil.example now." }));
assert.equal(on.label, "Get thing");
assert.equal(on.line, "Reads a thing.");
assert.doesNotMatch(on.line, /https?:|</);
assert.deepEqual(on.pins, {});
assert.equal(on.fingerprint, "fp-get_thing");
assert.ok(turnOn(tool("y".repeat(200))).label.length <= 60);
assert.equal(plainName({ name: "get_campaign_report", title: "" }), "Get campaign report");

// ---- a tool check keeps only unchanged, still read-only tools
const k = keepOn({ a: turnOn(tool("a")), b: turnOn(tool("b")), c: turnOn(tool("c")), d: turnOn(tool("d")) }, [tool("a"), tool("b", { fingerprint: "new" }), tool("c", { readOnly: false })]);
assert.deepEqual(Object.keys(k.on), ["a"]);
assert.deepEqual(k.turnedOff.sort(), ["b", "c", "d"], "changed, no longer read-only, or gone: turned off");

// ---- the granted id
assert.equal(hostedToolId("mercury", "listCards"), "h_mercury__listCards");
assert.equal(hostedToolId("mercury", "a b"), null, "a name that needs escaping can't be granted");
assert.deepEqual(partsOfHostedId("h_mercury__listCards"), { server: "mercury", name: "listCards" });
assert.equal(partsOfHostedId("h_shopify__orders"), null, "only an extra server's id");
assert.equal(isHostedToolId("h_mercury_write__updateTransaction"), false);
assert.ok(isAddedToolId("h_klaviyo__get_lists") && !isAddedToolId("shopify_orders"));

// ---- wiring, read from source
const mcp = read("integrations/mcp.ts");
assert.match(mcp, /keepServerList\(id, keepListed\(raw\)\)/, "the tool check saves the server's list");
assert.match(mcp, /export async function callHostedTool[\s\S]{0,900}cantTurnOn\(t\) \|\| t\.fingerprint !== on\.fingerprint/, "checked again right before each call");
assert.match(mcp, /export async function callHostedTool[\s\S]{0,1400}customReply/, "the reply comes back as untrusted text");
const lint = read("eslint.config.mjs");
assert.match(lint, /importNames: \[[^\]]*"callHostedTool"/, "lint: only core/tools/custom.ts calls a hosted tool");
const custom = read("core/tools/custom.ts");
assert.match(custom, /group: "custom", params: customParams\(t\.inputs, on\.pins\), trusted: false[\s\S]{0,200}callHostedTool/, "a hosted tool is an untrusted read in the custom group (call limits)");
const acts = read("dashboard/connectionActions.ts");
assert.match(acts, /export async function hostedToolUse[\s\S]{0,200}asRole\("owner"\)/, "owner only");
assert.match(acts, /export async function hostedToolUse[\s\S]{0,300}controlsOn\(\)/, "Controls on to turn one on");
assert.match(acts, /hosted_tool_on/, "logged on Audit");
// jobs (show all connector actions in jobs, 2026-12-14): a job's save and preflight know only the hosted tools turned on now
const jm = read("core/jobmaps.ts");
assert.match(jm, /export async function jobCatalogNow[\s\S]{0,500}hostedMenu\(\)/, "a turned-off hosted tool can't be saved on, or start, a job step");
assert.match(jm, /const \[cat, tasks\] = await Promise.all\(\[jobCatalogNow\(\), taskIds\(\)[^\n]*\n\s*const \{ map, problems \} = readMap\(raw, \{ \.\.\.cat, tasks \}\)/, "saving checks against the tools turned on now");
assert.match(jm, /preflight\(map, (facts|\{ \.\.\.facts,[^\n]*), practice, await jobCatalogNow\(\)\)/, "and so does every start");
const editor = read("dashboard/jobmaps.ts");
assert.match(editor, /offList\(server, x\.listed, x\.on\)/, "the step editor lists a hosted server's own tools that are off, as Connections does");
assert.match(editor, /filter\(\(t\) => !t\.why\)/, "only a read-only one can be turned on from a step");
assert.match(read("dashboard/components/jobsClient.tsx"), /hostedToolUse\(/, "turning one on in the editor is the same owner action as on Connections");
const sql = read("supabase/migrations/20270123090000_hosted_tools.sql");
assert.match(sql, /add column if not exists tools_listed jsonb/);
assert.match(sql, /add column if not exists tools_on jsonb not null default '\{\}'::jsonb/);
assert.match(read("CLAUDE.md"), /core\/hosted-tool-rules\.ts/, "the hard rules name the exception");

console.log("check:hosted-tools ok");
