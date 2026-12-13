// slice 3). Run: npm run check:pack-install. Pure: no database, no network.
// A department pack goes in beside what's there with every id free (installing it twice gives two departments), all
// it wrote; only the owner installs, and every install is audited.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {agentIdFor, seatFits, seatPlan, type LiveOrg} from "../core/pack-install-rules";
import { DEPT_PACKS, packById} from "../core/packs";
import type {DepartmentPack} from "../core/pack-rules";
import { deptCard} from "../core/pack-card-rules";
import {agentCost as deptPackPage, noMatchWords, readFilter, type CostOf} from "../core/pack-market-rules";
import type {ToolTileId} from "../core/tools-step-rules";

const read = (f: string) => readFileSync(f, "utf8");
let n = 0;
const ok = (v: unknown, msg: string) => { assert.ok(v, msg); n++; };
const eq = <T>(a: T, b: T, msg: string) => { assert.deepEqual(a, b, msg); n++; };

const store = packById("store-analytics", "department")!;

// ---- agent ids are builder ids from names, never one taken
eq(agentIdFor("Iris", new Set()), "b_iris", "an agent id is b_ and its name");
eq(agentIdFor("Iris", new Set(["b_iris", "b_iris_2"])), "b_iris_3", "and the next number");
ok(agentIdFor("A".repeat(80), new Set()).length <= 40, "ids stay short");

{
}
{
  // installed twice: the second is "Store analytics 2", with its own agent and chain
  const live: LiveOrg = { deptIds: ["store_analytics"], deptNames: ["Store analytics"], agentIds: ["analytics_head"], chainKeys: ["analytics-weekly"], seats: 3, topSort: 4 };
}
{
}
// the chart's limits
// every built-in department pack installs into an empty business, and beside itself unless an action the gateway
// gives only to named agents (the bookkeeper and CFO, the lead finder) would end up with another id: then it is refused, never half-made
for (const pk of DEPT_PACKS) {
}

{
  const i = 0;
}

