// Connections at a glance (docs/connections.md, slice 1): `npm run check:conn-glance`. Pure: every tool of every
// built-in server's profile has a plain name and a short line, and is tied to the agent tools that use it (or marked
// as OPERATOR's own); every write tool resolves to the gateway action an agent is given; every sign-in tool an agent
// tool needs shows on some connection page; the row states read right; and the old pane and prose are gone. No
// database, no network.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { MCP_SERVERS, type McpId } from "../core/mcp-rules";
import { TOOL_LIST } from "../core/tools/catalog";
import { LINE_MAX, SERVER_TOOL_TEXT, namesLine, serverRows, signInsOf, summarize, tabOf, levelUse } from "../core/connection-tools-rules";
import { CONNECTIONS, connHref, connOfId, isConnId } from "../dashboard/connections";

const read = (p: string) => readFileSync(p, "utf8");
const ids = Object.keys(MCP_SERVERS) as McpId[];
const catalog = new Map(TOOL_LIST.map((t) => [t.id, t]));
const toolsOfServer = (id: McpId) => {
  const s = MCP_SERVERS[id];
  return [...s.readTools, ...s.reportTools, ...(s.writeTools as readonly { tool: string }[]).map((w) => w.tool)];
};

// ---- every profile tool has text, and nothing else does
for (const id of ids) {
  const named = toolsOfServer(id);
  const texts = SERVER_TOOL_TEXT[id];
  assert.ok(texts, `${id} has tool text`);
  for (const t of named) assert.ok(texts[t], `${id}: ${t} has a plain name and a line`);
  for (const t of Object.keys(texts)) assert.ok(named.includes(t), `${id}: text for ${t}, which the profile doesn't name`);
}

// ---- each line is one short line; each label a few words
for (const id of ids) for (const [tool, t] of Object.entries(SERVER_TOOL_TEXT[id])) {
  assert.ok(t.label.length > 0 && t.label.length <= 32, `${id}:${tool} label "${t.label}" is 1 to 32 characters`);
  assert.ok(t.line.length > 0 && t.line.length <= LINE_MAX, `${id}:${tool} line is 1 to ${LINE_MAX} characters (${t.line.length})`);
  assert.ok(!/[.\n]$/.test(t.line), `${id}:${tool} line has no full stop or break`);
}

// ---- reads and reports name their agent tools (or are OPERATOR's own); writes take theirs from the gateway
for (const id of ids) {
  const s = MCP_SERVERS[id];
  const writes = new Set((s.writeTools as readonly { tool: string }[]).map((w) => w.tool));
  for (const [tool, t] of Object.entries(SERVER_TOOL_TEXT[id])) {
    for (const b of t.by ?? []) assert.ok(catalog.has(b), `${id}:${tool} names agent tool ${b}, which doesn't exist`);
    if (writes.has(tool)) assert.ok(!t.by, `${id}:${tool} is a write tool: its agent tool comes from its action type`);
    else assert.ok((t.by?.length ?? 0) > 0 || !!t.code, `${id}:${tool} names its agent tools or says OPERATOR calls it`);
  }
}
for (const id of ids) for (const r of serverRows([id], TOOL_LIST)) {
  if (r.kind !== "write") continue;
  assert.ok(r.by.length > 0, `${id}:${r.tool} resolves to an agent action (its action type matches a catalog tool's becomes)`);
  for (const b of r.by) assert.equal(catalog.get(b)!.kind, "action", `${id}:${r.tool} -> ${b} is an action`);
}

// ---- every agent tool that needs a sign-in shows on some page (reads and reports through `by`, actions through their write tool)
const shown = new Set(ids.flatMap((id) => serverRows([id], TOOL_LIST).flatMap((r) => r.by)));
const SIGN_IN_GROUPS = new Set(["shopify", "mercury", "gmail", "klaviyo", "analytics", "calendar", "stripe", "quickbooks", "square", "mailchimp", "woo", "hubspot", "meta", "github", "notion"]);
for (const t of TOOL_LIST) {
  if (!SIGN_IN_GROUPS.has(t.group)) continue;
  assert.ok(shown.has(t.id), `agent tool ${t.id} (${t.group}) shows under the server tool it calls`);
}

// ---- spot checks that the ties are the real ones (integrations/*.ts and core/tools/catalog.ts)
const by = (id: McpId, tool: string) => SERVER_TOOL_TEXT[id][tool].by ?? [];
assert.ok(by("gmail_read", "gmail_search").includes("report_books_sync"), "receipts search Gmail: Gmail's page is no longer empty");
assert.ok(by("mercury", "getAccounts").includes("mercury_balances"));
assert.ok(by("shopify", "shopify_orders_between").includes("calc_days_of_stock"));
assert.ok(by("ga4", "ga4_overview").includes("weekly_numbers"));
assert.ok(by("notion", "notion_create_page").includes("report_notion_page"));
assert.ok(SERVER_TOOL_TEXT.ga4.ga4_properties.code, "the property list is OPERATOR's own (the picker)");
assert.deepEqual(serverRows(["gmail"], TOOL_LIST).map((r) => r.by), [["gmail_draft_lead"]]);
assert.deepEqual(serverRows(["mercury_write"], TOOL_LIST)[0].by, ["mercury_propose_annotation"]);

