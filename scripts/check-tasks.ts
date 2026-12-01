// The task catalog (core/task-rules.ts, core/tasks.ts, tasks/catalog.json, docs/tasks.md): task-first onboarding
// slice 1. Every task names a built-in agent pack and a department shell (or is coming soon), the tools it needs come
// from the pack's spec, a pack with a fixed-agent action names an id the gateway allows, nothing grants an action,
// the words are generic, and only core/tasks.ts reads tasks/. Pure: no database, no network.
// A pack with a fixed-agent action names that id itself (agent.id, built-in packs only) and installs under it.
// Run: npm run check:tasks
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { catalogProblems, fixedAgents, ready, taskTiles, BACK_MAX, TITLE_MAX, type Task, type TaskCatalog } from "../core/task-rules";
import type { AgentPack } from "../core/pack-rules";
import { agentPackProblems } from "../core/install-rules";
import { checkPack } from "../core/pack-upload-rules";
import { seatPlan } from "../core/pack-install-rules";
import { TOOLS } from "../core/tools/catalog";
import { brandWords } from "./lib/brand.mjs";
import { taskList } from "../core/start-rules";
import { linkShelf, matchShelf, shelfChip, taskShelf, withTools, type TaskPack } from "../core/add-task-rules";
import { markOfServer } from "../core/connection-marks";
import { readFilter } from "../core/pack-market-rules";
import type { ToolTileId } from "../core/tools-step-rules";

const catalog = JSON.parse(readFileSync("tasks/catalog.json", "utf8")) as TaskCatalog;
const packs = readdirSync("packs").map((f) => JSON.parse(readFileSync(join("packs", f), "utf8"))).filter((p): p is AgentPack => p.kind === "agent");
const byId = (id: string) => packs.find((p) => p.id === id)!;

// ---- the catalog as shipped
assert.deepEqual(catalogProblems(catalog, packs), [], "tasks/catalog.json is clean");
assert.ok(catalog.tasks.filter(ready).length >= 10, "about a dozen tasks can be picked");
assert.deepEqual(catalog.departments.map((d) => d.key), ["orders_stock", "store", "marketing", "money", "growth"], "the list's groups, in order");
for (const t of catalog.tasks) {
  assert.ok(t.title.length <= TITLE_MAX && t.back.length <= BACK_MAX, `${t.id}: short words`);
  if (!t.pack) continue;
  const p = byId(t.pack);
  // a task never grants anything: the pack's suggested actions stay toggles that start off, and its spec holds no granted action
  for (const tool of (p.spec as { tools: string[] }).tools) assert.notEqual((TOOLS as Record<string, { agents?: unknown }>)[tool]?.agents, "granted", `${t.id}: ${tool} would be granted by a task`);
}
const shopifyOnly = catalog.tasks.filter((t) => { const x = taskTiles(t, packs); return ready(t) && x.needed.length > 0 && x.needed.every((n) => n === "shopify"); }).map((t) => t.id);
assert.deepEqual(shopifyOnly, ["orders-recap", "sell-out-warning", "refund-requests", "product-copy", "discount-codes", "business-leads"], "what runs first with only Shopify connected (the lead finder reads Shopify first; Gmail only for its drafts)");
assert.deepEqual(taskTiles(catalog.tasks.find((t) => t.id === "repeat-buyers")!, packs).needed, ["shopify", "klaviyo"], "a task's needs come from its pack's playbook");
assert.deepEqual(taskTiles(catalog.tasks.find((t) => t.id === "social-posts")!, packs), { needed: [], optional: [] }, "a task coming soon reads nothing");
assert.ok(ready(catalog.tasks.find((t) => t.id === "sell-out-warning")!), "the sell-out warning is live: days of stock left (slice 4)");
assert.deepEqual(byId("stock-watcher").playbook, [{ tool: "calc_days_of_stock", input: {} }], "it reads days of stock left, worked out in code");

