// Checks Look at web pages (docs/browser.md, agents browse the web slice 1): the browser's rules in
// core/browser-rules.ts (what may leave the browser, which addresses open, each action's input, the caps, the run
// page's words) and the wiring the docs promise (one server file drives the browser, reached only through
// integrations/mcp.ts; the toolset only on Claude; no write tool; nothing sends). No database, no network.
// Run: npm run check:browser
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync, execSync } from "node:child_process";
import {
  BLOCKED_SEND, BROWSER_CAPS, BROWSER_TOOL, BROWSER_TOOLSET, LOOK_MEMBERS, NEVER_MEMBERS, NO_USAGE, OFF_MEMBERS, TOOLSET_NAME, browserCost, browserView, checkMember, checkNavigate,
  bbFailure, BB_REASON_CHARS, checkTarget, cutText, dropOldImages, sessionBody, hostAllowed, isBrowserCall, overCap, requestAllowed, shotOfRun, stepWords, toolsetEntry,
} from "../core/browser-rules";
import { MCP_SERVERS } from "../core/mcp-rules";
import { TOOLS } from "../core/tools/catalog";
import { onClaudeSide } from "../core/tools/types";
import { isPlaybookTool } from "../core/playbook";
import { SERVER_TOOL_TEXT } from "../core/connection-tools-rules";
import { CONNECTIONS } from "../dashboard/connections";

const read = (p: string) => readFileSync(p, "utf8");
let n = 0;
const ok = (c: unknown, msg: string) => { assert.ok(c, msg); n++; };
const eq = (a: unknown, b: unknown, msg: string) => { assert.deepEqual(a, b, msg); n++; };

// ---- what may leave the browser: plain reads to public hosts only
ok(requestAllowed("GET", "https://example.com/prices").ok, "a GET to a public site goes");
ok(requestAllowed("head", "https://example.com/").ok, "HEAD goes, whatever its case");
for (const m of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
  const r = requestAllowed(m, "https://example.com/checkout");
  ok(!r.ok && r.why === "send", `${m} is stopped as a send`);
}
for (const u of ["http://localhost:3000/", "http://127.0.0.1/", "http://10.0.0.5/", "http://192.168.1.1/admin", "http://169.254.169.254/latest/meta-data", "http://[::1]/", "http://intranet/", "https://printer.local/", "file:///etc/passwd", "chrome://settings", "ftp://example.com/x", "not a url"]) {
  const r = requestAllowed("GET", u);
  ok(!r.ok && r.why === "address", `${u} is refused as an address`);
}
ok(!requestAllowed("POST", "http://10.0.0.1/").ok, "a POST to a private host is refused");
ok(requestAllowed("GET", "data:image/png;base64,AAAA").ok && requestAllowed("GET", "blob:https://example.com/1").ok, "data: and blob: stay inside the browser");
ok(requestAllowed("GET", "wss://example.com/live").ok, "a public websocket opens (reads only)");
ok(hostAllowed("shop.example.co.uk") && hostAllowed("8.8.8.8") && !hostAllowed("") && !hostAllowed("example") && !hostAllowed("a.internal") && !hostAllowed("x.test"), "host rules");

