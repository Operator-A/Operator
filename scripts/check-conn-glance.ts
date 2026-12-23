// Connections at a glance (docs/connections.md, slice 1): `npm run check:conn-glance`. Pure: every tool of every
// built-in server's profile has a plain name and a short line, and is tied to the agent tools that use it (or marked
// as OPERATOR's own); every write tool resolves to the gateway action an agent is given; every sign-in tool an agent
// tool needs shows on some connection page; the row states read right; and the old pane and prose are gone. No
// database, no network.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { MCP_SERVERS, type McpId, type McpServer } from "../core/mcp-rules";
import { TOOL_LIST } from "../core/tools/catalog";
import { JOB_MAX, LINE_MAX, SCOPE_WORDS_MAX, SERVER_TOOL_TEXT, limitLines, mergedLog, namesLine, scopeChips, serverRows, signInKind, signInState, signInsOf, summarize, tabOf, levelUse } from "../core/connection-tools-rules";
import { CONNECTIONS, connHref, connOfId, isConnId, isSetUp, jobTools, tileChips, toConnect } from "../dashboard/connections";
import { AI_KINDS, aiHref, isAiKind } from "../dashboard/ai-kinds";
import { CORE_SECTIONS } from "../dashboard/settings-sections";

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
assert.ok(by("gmail_read", "gmail_search").includes("gmail_search_mail"), "job steps search Gmail: Gmail's page is no longer empty");
assert.ok(by("mercury", "getAccounts").includes("mercury_balances"));
assert.ok(by("shopify", "shopify_orders_between").includes("calc_days_of_stock"));
assert.ok(by("ga4", "ga4_overview").includes("weekly_numbers"));
assert.ok(by("notion", "notion_create_page").includes("report_notion_page"));
assert.ok(SERVER_TOOL_TEXT.ga4.ga4_properties.code, "the property list is OPERATOR's own (the picker)");
assert.deepEqual(serverRows(["gmail"], TOOL_LIST).map((r) => r.by), [["gmail_draft_lead"], ["gmail_send_lead"]], "Gmail drafts and sends: one agent tool each");
assert.deepEqual(serverRows(["mercury_write"], TOOL_LIST)[0].by, ["mercury_propose_annotation"]);

// ---- rows come write first, then reports, then reads
const order = serverRows(["notion"], TOOL_LIST).map((r) => r.kind);
assert.deepEqual(order, [...order].sort((a, b) => ["write", "report", "read"].indexOf(a) - ["write", "report", "read"].indexOf(b)));
const gmail = serverRows(signInsOf({ mcp: "gmail_read", mcpMore: ["gmail"] }), TOOL_LIST);
assert.deepEqual(gmail.map((r) => r.tool), ["gmail_create_draft", "gmail_send", "gmail_search", "gmail_message", "gmail_attachment"]);