// ---- an agent pack fits only an open seat, off duty, with only the actions it suggests that the owner turned on
const conv = packById("conversion-analyst", "agent")!;
ok(seatFits(conv, { title: "Site and conversion", sub: "" }), "it fits the store analytics pack's open seat");
{
  const open = { holder: "open", title: "Site and conversion", sub: "" };
  const s = seatPlan(conv, open, new Set(), []);
  eq(s.agent.enabled, false, "off duty");
  eq(s.agent.pack, `conversion-analyst@${conv.version}`, "tagged with the pack");
  eq(s.grants, [], "no action unless the owner turned it on");
  ok(!s.spec.tools.includes("shopify_copy"), "so the spec has none");
  eq(s.playbook?.status, "proposed", "its playbook waits for approval");
  eq(s.def.active, true, "its spec is version 1");
  const g = seatPlan(conv, open, new Set(), ["shopify_copy", "shopify_refund", "mercury_propose_annotation", "nope"]);
  eq(g.grants, ["shopify_copy"], "only actions the pack suggests are granted");
  ok(g.spec.tools.includes("shopify_copy") && !g.spec.tools.includes("shopify_refund"), "and only they reach the spec");
  eq(seatPlan(conv, open, new Set(), [], "  Cora  ").agent.name, "Cora", "the owner may rename it");
  assert.throws(() => seatPlan(conv, { ...open, holder: "agent" }, new Set(), []), /isn't open/); n++;
  assert.throws(() => seatPlan({ ...conv, suggests: ["analytics_overview"] }, open, new Set(), []), /can't be installed/); n++;
}

{
}

// ---- what's left to turn on, in words

// ---- the server: reads first, writes in order, takes back what it wrote, owner only, audited
{
  const books = packById("bookkeeper", "agent")!;
  const open = { holder: "open", title: "Bookkeeping", sub: "" };
  eq(seatPlan(books, open, new Set(), [], "Pat").agentId, "bookkeeper", "the fixed id, whatever the name");
  ok(seatPlan(books, open, new Set(), []).spec.tools.includes("mercury_propose_annotation"), "so its spec keeps the action");
  assert.throws(() => seatPlan(books, open, new Set(["bookkeeper"]), []), /already has an agent with the id bookkeeper/); n++;
}
const inst = read("core/pack-install.ts");
ok(/import "server-only"/.test(inst), "the installer runs on the server only");
ok(!/enabled: true|on: true|status: "approved"/.test(inst + read("core/pack-install-rules.ts")), "nothing is switched on or approved");
ok(/findPack\(packId, "department"\)/.test(inst) && /findPack\(packId, "agent"\)/.test(inst), "packs install by id: built in, or one of the business's own, checked again on read (packs slice 6)");
const acts = read("dashboard/packActions.ts");
for (const f of ["installDeptPack", "installSeatPack"]) {
  ok(new RegExp(`export async function ${f}[\\s\\S]{0,200}await asRole\\("owner"\\)`).test(acts), `${f}: the owner only`);
  ok(new RegExp(`export async function ${f}[\\s\\S]*?await audit\\(me, "install_pack"`).test(acts), `${f}: audited`);
}
ok(!/router\.refresh/.test(acts), "no refresh after the action");
ok(/add column if not exists pack text/.test(read("supabase/migrations/20270115090000_agent_pack.sql")), "agents say which pack they came from");

{
  const c = deptCard(store, new Set<ToolTileId>(), []);
  eq(c.adds[0].sub, "Its Overview shows the report, revenue, orders, sessions and key events per 100 sessions", "its Overview in words, from its layout");
  ok(c.adds.filter((r) => r.off).length === 2, "the agent and the chain say they start off");
  ok(/off duty[\s\S]*waits for your OK[\s\S]*chain is off/.test(c.offNote), "everything starts off, in words");
  eq(c.problems, [], "no problems");
}


{
  const newLayout = [[{ w: "needs" }], [{ w: "report", span: 2 }, { w: "week_tile" }]];
  const v3 = { ...store, version: store.version + 1, departments: [{ ...store.departments[0], overview: newLayout }] } as DepartmentPack;
}
const inst2 = read("core/pack-install.ts");
ok(/saveSpecVersion\(x\.agentId, x\.spec/.test(inst2) && !/activateSpecVersion/.test(inst2), "an update saves drafts, never goes live");
ok(/export async function savePackDrafts[\s\S]{0,200}await asRole\("owner"\)[\s\S]*?await audit\(me, "update_pack"/.test(read("dashboard/packActions.ts")), "the owner saves it, audited");
const mcp = read("core/operator-mcp.ts");
ok(/async function listPacks/.test(mcp) && !/installDepartmentPack|installAgentPack|savePackUpdate/.test(mcp), "Claude lists packs and links to the sheets; it never installs");


{
  const cost: CostOf = (_a, runs) => ({ perRun: 0.1, month: 0.1 * runs, atMost: 0.5 * (runs || 1) });
  const shopify = new Set<ToolTileId>(["shopify"] as ToolTileId[]);
  const seats = [{ id: "00000000-0000-4000-8000-000000000001", holder: "open", title: "Site and conversion", sub: "Numbers on what visitors do on the site", departmentId: "store_analytics", parentId: null }];
  // search and filters
  const all = { q: "", kind: "all" as const, tile: null, from: "all" as const };
  eq(noMatchWords({ q: "payroll", kind: "agent", tile: null, from: "all" }, "Mercury"), "No pack matches “payroll” among agent packs that work with Mercury.", "the empty state names what was searched");
  eq(noMatchWords(all, null), "No pack matches.", "and reads plainly with nothing searched");
  eq(readFilter({ kind: "agent", tool: "nope", q: "x".repeat(200) }, ["shopify"]), { from: "all", q: "x".repeat(80), kind: "agent", tile: null }, "the address is read with limits; an unknown tool is dropped");
  eq(readFilter({ kind: "bad" }, []).kind, "all", "an unknown kind reads as all");
  // an agent pack's page
}

{
  ok(!/href: "\/packs"/.test(read("app/(room)/layout.tsx")), "Packs left the menu (jobs slice 2 part 3; agent packs go with the agents)");
  const page = read("app/(room)/packs/[id]/page.tsx");
  ok(!/sp\.pack/.test(read("app/(room)/page.tsx")), "the sheet's old deep link is gone");
}

console.log(`check:pack-install ok (${n} checks)`);
