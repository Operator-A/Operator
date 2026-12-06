// The owner's Off / Ask me / Allow per agent and per tool (connections at a glance slice 2, decided 2026-12-05,
// docs/trust.md): what a pick changes, what needs a confirm, and that the safety floor runs before any level.
// Pure rules plus wiring read from source; no database. Run: npm run check:tool-use
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planUse, type UseDef } from "../core/tool-use-rules";
import { TOOL_LIST } from "../core/tools/catalog";

const tags: UseDef = { id: "shopify_tag", label: "Tag orders", kind: "action", becomes: "shopify.add_tags", agents: "granted" };
const annotate: UseDef = { id: "mercury_annotate", label: "Annotate", kind: "action", becomes: "mercury.annotate_transaction", agents: ["bookkeeper", "cfo"] };
const search: UseDef = { id: "gmail_search_tool", label: "Search mail", kind: "read" };
const burn: UseDef = { id: "calc_burn", label: "Burn rate", kind: "calculate" };
const report: UseDef = { id: "report_x", label: "A report", kind: "report" };
const plan = (o: Partial<Parameters<typeof planUse>[0]>) => planUse({ kind: "write", defs: [tags], agentId: "rowan", tools: [], level: null, use: "ask", ...o });
const ok = <T,>(r: T | { problem: string }): T => { assert.ok(!(r && typeof r === "object" && "problem" in r), JSON.stringify(r)); return r as T; };
const bad = (r: unknown, re: RegExp) => { assert.ok(r && typeof r === "object" && "problem" in r, JSON.stringify(r)); assert.match((r as { problem: string }).problem, re); };

// giving a write tool at Ask me: held, a card every time, and it lets the agent do more (a confirm)
{
  const p = ok(plan({ use: "ask" }));
  assert.deepEqual(p.tools, ["shopify_tag"]);
  assert.deepEqual(p.added, ["shopify_tag"]);
  assert.equal(p.level, null, "no row is already Ask me");
  assert.deepEqual(p.looser, ["gives it the action “Tag orders”"]);
}
// straight to Allow: held at Act with undo, and both the grant and the level need the confirm
{
  const p = ok(plan({ use: "allow" }));
  assert.deepEqual(p.level, { action: "shopify.add_tags", to: "act_undo" });
  assert.equal(p.looser.length, 2);
  assert.match(p.looser[1], /without asking you first, after the undo window/);
}
// Ask me to Allow on a held tool: only the level, looser
{
  const p = ok(plan({ tools: ["shopify_tag"], level: "draft", use: "allow" }));
  assert.deepEqual(p.added, []);
  assert.deepEqual(p.level, { action: "shopify.add_tags", to: "act_undo" });
  assert.equal(p.looser.length, 1);
}
// Allow to Ask me, and Off: never looser, and Off puts the level back to Ask me so nothing waits in the window
{
  const p = ok(plan({ tools: ["shopify_tag", "other"], level: "act_undo", use: "ask" }));
  assert.deepEqual(p.level, { action: "shopify.add_tags", to: "draft" });
  assert.deepEqual(p.looser, []);
  const off = ok(plan({ tools: ["shopify_tag", "other"], level: "act_undo", use: "off" }));
  assert.deepEqual(off.tools, ["other"]);
  assert.deepEqual(off.removed, ["shopify_tag"]);
  assert.deepEqual(off.level, { action: "shopify.add_tags", to: "draft" });
  assert.deepEqual(off.looser, []);
  const offAsk = ok(plan({ tools: ["shopify_tag"], level: "draft", use: "off" }));
  assert.equal(offAsk.level, null, "already Ask me: the level stays");
}
// an older Act row stays Act when the owner picks Allow again
bad(plan({ tools: ["shopify_tag"], level: "act", use: "allow" }), /already Allow/);
bad(plan({ tools: ["shopify_tag"], level: "draft", use: "ask" }), /already Ask me/);
bad(plan({ use: "off" }), /already Off/);
// a stale Allow row for a tool the agent doesn't hold: giving it at Ask me writes Ask me
assert.deepEqual(ok(plan({ level: "act_undo", use: "ask" })).level, { action: "shopify.add_tags", to: "draft" });
// a write tool code lets only some agents hold
bad(plan({ defs: [annotate], agentId: "rowan", use: "ask" }), /Only bookkeeper and cfo may hold “Annotate”. That rule is in code./);
assert.deepEqual(ok(plan({ defs: [annotate], agentId: "cfo", use: "ask" })).added, ["mercury_annotate"]);
// reads: Off or Allow, never a looser confirm, and every read behind the row is given
{
  bad(planUse({ kind: "read", defs: [search], agentId: "quinn", tools: [], level: null, use: "ask" }), /Off or Allow/);
  const p = ok(planUse({ kind: "read", defs: [search, burn, tags], agentId: "quinn", tools: [], level: null, use: "allow" }));
  assert.deepEqual(p.added, ["gmail_search_tool", "calc_burn"], "only reads and calculations, never an action, on a read row");
  assert.deepEqual(p.looser, []);
  assert.equal(p.level, null);
  bad(planUse({ kind: "read", defs: [search, burn], agentId: "quinn", tools: ["calc_burn"], level: null, use: "allow" }), /already Allow/);
  assert.deepEqual(ok(planUse({ kind: "read", defs: [search, burn], agentId: "quinn", tools: ["calc_burn", "x"], level: null, use: "off" })).tools, ["x"]);
}
// reports aren't set here, and a row with no agent tool behind it has nothing to give
bad(planUse({ kind: "report", defs: [report], agentId: "a", tools: [], level: null, use: "allow" }), /agent’s page/);
bad(planUse({ kind: "write", defs: [search], agentId: "a", tools: [], level: null, use: "ask" }), /nothing to give/);
// every catalog action names the gateway action type it becomes, so its level can be set
for (const t of TOOL_LIST.filter((x) => x.kind === "action")) assert.ok(t.becomes, `${t.id} names the action type it becomes`);