// ---- addresses the model asks to open
assert.deepEqual(checkNavigate("example.com/a"), { url: "https://example.com/a" }); n++;
assert.deepEqual(checkNavigate("back"), { history: "back" }); n++;
for (const bad of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,hi", "https://user:pw@example.com/", "http://127.0.0.1:9222/json", "", "https://" + "a".repeat(2100) + ".com"]) ok("problem" in checkNavigate(bad), `refuses ${bad.slice(0, 40)}`);

// ---- targets and members
assert.deepEqual(checkTarget({ type: "ref", ref: "ref_12" }), { ref: "ref_12" }); n++;
assert.deepEqual(checkTarget({ type: "coordinate", x: 10.4, y: 20.6 }), { x: 10, y: 21 }); n++;
ok("problem" in checkTarget({ type: "coordinate", x: 5000, y: 10 }), "a point off the page is refused");
ok("problem" in checkTarget({ type: "ref", ref: "#submit" }), "a made-up ref is refused");
for (const m of [...OFF_MEMBERS, ...NEVER_MEMBERS, "computer", "finish"]) ok("problem" in checkMember(m, {}), `${m} is refused`);
ok("problem" in checkMember("javascript_exec", { text: "fetch('/x',{method:'POST'})" }), "no page scripts");
ok("problem" in checkMember("type", { text: "x".repeat(BROWSER_CAPS.typeChars + 1) }), "typing is capped");
ok("problem" in checkMember("type", { text: "a\u0000b" }), "no control characters");
ok("problem" in checkMember("key", { text: "ctrl+w" }), "no browser shortcuts");
ok(!("problem" in checkMember("key", { text: "Return Tab" })), "plain keys pass");
ok("problem" in checkMember("left_click", { target: { type: "ref", ref: "ref_1" }, modifiers: "ctrl" }), "only shift may be held");
ok("problem" in checkMember("scroll_to", { target: { type: "coordinate", x: 1, y: 1 } }), "scroll_to needs a ref");
ok("problem" in checkMember("form_input", { target: { type: "coordinate", x: 1, y: 1 }, value: "x" }), "form_input needs a ref");
ok("problem" in checkMember("switch_tab", {}), "switch_tab needs a tab");
ok("problem" in checkMember("navigate", { url: "https://example.com", tab_id: "../x" }), "a bad tab id is refused");
const w = checkMember("wait", { duration: 30 });
ok(!("problem" in w) && w.input.duration === BROWSER_CAPS.waitSeconds, "a wait is cut to the cap");
ok(stepWords("left_click", { target: { ref: "ref_3" } }, "Price lists\n") === "Clicked “Price lists”", "a click names what it pressed, from the page");
for (const m of LOOK_MEMBERS) ok(typeof stepWords(m, {}) === "string" && stepWords(m, {}).length > 0, `${m} has words for the run page`);

// ---- the toolset entry: Look's members on, the rest off, the optional ones never named on
const entry = toolsetEntry() as { type: string; configs: Record<string, { enabled: boolean }> };
ok(entry.type === BROWSER_TOOLSET && !("name" in entry), "the toolset entry is the dated type with no name");
for (const m of OFF_MEMBERS) ok(entry.configs[m]?.enabled === false, `${m} turned off`);
for (const m of NEVER_MEMBERS) ok(!entry.configs[m] || entry.configs[m].enabled === false, `${m} stays off`);
ok(isBrowserCall({ name: "navigate", toolset_name: TOOLSET_NAME }) && !isBrowserCall({ name: "navigate" }), "a browser call is one with the toolset's name");

// ---- caps, in code
ok(overCap(NO_USAGE, "navigate") === null, "a fresh run may act");
ok(!!overCap({ ...NO_USAGE, steps: BROWSER_CAPS.steps }, "navigate"), "the step cap");
ok(!!overCap({ ...NO_USAGE, ms: BROWSER_CAPS.minutes * 60_000 }, "read_page"), "the time cap");
ok(!!overCap({ ...NO_USAGE, screenshots: BROWSER_CAPS.screenshots }, "screenshot") && overCap({ ...NO_USAGE, screenshots: BROWSER_CAPS.screenshots }, "get_page_text") === null, "the screenshot cap stops only pictures");
ok(browserCost(3_600_000) === 0.12 && browserCost(-5) === 0 && browserCost(30_000) === 0.001, "browser time is priced in code");
ok(cutText("x".repeat(BROWSER_CAPS.textChars + 50)).includes("50 more"), "a long page is cut and says how much");

// ---- only the newest screenshots stay in the conversation
const img = () => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: "AAAA" } });
const msgs = [1, 2, 3, 4, 5].map((i) => ({ role: "user", content: [{ type: "tool_result", tool_use_id: `t${i}`, content: [{ type: "text", text: "p" }, img()] }] }));
ok(dropOldImages(msgs, 3) === 2, "two older screenshots dropped");
const left = msgs.flatMap((m) => (m.content[0].content as { type: string }[])).filter((b) => b.type === "image").length;
ok(left === 3, "three kept");