// fixed agent ids are the ones the gateway names
assert.deepEqual(fixedAgents(byId("bookkeeper")), [["bookkeeper", "cfo"]]);
assert.deepEqual(fixedAgents(byId("orders-clerk")), [], "a read-only pack needs no fixed id");
const ids = Object.fromEntries(catalog.tasks.flatMap((t) => { const id = t.pack ? byId(t.pack).agent.id : undefined; return id ? [[t.id, id]] : []; }));
assert.deepEqual(ids, { "email-campaign": "campaign_writer", "bank-transactions": "bookkeeper", "business-leads": "wholesale_hunter" }, "the fixed id is on the pack, not the task");
for (const p of packs) if (fixedAgents(p).length) assert.ok(p.agent.id && fixedAgents(p).every((x) => x.includes(p.agent.id!)), `${p.id}: names the id the gateway allows`);
// the pack's id is checked against the gateway: an agent pack with a fixed-agent action and no id, or the wrong one, is refused
const books = byId("bookkeeper");
assert.match(agentPackProblems({ ...books, agent: { ...books.agent, id: undefined } }).join(), /the gateway lets only bookkeeper and cfo/);
assert.match(agentPackProblems({ ...books, agent: { ...books.agent, id: "b_quinn" } }).join(), /the gateway lets only bookkeeper and cfo/);
assert.match(agentPackProblems({ ...books, agent: { ...books.agent, id: "Bad Id" } }).join(), /lowercase letters, digits and underscores/);
assert.deepEqual(agentPackProblems(books), []);
// only a built-in pack names a fixed id: an upload (or a community entry) with one is refused
assert.match(JSON.stringify(checkPack({ ...books, id: "my-books" }, "9.9.9", [])), /Only a built-in pack names a fixed agent id/);
assert.ok("pack" in checkPack({ ...byId("orders-clerk"), id: "my-orders" }, "9.9.9", []), "an upload without an id is fine");
// it installs under that id, once per business
assert.equal(seatPlan(books, { holder: "open", title: "Bookkeeping", sub: "" }, new Set(), []).agentId, "bookkeeper");
assert.equal(seatPlan(books, { holder: "open", title: "Bookkeeping", sub: "" }, new Set(), [], "Pat").agentId, "bookkeeper", "a new name keeps the fixed id");
assert.throws(() => seatPlan(books, { holder: "open", title: "Bookkeeping", sub: "" }, new Set(["bookkeeper"]), []), /already has an agent with the id bookkeeper/);
assert.equal(seatPlan(byId("orders-clerk"), { holder: "open", title: "Orders", sub: "" }, new Set(), []).agentId.length > 0, true);