// ---- rows come write first, then reports, then reads
const order = serverRows(["notion"], TOOL_LIST).map((r) => r.kind);
assert.deepEqual(order, [...order].sort((a, b) => ["write", "report", "read"].indexOf(a) - ["write", "report", "read"].indexOf(b)));
const gmail = serverRows(signInsOf({ mcp: "gmail_read", mcpMore: ["gmail"] }), TOOL_LIST);
assert.deepEqual(gmail.map((r) => r.tool), ["gmail_create_draft", "gmail_search", "gmail_message", "gmail_attachment"]);

// ---- the state on a row
assert.deepEqual(summarize([]), { word: "Off for everyone", tone: "off" });
assert.deepEqual(summarize([], "The property picker"), { word: "OPERATOR only", tone: "code" });
assert.deepEqual(summarize(["ask"]), { word: "Ask me", tone: "ask" });
assert.deepEqual(summarize(["ask", "ask"]), { word: "Ask me", tone: "ask" });
assert.deepEqual(summarize(["allow", "ask"]), { word: "Allow for some", tone: "allow" });
assert.deepEqual(summarize(["allow_undo"]), { word: "Allow", tone: "allow" });
assert.deepEqual(summarize(["ask", "off"]), { word: "Ask me for some", tone: "ask" });
assert.deepEqual(summarize(["allow"], undefined, true), { word: "After a run", tone: "allow" });
assert.equal(levelUse("draft"), "ask");
assert.equal(levelUse("act_undo"), "allow_undo");
assert.equal(levelUse("act"), "allow");
assert.equal(namesLine([]), "No agent");
assert.equal(namesLine(["Rowan"]), "Rowan");
assert.equal(namesLine(["Rowan", "Quinn"]), "Rowan and Quinn");
assert.equal(namesLine(["A", "B", "C", "D"]), "A, B and 2 more");
assert.equal(tabOf("signins"), "signins");
assert.equal(tabOf(undefined), "tools");
assert.equal(tabOf("x"), "tools");

// ---- every connection has its one line, its never list and its floor; no prose left
for (const c of CONNECTIONS) {
  assert.ok(c.does.length > 0 && c.does.length <= 110, `${c.id}: does is one line (${c.does.length})`);
  assert.ok(c.floor.title.length <= 32 && c.floor.line.length <= 80, `${c.id}: floor is short`);
  assert.ok(!("about" in c), `${c.id}: the about prose is gone`);
  for (const n of c.never) assert.ok(n.length <= 60, `${c.id}: never "${n}" is a few words`);
  assert.ok(!/\$\d/.test(c.floor.line), `${c.id}: no amount in the floor text (caps live on Settings › Limits)`);
}

// ---- addresses: a connection's own page, and old links by a connection or a sign-in
assert.equal(connHref("gmail"), "/connections/gmail");
assert.equal(connHref("meta", "signins"), "/connections/meta?tab=signins");
assert.deepEqual(connOfId("shopify"), { id: "shopify", signIn: false });
assert.deepEqual(connOfId("gmail_read"), { id: "gmail", signIn: true });
assert.ok(isConnId("gmail") && !isConnId("gmail_read"));
assert.deepEqual(connOfId("ga4"), { id: "analytics", signIn: true });
assert.deepEqual(connOfId("meta_pauses"), { id: "meta", signIn: true });
assert.equal(connOfId("c_123"), null);
assert.equal(connOfId("nope"), null);
for (const id of ids) assert.ok(connOfId(id), `sign-in ${id} belongs to a connection`);

// ---- wiring: the page exists and reads in one round; the old pane and prose are gone
const page = read("app/(room)/connections/[id]/page.tsx");
assert.ok(existsSync("app/(room)/connections/[id]/loading.tsx"), "the connection page has a loading frame");
assert.ok(/Promise\.all\(\[floor, requireSession\(\), connPage\(c, floor\)\]\)/.test(page), "the page reads the floor, member and tools in one round");
assert.ok(/<Suspense/.test(page), "sign-ins stream in behind a skeleton");
assert.ok(/Promise\.all\(\[\s*floor,\s*listTrust\(\)/.test(read("dashboard/connection-page.ts")), "connPage reads floor, trust and statuses together");
const grid = read("app/(room)/connections/page.tsx");
for (const gone of ["function Detail(", "function ToolRow(", "function McpPanel(", "mcpViewOf(", "SelDetail", "c.about", "`/connections?c="]) assert.ok(!grid.includes(gone), `grid page no longer has ${gone}`);
assert.ok(/redirect\(`\$\{connHref\(old\.id\)\}/.test(grid), "old ?c= links land on the connection's page");
const signIns = read("dashboard/components/connectionSignIns.tsx");
for (const prose of ["Agents may read with:", "Code may call only these", "Our own server, run in the app."]) assert.ok(!signIns.includes(prose), `sign-ins drop the prose "${prose}"`);
assert.ok(!read("dashboard/components/connectionParts.tsx").includes("c.about"), "GitHub's sign-in drops the about prose");
assert.ok(!read("dashboard/connections.ts").includes("ABILITY_WORD"), "the unused ability words are gone");

console.log("check:conn-glance ok");