// ---- the run page's view, from saved steps
const v = browserView([
  { idx: 0, input: { member: "open", words: "Opened the browser" }, output: "A hosted browser that only reads.", ok: true, cost_usd: 0 },
  { idx: 2, input: { member: "navigate", url: "https://example.com/", words: "Opened https://example.com/", shot: "o1/browser-shots/r1/1.jpg" }, output: "Now on https://example.com/: Example", ok: true, cost_usd: 0 },
  { idx: 4, input: { member: "left_click", target: { ref: "ref_4" }, words: "Clicked ref_4", blocked: "send" }, output: BLOCKED_SEND, ok: false, cost_usd: 0 },
  { idx: 6, input: { member: "close", words: "Closed the browser" }, output: "Browser time 204 s.", ok: true, cost_usd: 0.0068 },
]);
ok(v.actions === 2 && v.minutes === 3.4 && v.usd === 0.0068, "steps, minutes and cost worked out in code");
ok(v.blocked.length === 1 && v.blocked[0].n === 5 && v.steps[2].act === "Blocked", "the blocked step");
ok(v.steps[1].page === "Example" && v.steps[1].shot === "o1/browser-shots/r1/1.jpg", "where it was, and its screenshot");
ok(shotOfRun("o1/browser-shots/r1/1.jpg", "o1", "r1") && !shotOfRun("o2/browser-shots/r1/1.jpg", "o1", "r1") && !shotOfRun("o1/agent/r1/1.jpg", "o1", "r1"), "a screenshot link is only ever this run's");

// ---- the catalog tool, its profile and the Web connection
const t = TOOLS[BROWSER_TOOL];
ok(t && t.kind === "read" && t.group === "web" && t.trusted === false && t.toolset === "browser" && !t.run, "Look is an untrusted read tool on the Web, answered by the runner");
ok(onClaudeSide(t) && !isPlaybookTool(t), "never a playbook step");
const p = MCP_SERVERS.browser;
// slice 3 adds one write tool, browser_submit (gateway action browser.submit), and a read that only reads a filled form
ok(p.auth === "token" && p.reportTools.length === 0 && p.writeTools.length === 1 && p.writeTools[0].tool === "browser_submit" && p.writeTools[0].actionType === "browser.submit", "the Browser profile's one write tool is the form send (slice 3)");
assert.deepEqual([...p.readTools].sort(), ["browser_act", "browser_close", "browser_open", "browser_record"]); n++;
ok(Object.keys(SERVER_TOOL_TEXT.browser).length === 5, "each server tool has words on the Tools tab");
const web = CONNECTIONS.find((c) => c.id === "web")!;
ok(web.name === "Web" && web.mcp === "browser" && web.toolRows === "catalog", "The web became Web, signed in with the browser key, listing its catalog tools");

// ---- wiring
const server = read("integrations/browser-server.ts");
const mcp = read("integrations/mcp.ts");
const runner = read("core/runner.ts");
const exec = read("core/tools/browser.ts");
ok(server.includes("requestAllowed(") && server.includes('route.abort("blockedbyclient")') && server.includes('context.route("**/*"'), "every request passes the guard first");
ok(server.includes('d.cancel()') && server.includes('d.dismiss()'), "downloads cancelled, dialogs dismissed");
ok(server.includes("SECRET_FIELD") && /password/.test(server), "password and card fields refused");
ok(server.includes('redirect: "error"'), "requests with the key never follow redirects");
ok(/s\.org === org/.test(server), "a run's browser answers only the business that opened it");
ok(mcp.includes('browser: { server: browserServer'), "the server is reached through integrations/mcp.ts with its key from the vault");
ok(exec.includes('call("browser", "browser_act"') && exec.includes("checkMember(") && exec.includes("overCap("), "each call is checked and capped before it reaches the server");
ok(runner.includes("!onClaudeSide(t) || searches") && runner.includes("toolset_name: TOOLSET_NAME") && runner.includes("NOT_EXECUTED") && runner.includes("BROWSER_RULES") && runner.includes("browser.close()"), "the runner offers the toolset on Claude only, echoes the toolset name, stops a failed batch, says the rules and closes the browser");
// only the browser server drives a browser
const users = execSync(`git grep --untracked -l "playwright-core" -- '*.ts' '*.tsx' ':!scripts/**' ':!next.config.ts'`, { encoding: "utf8" }).trim().split("\n").filter(Boolean);
assert.deepEqual(users, ["integrations/browser-server.ts"], "only integrations/browser-server.ts imports playwright-core"); n++;
const importers = execFileSync("git", ["grep", "--untracked", "-lE", "from .+browser-server\"", "--", "*.ts", "*.tsx", ":!scripts/**"], { encoding: "utf8" }).trim().split("\n").filter(Boolean).filter((f) => f !== "integrations/browser-server.ts");
assert.deepEqual(importers, ["integrations/mcp.ts"], "only integrations/mcp.ts imports the browser server"); n++;
ok(read("eslint.config.mjs").includes("BRSRV"), "lint locks the browser server");
ok(read("next.config.ts").includes("playwright-core"), "the driver stays out of the bundle");