// ---- refusals
const base: Task = { id: "orders-recap", title: "Morning orders recap", back: "What sold", dept: "orders_stock", pack: "orders-clerk" };
const one = (tasks: Task[], departments = catalog.departments) => catalogProblems({ departments, tasks }, packs);
const shell = [{ key: "orders_stock", name: "Orders and stock", about: "What sold" }];
assert.deepEqual(one([base], shell), []);
assert.match(one([base, base], shell).join(), /listed twice/);
assert.match(one([{ ...base, title: "x".repeat(TITLE_MAX + 1) }], shell).join(), /title of at most/);
assert.match(one([{ ...base, back: "x".repeat(BACK_MAX + 1) }], shell).join(), /at most 120/);
assert.match(one([{ ...base, dept: "nowhere" }], shell).join(), /no department nowhere/);
assert.match(one([{ ...base, pack: "no-such-pack" }], shell).join(), /no built-in agent pack/);
assert.match(one([{ ...base, pack: "finance" }], shell).join(), /no built-in agent pack/, "a department pack's id isn't an agent pack");
assert.match(catalogProblems({ departments: shell, tasks: [{ ...base, id: "books", pack: "bookkeeper" }] }, packs.map((p) => (p.id === "bookkeeper" ? { ...p, agent: { ...p.agent, id: undefined } } : p))).join(), /doesn't name one it allows/, "a fixed-agent pack without its id");
assert.match(one([{ ...base, hint: "made_up" as never }], shell).join(), /isn't a hint/);
assert.match(one([{ ...base, dept: null }], shell).join(), /needs a department/);
assert.match(one([{ ...base, pack: null, hint: "to_ship" }], shell).join(), /coming soon has no hint/);
assert.match(one([{ ...base, dept: null, pack: null }], shell).join(), /no task lands in it/);
assert.match(one([base], [...shell, { key: "Bad Key", name: "x", about: "y" }]).join(), /lowercase letters and underscores/);
assert.match(one([base, { ...base, id: "b", title: "B", pack: "bookkeeper" }, { ...base, id: "c", title: "C", pack: "bookkeeper" }], shell).join(), /same agent id bookkeeper/, "two tasks can't install one fixed id twice");

// ---- generic words, and one reader
const text = readFileSync("tasks/catalog.json", "utf8");
for (const re of brandWords()) assert.doesNotMatch(text, re, "the catalog names a business");
assert.doesNotMatch(text, /\b(coffee|roast\w*|green lots?)\b/i, "the catalog is generic");
assert.deepEqual(readdirSync("tasks"), ["catalog.json"], "tasks/ holds the catalog only");
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx|mjs)$/.test(n) ? [p] : []; });
for (const f of ["core", "agents", "dashboard", "app", "integrations", "ee", "scripts"].flatMap((d) => { try { return walk(d); } catch { return []; } })) {
  if (f === "core/tasks.ts" || f === "scripts/check-tasks.ts") continue;
  assert.doesNotMatch(readFileSync(f, "utf8"), /from "(@\/|(\.\.\/)+)tasks\//, `${f} reads tasks/: only core/tasks.ts does`);
}
assert.match(readFileSync("core/tasks.ts", "utf8"), /catalogProblems\(CATALOG, AGENT_PACKS\)/, "the app refuses a bad catalog when it loads");

// ---- add a task later (slice 5): the Packs page's Tasks filter, where the Company page's Add a task lands
{
  const list = taskList(catalog.tasks, catalog.departments, packs, new Set<ToolTileId>(["shopify"]), null);
  const taskPacks: TaskPack[] = catalog.tasks.flatMap((t) => (t.pack ? [{ task: t.id, pack: t.pack, fixedId: byId(t.pack).agent.id ?? null }] : []));
  const rowOf = (sh: ReturnType<typeof taskShelf>, id: string) => sh.groups.flatMap((g) => g.rows).find((r) => r.id === id)!;
  const empty = taskShelf(list, taskPacks, []);
  assert.deepEqual(empty.groups.map((g) => g.rows.map((r) => r.id)), list.groups.map((g) => g.rows.map((r) => r.id)), "the same list and order as Pick your tasks");
  assert.deepEqual(empty.soon, list.soon, "and the same Coming soon");
  assert.ok(empty.groups.flatMap((g) => g.rows).every((r) => r.state.kind === (r.soon ? "soon" : "add")), "nothing here yet: every live task can be added");
  assert.ok(empty.groups.flatMap((g) => g.rows).every((r) => !r.pre && r.hint === null), "no pre-checks: nothing is picked for the owner");
  const here = taskShelf(list, taskPacks, [{ id: "a_1", name: "Otto", pack: "orders-clerk" }, { id: "bookkeeper", name: "Bea", pack: null }, { id: "a_2", name: "Ghost", pack: "no-such-pack" }]);
  assert.deepEqual(rowOf(here, "orders-recap").state, { kind: "have", agentId: "a_1", name: "Otto" }, "an agent from its pack: added");
  assert.deepEqual(rowOf(here, "bank-transactions").state, { kind: "have", agentId: "bookkeeper", name: "Bea" }, "its fixed id taken (installTask would refuse): added");
  assert.equal(rowOf(here, "product-copy").state.kind, "add");
  assert.deepEqual(shelfChip(rowOf(here, "orders-recap")), { text: "Added", tone: "acc" });
  assert.deepEqual(shelfChip(rowOf(here, "product-copy")), { text: "Works now", tone: "ok" });
  assert.deepEqual(shelfChip(rowOf(here, "repeat-buyers")), { text: "Needs Klaviyo", tone: "warn" }, "a task that needs a tool can still be added; it waits");
  const soonRow = empty.groups.flatMap((g) => g.rows).find((r) => r.soon);
  if (soonRow) assert.deepEqual(shelfChip(soonRow), { text: "Coming soon", tone: null });
  const linked = linkShelf(here, (id) => `/x?agent=${id}`);
  assert.equal((rowOf(linked, "orders-recap").state as { href?: string }).href, "/x?agent=a_1", "an added task links to its agent");
  assert.equal(rowOf(linked, "product-copy").state.kind, "add");
  // each card's connections carry their marks (connection icons); a task coming soon reads nothing
  const shopify = markOfServer("shopify");
  assert.ok(shopify && shopify.kind === "glyph", "Shopify has a mark");
  const tooled = withTools(empty, (id) => (id === "orders-recap" ? [{ name: "Shopify", mark: shopify, connected: true }] : []));
  assert.deepEqual(rowOf(tooled, "orders-recap").tools, [{ name: "Shopify", mark: shopify, connected: true }]);
  assert.ok(empty.groups.flatMap((g) => g.rows).every((r) => r.tools.length === 0), "no tools until withTools");
  const shelfData = readFileSync("dashboard/taskShelf.ts", "utf8");
  assert.match(shelfData, /taskTiles\(t, AGENT_PACKS\)\.needed\.map\(\(tile\) => \(\{ name: TILE_BY_ID\[tile\]\.name, mark: TILE_BY_ID\[tile\]\.mcp \? markOfServer/, "marks come from the profiles, by each needed tile's server");
  assert.match(readFileSync("dashboard/components/taskShelf.tsx", "utf8"), /<Mark m=\{t\.mark\} size="s" \/>/, "drawn small inside the Uses row and the Needs chip");
  // search: every word in the title, line or department
  assert.deepEqual(matchShelf(empty, "").groups.length, empty.groups.length);
  assert.deepEqual(matchShelf(empty, "SELLS out").groups.flatMap((g) => g.rows.map((r) => r.id)), ["sell-out-warning"]);
  assert.ok(matchShelf(empty, "marketing").groups.every((g) => g.name === "Marketing"), "a department's name finds its tasks");
  assert.deepEqual(matchShelf(empty, "zzz nothing"), { groups: [], soon: [] });
  assert.deepEqual(matchShelf(empty, "social").soon.map((t) => t.id), ["social-posts"]);
  // ?kind=task opens the Packs page on it
  assert.equal(readFilter({ kind: "task" }, []).kind, "task");
  assert.equal(readFilter({ kind: "nope" }, []).kind, "all");
}
{
  const acts = readFileSync("dashboard/packActions.ts", "utf8");
  const fnOf = (name: string) => acts.slice(acts.indexOf(`export async function ${name}`), acts.indexOf("\n}\n", acts.indexOf(`export async function ${name}`)));
  assert.match(fnOf("pickTask"), /^export async function pickTask[^\n]*\n  const \{ me, no \} = await asRole\("owner"\)/, "Add: the owner's, checked first");
  assert.match(fnOf("pickTask"), /installTask\(id, me\.email\)[\s\S]*audit\(me, "install_task"/, "through installTask, audited");
  assert.match(fnOf("pickTask"), /href: sheetHref\(r\.deptId, "agents", r\.agentId\)/, "then the new agent's sheet");
  assert.match(fnOf("askTask"), /^export async function askTask[^\n]*\n  const \{ me, no \} = await asRole\("owner"\)/, "Ask for it: the owner's, checked first");
  assert.match(fnOf("askTask"), /if \(!t \|\| t\.pack\)/, "only a task coming soon can be asked for");
  assert.match(fnOf("askTask"), /askFor\(\{[\s\S]*audit\(me, "ask_task"/, "on the build list, audited");
  const page = readFileSync("app/(room)/packs/page.tsx", "utf8");
  assert.match(page, /shelfData\(\)/, "the Packs page reads the task list in its one round");
  assert.match(page, /tasks=\{\{ shelf, owner, pick: pickTask, ask: askTask \}\}/);
  assert.match(readFileSync("dashboard/components/packMarket.tsx", "utf8"), /\{ id: "task", label: "Tasks" \}/, "a Tasks filter");
  const shelfUi = readFileSync("dashboard/components/taskShelf.tsx", "utf8");
  assert.doesNotMatch(shelfUi, /router\.refresh/, "no refresh after an action (check:speed)");
  const company = readFileSync("app/(room)/page.tsx", "utf8");
  assert.match(company, /const ADD_TASK = packsHref\("task"\)/);
  assert.equal(company.match(/<Link href=\{ADD_TASK\}/g)?.length, 2, "Add a task on the Overview and the Departments tab");
  assert.match(readFileSync("dashboard/components/firstJob.tsx", "utf8"), /v\.phase === "offer" && !v\.rows\.length[\s\S]*packsHref\("task"\)/, "the first-run card with no pick offers the task list");
}

console.log("check:tasks ok");