// wiring, from source
const src = (f: string) => readFileSync(f, "utf8");
const actions = src("dashboard/actions.ts");
const use = actions.slice(actions.indexOf("async function applyUse"), actions.indexOf("/** Cancels an action in its undo window."));
assert.match(use, /planUse\(/, "the server works out the change in code");
assert.match(use, /checkedDraft\(/, "the new tools are checked against code");
assert.match(use, /shopifyScopeProblem\(/, "a store action needs Shopify's scope first");
assert.match(use, /loadSpec\(agentId\)\)\?\.version !== live\.version/, "a Go live in another tab wins");
assert.match(use, /rowDefs\(CONN_BY_ID\[connId\], server, tool(, extras)?\)/, "the row is read again from code, never from the browser");
assert.ok(use.indexOf("saveSpecVersion(") < use.indexOf("setLevel("), "the tool is held before its level moves");
// the safety floor runs before the level, so Allow never skips a refusal or a cap (CLAUDE.md)
const gw = src("core/gateway/index.ts");
const prop = gw.slice(gw.indexOf("export async function propose"), gw.indexOf("// ---- Granted actions"));
assert.ok(prop.indexOf("refuseProposal(") < prop.indexOf("levelOf("), "refusals (untrusted recipient, caps, grants) run before the level");
assert.match(prop, /if \(refused\) \{[\s\S]*?return \{ status: "refused"/, "a refusal returns before any level is read");
assert.match(gw, /export async function applyTrusted[\s\S]*?applyApproved\(/, "Allow applies through the same fresh checks as a tap");
// the picker: a client part that calls the owner-only action, no router.refresh (docs/speed.md)
const picker = src("dashboard/components/connectionUse.tsx");
assert.match(picker, /^"use client";/);
assert.match(picker, /setRowUse\(/);
assert.match(picker, /useOptimistic/, "a tap shows at once");
assert.doesNotMatch(picker, /router\.refresh/);
const page = src("app/(room)/connections/[id]/page.tsx");
assert.match(page, /canSet=\{atLeast\(me\.role, "owner"\)\}/, "only the owner sees the pickers");
const agentPage = src("app/(room)/agents/[id]/page.tsx");
assert.match(agentPage, /use: me\.role === "owner" \? setAgentToolUse\.bind\(null, id\) : null/, "the agent page uses the same setting, owner only");

console.log("check:tool-use ok");