// ---- the state on a row
assert.deepEqual(summarize([]), { word: "Not in a job", tone: "off" });
assert.deepEqual(summarize([], "The property picker"), { word: "OPERATOR only", tone: "code" });
assert.deepEqual(summarize(["ask"]), { word: "Ask me", tone: "ask" });
assert.deepEqual(summarize(["ask", "ask"]), { word: "Ask me", tone: "ask" });
assert.deepEqual(summarize(["allow", "ask"]), { word: "Allow for some steps", tone: "allow" });
assert.deepEqual(summarize(["allow_undo"]), { word: "Allow", tone: "allow" });
assert.deepEqual(summarize(["ask", "off"]), { word: "Ask me for some steps", tone: "ask" });
assert.deepEqual(summarize(["allow"], undefined, true), { word: "After a run", tone: "allow" });
assert.equal(levelUse("draft"), "ask");
assert.equal(levelUse("act_undo"), "allow_undo");
assert.equal(levelUse("act"), "allow");
assert.equal(namesLine([]), "No job");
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
assert.ok(/Promise\.all\(\[floor, requireSession\(\), connPage\(c, floor\), c\.sites \? listSites\(\)\.catch\(\(\) => null\) : null, loadCaps\(\)\.catch\(\(\) => null\)\]\)/.test(page), "the page reads the floor, member, tools and caps in one round");
assert.ok(/<Suspense/.test(page), "sign-ins stream in behind a skeleton");
assert.ok(/Promise\.all\(\[\s*floor,\s*toolStepUses\(\)[^\n]*\n\s*listTrust\(\)/.test(read("dashboard/connection-page.ts")), "connPage reads floor, jobs, trust and statuses together");
// agents are gone (jobs, decided 2026-12-12): a row lists the job steps that use it, never agents
{
  const cp = read("dashboard/components/connectionPage.tsx"), page2 = read("dashboard/connection-page.ts");
  assert.ok(!/agentHref|UsePicker|Give it to|per agent/i.test(cp), "the Tools tab names no agent");
  assert.ok(!existsSync("dashboard/components/connectionUse.tsx"), "the per-agent picker is gone");
  assert.match(cp, /<StepLevel jobId=\{u\.jobId\}/, "a writing step's Ask me / Allow is the job page's own control");
  assert.ok(!/f\.grants/.test(page2), "rows are worked out from the saved jobs, not agents' grants");
  assert.ok(!/f\.grants/.test(read("app/(room)/connections/page.tsx")), "and so are the grid's tiles");
}
const grid = read("app/(room)/connections/page.tsx");
for (const gone of ["function Detail(", "function ToolRow(", "function McpPanel(", "mcpViewOf(", "SelDetail", "c.about", "`/connections?c="]) assert.ok(!grid.includes(gone), `grid page no longer has ${gone}`);
assert.ok(/redirect\(`\$\{connHref\(old\.id\)\}/.test(grid), "old ?c= links land on the connection's page");
const signIns = read("dashboard/components/connectionSignIns.tsx");
for (const prose of ["Agents may read with:", "Code may call only these", "Our own server, run in the app."]) assert.ok(!signIns.includes(prose), `sign-ins drop the prose "${prose}"`);
assert.ok(!read("dashboard/components/connectionParts.tsx").includes("c.about"), "GitHub's sign-in drops the about prose");
assert.ok(!read("dashboard/connections.ts").includes("ABILITY_WORD"), "the unused ability words are gone");

// ---- the Sign-ins tab (slice 3): each sign-in shows its job and scopes at a glance
for (const [id, srv] of Object.entries(MCP_SERVERS) as [string, McpServer][]) {
  assert.ok(srv.job && srv.job.length <= JOB_MAX, `${id}: a job of at most ${JOB_MAX} characters (${srv.job?.length})`);
  assert.ok(srv.scopeWords && srv.scopeWords.length <= SCOPE_WORDS_MAX, `${id}: scope words of at most ${SCOPE_WORDS_MAX} characters (${srv.scopeWords?.length})`);
  assert.ok(!/\.$/.test(srv.scopeWords), `${id}: scope words are a phrase, not a sentence`);
  if (srv.limitNote) assert.ok(srv.limitNote.length <= 140, `${id}: a limit note fits one short line`);
}
assert.deepEqual(scopeChips({ auth: "token", scopes: ["read_orders"] }), [], "a pasted key shows no chips");
assert.deepEqual(scopeChips({ auth: "google", scopes: ["https://www.googleapis.com/auth/gmail.readonly"] }), ["gmail.readonly"]);
assert.deepEqual(scopeChips({ auth: "oauth", scopes: ["a", "offline_access", "b", "c", "d"] }), ["a", "b", "+2 more"], "at most three chips, offline_access left out");
assert.equal(signInKind({ writeTools: [], reportTools: [] }), "read");
assert.equal(signInKind({ writeTools: [{}], reportTools: [] }), "write");
assert.equal(signInKind({ writeTools: [], reportTools: [{}] }), "write", "a report tool writes too");
assert.equal(signInState(null), "missing");
assert.equal(signInState({ connected: false, paused: false }), "new");
assert.equal(signInState({ connected: true, paused: true }), "paused");
assert.equal(signInState({ connected: true, paused: false }), "on");
{
  const own = { name: "Gmail", auth: "google", readTools: ["a"], writeTools: [] };
  const hosted = { name: "Mercury", auth: "oauth", readTools: ["a", "b"], writeTools: [{}] };
  const l = limitLines("Gmail", [own]);
  assert.ok(l[0].includes("own Gmail server") && l.some((x) => x.includes("vault")), "our own server and the vault");
  assert.ok(limitLines("Mercury", [hosted]).some((x) => x.includes("3 tools named in its code")), "a hosted server names how many tools OPERATOR calls");
  assert.deepEqual(limitLines("X", []), [], "no sign-ins, no limit lines");
  assert.ok(limitLines("S", [{ ...own, limitNote: "n1" }, { ...hosted, limitNote: "n2" }, { ...own, limitNote: "n1" }]).length <= 4, "at most four lines, notes once each");
  for (const c of CONNECTIONS) assert.ok(limitLines(c.name, signInsOf(c).map((m) => MCP_SERVERS[m])).length <= 4);
}
{
  const one = mergedLog([{ name: "A", log: [{ at: "2026-01-02" }, { at: "2026-01-01" }] }, { name: "B", log: [] }]);
  assert.equal(one[0].who, null, "one sign-in's history names no one");
  const both = mergedLog([{ name: "A", log: [{ at: "2026-01-01" }] }, { name: "B", log: [{ at: "2026-01-03" }] }]);
  assert.deepEqual(both.map((e) => e.who), ["B", "A"], "several sign-ins: newest first, each line named");
}
const parts = read("dashboard/components/connectionParts.tsx");
for (const gone of ["function GitHubDetail", "function VaultNote"]) assert.ok(!parts.includes(gone) && !signIns.includes(gone), `${gone} is gone`);
assert.ok(/scopeChips\(/.test(signIns) && /limitLines\(/.test(signIns) && /mergedLog\(/.test(signIns), "the tab uses the sign-in rules");
assert.ok(/<details className="si-more"/.test(signIns), "replace key and disconnect sit behind the row's menu");
assert.ok(!/router\.refresh\(/.test(signIns), "no router.refresh after an action");

// ---- the grid (slice 5): each tile's chips are its Tools tab's rows, counted
for (const c of CONNECTIONS) {
  const ch = tileChips(c, {});
  const ins = signInsOf(c);
  if (ins.length) {
    const rows = serverRows(ins, TOOL_LIST);
    assert.equal(ch.asks, rows.filter((r) => r.kind === "write").length, `${c.id}: asks first = its write tools`);
    assert.equal(ch.reads, rows.filter((r) => r.kind === "read").length, `${c.id}: reads = its read-only tools`);
    assert.equal(ch.hands, rows.filter((r) => r.kind === "report").length, `${c.id}: hands you = its reports`);
  }
  assert.deepEqual(ch.users, [], `${c.id}: no grants, no users`);
}
const gmailConn = CONNECTIONS.find((c) => c.id === "gmail")!;
const anyGmailTool = serverRows(signInsOf(gmailConn), TOOL_LIST).flatMap((r) => r.by)[0];
assert.ok(anyGmailTool && tileChips(gmailConn, { a1: [anyGmailTool] }).users.includes("a1"), "a job whose step holds any tool on a connection's sign-ins counts as using it");
assert.ok(tileChips(gmailConn, {}).asks >= 2, "Gmail asks first for a draft and a send");

// ---- the sidebar's Connections count (2026-12-23): the same tiles the page shows as Not set up with a saved job on them,
// read from the saved jobs' steps, never an old agent's saved setup (One Two's badge said 1 from a retired agent's Mailchimp read)
const allOff = new Proxy({}, { get: () => false }) as Parameters<typeof toConnect>[0];
const mailchimp = CONNECTIONS.find((c) => c.id === "mailchimp")!;
const mcTool = TOOL_LIST.find((t) => t.id === "mailchimp_results")!;
assert.ok(mcTool && !isSetUp(mailchimp, allOff), "Mailchimp has a read and is not set up with nothing connected");
assert.equal(toConnect(allOff, {}), 0, "no saved job uses a connection: nothing to connect");
const used = jobTools([{ jobId: "j1", job: "Job", key: "s1", step: "Step", tools: [mcTool.id], action: null, doer: null }]);
assert.deepEqual(used, { j1: [mcTool.id] }, "a job's tools are its steps' reads and actions");
assert.equal(toConnect(allOff, used), 1, "a saved job's step on a connection not set up counts once");
assert.ok(tileChips(mailchimp, used).users.length > 0, "and the page's tile names that job, so the badge and the page agree");
const layout = readFileSync("app/(room)/layout.tsx", "utf8");
assert.ok(/toConnect\(floor\.health, jobTools\(uses\)\)/.test(layout) && !/toConnect\([^)]*grants/.test(layout), "the sidebar counts from the saved jobs, not agents' grants");
for (const a of AI_KINDS) { assert.ok(isAiKind(a.kind)); assert.equal(aiHref(a.kind), `/connections/ai/${a.kind}`); assert.ok(a.line.length <= 110, `${a.kind}: one short line`); }
assert.ok(!isAiKind("shopify") && !CONNECTIONS.some((c) => (c.id as string) === "ai" || (c.id as string) === "add"), "ai and add don't clash with a connection id");
for (const gone of ["GatewayCard", "ClaudeCard", "ModelKeysCard", "LiveEventsCard", "BEHIND_THE_SCENES", "CustomDetail", "AddServerCard", "conn-detail", "Behind the scenes"]) assert.ok(!grid.includes(gone), `grid page no longer has ${gone}`);
assert.ok(/tileChips\(c, jobs\)/.test(grid) && /<Legend \/>/.test(grid), "tiles show chips from the rules, under the legend, and the jobs that use them");
assert.ok(/<details className="cg-rules">/.test(grid) && /HARD_RULES\.length/.test(grid), "the rules in code are one line that opens the list");
assert.ok(/redirect\(`\/connections\/add/.test(grid) && /redirect\(`\/connections\/\$\{sp\.s\}/.test(grid) && /if \(sp\.claude\) redirect\(aiHref\("claude"\)\)/.test(grid), "old ?s= and ?claude= links land on their pages");
assert.ok(!read("dashboard/components/CustomServers.tsx").includes("export function CustomTiles"), "the old server tiles are gone");
assert.ok(/isCustomId\(id\)\) return <CustomPage/.test(page), "a server you added opens the shared page frame");
assert.ok(existsSync("app/(room)/connections/add/page.tsx") && existsSync("app/(room)/connections/ai/[kind]/page.tsx"), "the add form and AI models have pages");
assert.ok(CORE_SECTIONS.some((s) => s.slug === "system") && /BEHIND_THE_SCENES/.test(read("app/(room)/settings/system/page.tsx")), "behind the scenes moved to Settings › System");
for (const f of ["dashboard/components/claudeKeyCard.tsx", "app/(room)/activity/page.tsx", "app/(room)/handbook/walk/[section]/page.tsx", "app/(room)/connections/find/page.tsx", "dashboard/components/customClient.tsx"]) assert.ok(!/connections#|connections\?s=/.test(read(f)), `${f}: no link to the old cards or pane`);

console.log("check:conn-glance ok");