// Browserbase failures keep Browserbase's own reason (triage card 872: a bare "Browserbase 400" told no one why)
eq(bbFailure("start a browser", 400, JSON.stringify({ statusCode: 400, error: "Bad Request", message: "blockAds is not available on your plan" })), "Browserbase 400 on start a browser: “blockAds is not available on your plan”", "the reply's message is kept");
eq(bbFailure("start a browser", 400, JSON.stringify({ errors: [{ message: "timeout too long" }, "viewport"] })), "Browserbase 400 on start a browser: “timeout too long; viewport”", "an errors list is kept");
eq(bbFailure("start a browser", 402, "<html><body>Payment\n required</body></html>"), "Browserbase 402 on start a browser: “Payment required”", "plain or HTML text is kept on one line");
eq(bbFailure("start a browser", 500, ""), "Browserbase 500 on start a browser", "no reply, no quote");
ok(bbFailure("x", 400, JSON.stringify({ message: "a".repeat(999) })).length < BB_REASON_CHARS + 40, "the reason is cut");
const full = sessionBody({ seconds: 660, context: null }) as { timeout: number; recordSession: boolean; browserSettings: Record<string, unknown> };
eq(full.timeout, 660, "the session ends by itself");
ok(full.browserSettings.recordSession === false && full.browserSettings.solveCaptchas === false && !("context" in full.browserSettings), "never recorded, never solving a CAPTCHA, no sign-in unless asked");
ok(Object.keys(full).sort().join() === "browserSettings,timeout" && Object.keys(sessionBody({ seconds: 60, context: null }, true)).sort().join() === "browserSettings,timeout", "only timeout and browserSettings at the top: Browserbase refuses unknown top-level keys (400 \"Unrecognized key(s) in object: 'recordSession'\")");
const plain = sessionBody({ seconds: 660, context: "ctx_1" }, true) as typeof full;
ok(plain.browserSettings.recordSession === false && plain.browserSettings.solveCaptchas === false && !("blockAds" in plain.browserSettings) && !("viewport" in plain.browserSettings), "the plain retry drops only the extras");
eq((plain.browserSettings.context as { id: string; persist: boolean }), { id: "ctx_1", persist: false }, "a run's saved sign-in is never saved back");
ok(server.includes("if (res.status === 400) res = await start(true)") && server.includes("scrubSecrets(bbFailure(") && !/new Error\(`Browserbase \$\{res\.status\} on/.test(server), "start retries once plain, and every Browserbase failure keeps its reason with the key taken out");

ok(/keepAlive, browserSettings: \{ recordSession: false, logSession: false,/.test(server), "the sign-in browser's recording and log settings sit inside browserSettings");
ok(/outputFileTracingIncludes: \{ "\/\*\*": \["\.\/node_modules\/playwright-core\/browsers\.json"\] \}/.test(read("next.config.ts")), "the driver's browsers.json ships with every function (it is read by a built path the trace can't follow)");
{
  const start = server.slice(server.indexOf("async function startSession"), server.indexOf("/** Whether a signed-in page asks"));
  ok(/catch \(e\) \{\s*await browser\?\.close\(\)\.catch\(\(\) => \{\}\);\s*await endSession\(key, made\.id\);\s*throw e;/.test(start), "a browser that fails after Browserbase made it is ended, never left holding one of the plan's sessions");
}
console.log(`check:browser: ${n} checks passed`);
