// First-run setup (docs/setup.md, task-first onboarding slice 3, decided 2026-11-30; tools-first onboarding slice 1,
// decided 2026-12-06; slice 2 Your AI): Your tools, Your AI, Brand book, Pick your tasks, First run, then the Company page. Checks the setup row, the task list, the free first run and the wiring.
// Pure: reads files, no database. Run: npm run check:setup
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import {
  FACT_TOPICS, FIRST_RUN_FREE_MS, NAME_MAX, NO_SETUP, SETUP_AGENT, SETUP_HANDOFF, SETUP_TEMPLATE, STAGES, STAGE_WORDS,
  cleanFact, cleanName, cleanSite, factsLine, freeSetupOpen, needsSetup, readPicked, readSetupState, readStage, readStore,
  brandStepOpen, readUses, setupRunBlock, shownStage, stageOf, stageProgress,
} from "../core/setup-rules";
import { AI_APPS, aiNote, aiSteps, aiWho } from "../core/ai-connect-rules";
import { agentsWord, crewSummary, deptsWord, hintWords, moreWhy, pickLists, prechecked, readPicks, taskList } from "../core/start-rules";
import { storeNumbers } from "../core/snapshot-rules";
import { businessLines } from "../core/business-rules";
import { installRows, ontoSetup } from "../core/install-rules";
import { mergePacks, packProblems, type DepartmentPack } from "../core/pack-rules";
import { AGENT_PACKS } from "../core/packs";
import { DEPT_SHELLS, TASKS } from "../core/tasks";
import { OPERATOR_VERSION } from "../core/version";
import { modelDef } from "../integrations/models";
import { CACHE_READ, CACHE_WRITE, costUsd } from "../integrations/anthropic";
import { TILE_BY_ID, TOOL_TILES, setupConnectHref, type ToolTileId } from "../core/tools-step-rules";

const read = (f: string) => readFileSync(f, "utf8");
const tpl = (id: string) => JSON.parse(read(`packs/${id}.json`)) as DepartmentPack;
const deptIds = readdirSync("packs").filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).filter((id) => id !== SETUP_TEMPLATE && tpl(id).kind === "department");
const problem = (r: unknown) => (r && typeof r === "object" && "problem" in r ? (r as { problem: string }).problem : null);

// ---- facts: agents read known facts only, as background
assert.equal(cleanFact("  Sells   candles.\n "), "Sells candles");
assert.equal(cleanFact("a\u0000b"), "a b", "control characters go");
assert.equal(cleanFact(""), null);
const facts = [{ topic: "sells" as const, text: "Candles", state: "known" as const }, { topic: "channels" as const, text: "From a page", state: "suggested" as const }];
const line = factsLine(facts)!;
assert.match(line, /Sells: Candles/);
assert.doesNotMatch(line, /From a page/, "an old suggestion never counts");
assert.match(line, /never a claim about a product/);
assert.equal(factsLine([facts[1]]), null);
assert.match(businessLines({ name: "Acme", about: null, ownerName: null, facts: line }), /You work for Acme\. What the business has told us/);
assert.doesNotMatch(businessLines({ name: "Acme", about: null, ownerName: null }), /told us/);
{
  const mig = readdirSync("supabase/migrations").find((f) => f.endsWith("_business_facts.sql"))!;
  const topics = [...(/topic in \(([^)]*)\)/.exec(read(`supabase/migrations/${mig}`))?.[1] ?? "").matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual(topics, [...FACT_TOPICS], "business_facts.topic allows exactly FACT_TOPICS");
}

// ---- Your tools: a name and, if given, a website (kept as words, never fetched)
assert.equal(cleanName("  Acme\n Candles "), "Acme Candles");
assert.match(problem(cleanName("   "))!, /name/);
assert.match(problem(cleanName("x".repeat(NAME_MAX + 1)))!, /at most 80/);
assert.equal(cleanName("x".repeat(NAME_MAX)), "x".repeat(NAME_MAX));
assert.equal(cleanSite(""), null, "the website is optional");
assert.equal(cleanSite("https://Acme-Candles.com/"), "acme-candles.com");
assert.equal(cleanSite("http://shop.acme.co.uk/pages/about?ref=x#top"), "shop.acme.co.uk/pages/about", "query and fragment dropped");
for (const bad of ["not a site", "javascript:alert(1)", "acme", "https://", "a b.com", "x".repeat(201) + ".com", "acme.com/<script>"]) assert.ok(problem(cleanSite(bad)), `refused: ${bad.slice(0, 30)}`);

// ---- the steps: one on screen at a time, kept in the setup row
assert.deepEqual([...STAGES], ["tools", "ai", "brand", "tasks", "first"], "the tools first, then your AI, then the brand book, then tasks (decided 2026-12-06)");
assert.deepEqual(STAGES.map((s) => STAGE_WORDS[s]), ["Your tools", "Your AI", "Your handbook", "Pick your tasks", "First run"], "the brand book step is Your handbook (handbook slice 1)");
assert.deepEqual(STAGES.map(stageProgress), [10, 30, 50, 70, 90]);
assert.equal(stageOf("brand"), "3 of 5", "the walk's top line in setup");
assert.equal(stageOf("tools"), "1 of 5"); assert.equal(stageOf("first"), "5 of 5");
assert.equal(readStage("ai"), "ai"); assert.equal(shownStage({ stage: "ai", wrapUp: false }), "ai");
assert.equal(brandStepOpen({ done: false, stage: "ai" }), false, "Finish later never moves a founder on Your AI");

// ---- Your AI (tools-first onboarding slice 2): click by click for each app, naming the business
assert.deepEqual([...AI_APPS], ["claude", "chatgpt"]);
for (const app of AI_APPS) {
  const st = aiSteps(app, "Acme Candles");
  assert.equal(st.length, 4, `${app}: four steps`);
  assert.match(st.at(-1)!, /names Acme Candles and tap Allow/, `${app}: check the sign-in names the business, then Allow`);
  assert.ok(st.some((x) => /paste the address below/.test(x)), `${app}: paste the address`);
  assert.match(aiSteps(app, "  ").at(-1)!, /names your business/, `${app}: a business with no name yet`);
}
assert.match(aiSteps("claude", "x")[0], /Settings, then Connectors, and tap Add custom connector/);
assert.match(aiSteps("chatgpt", "x")[0], /Plugins, tap the plus button, then Add custom MCP server/);
assert.equal(aiNote("claude"), null);
assert.match(aiNote("chatgpt")!, /Business, Enterprise or Edu/, "ChatGPT's plan limit is said up front");
assert.equal(aiWho("Claude"), "Claude"); assert.equal(aiWho("claude.ai"), "Claude"); assert.equal(aiWho("ChatGPT"), "ChatGPT"); assert.equal(aiWho("OpenAI connector"), "ChatGPT");
assert.equal(aiWho("Cursor"), "Your AI", "another app is named plainly, never by its own words"); assert.equal(aiWho(null), null); assert.equal(aiWho(""), null);
assert.doesNotMatch(read("core/ai-connect-rules.ts"), /^import /m, "the rules stay pure: no imports");
for (const old of ["welcome", "business", "company", undefined, null, "", 2, { stage: "tasks" }]) assert.equal(readStage(old), "tools", `an old or unknown step (${String(old)}) opens on Your tools`);
// the tools ticked: known tiles only, each once, in tile order
assert.deepEqual(readUses(["klaviyo", "shopify", "shopify", "nope", 3, null]), ["shopify", "klaviyo"]);
assert.deepEqual(readUses("shopify"), []); assert.deepEqual(readUses(undefined), []);
assert.deepEqual(readUses({ 0: "shopify" }), []); assert.deepEqual(readUses([]), []); assert.deepEqual(readUses(["nope", "x"]), []);
assert.deepEqual(readSetupState({ uses: ["meta", "x"] }).uses, ["meta"]);
assert.deepEqual(NO_SETUP.uses, []);
// where a tile's Connect goes from setup: a sign-in comes back to /start, a key is pasted on Connections, Shopify's form is here
assert.equal(setupConnectHref(TILE_BY_ID.shopify), null, "Shopify's key form is drawn on /start");
assert.equal(setupConnectHref(TILE_BY_ID.klaviyo), "/connections/klaviyo/connect?from=start");
assert.equal(setupConnectHref(TILE_BY_ID.mercury), "/connections/mercury/connect?from=start");
assert.equal(setupConnectHref(TILE_BY_ID.analytics), "/connections/ga4/connect?from=start");
assert.equal(setupConnectHref(TILE_BY_ID.analytics, true), "/connections?c=ga4&from=start", "a property to pick is picked on Connections");
for (const id of ["stripe", "mailchimp", "hubspot", "woo"] as const) assert.equal(setupConnectHref(TILE_BY_ID[id]), `/connections?c=${TILE_BY_ID[id].mcp}&from=start`, `${id}'s key is pasted on Connections`);
for (const t of TOOL_TILES) { const h = setupConnectHref(t); assert.ok(h === null || /^\/connections[/?]/.test(h), `${t.id}: Connect stays inside OPERATOR`); }
// the walk counts as setup only while setup's Brand book step is open
assert.equal(brandStepOpen({ done: false, stage: "brand" }), true);
assert.equal(brandStepOpen({ done: false, stage: "tasks" }), false);
assert.equal(brandStepOpen({ done: false, stage: "tools" }), false, "Finish later never moves a founder on Your tools");
assert.equal(brandStepOpen({ done: true, stage: "brand" }), false, "after setup the walk is just the walk");
assert.equal(readStage("tasks"), "tasks");
assert.equal(shownStage({ stage: "tasks", wrapUp: true }), "first", "once the picks are installed, First run");
assert.equal(shownStage({ stage: "first", wrapUp: false }), "tasks", "never First run before the picks are installed");
assert.equal(shownStage({ stage: "tasks", wrapUp: false }), "tasks");
assert.equal(shownStage({ stage: "tools", wrapUp: true }), "first");
// the old flow's Brand book came after First run: a business saved there is past First run, so /start lets it go
assert.equal(readSetupState({ done: true, offer: true, wrapUp: true, stage: "brand" }).wrapUp, false, "the old last step reads as finished");
assert.equal(readSetupState({ done: true, offer: true, wrapUp: true, stage: "first" }).wrapUp, true, "First run still holds");
assert.equal(shownStage({ stage: "tools", wrapUp: false }), "tools");
assert.equal(shownStage({ stage: "first", wrapUp: true }), "first");
assert.equal(shownStage({ stage: "brand", wrapUp: false }), "brand", "the Brand book comes before the picks (decided 2026-12-06)");
assert.equal(readStage("brand"), "brand");

// ---- the setup row reads back checked
assert.deepEqual(readSetupState(null), NO_SETUP);
assert.deepEqual(readSetupState("junk"), NO_SETUP);
assert.equal(readSetupState({ stage: "company" }).stage, "tools", "a business mid-interview starts again on Your tools");
assert.equal(readSetupState({ stage: "welcome" }).stage, "tools", "a business on the old Welcome opens on Your tools");
assert.equal(readSetupState({ done: true, offer: true, wrapUp: true }).wrapUp, true);
assert.equal(readSetupState({ done: false, offer: true, wrapUp: true }).wrapUp, false, "only after the picks are installed");
assert.equal(readSetupState({ done: true, offer: false, wrapUp: true }).wrapUp, false, "only when a first run was offered");
assert.equal(readSetupState({ offer: "yes" }).offer, false, "only true offers");
assert.deepEqual(readSetupState({ firstJob: { agentId: "order_recap", at: "2026-11-30T20:00:00Z" } }).firstJob, { agentId: "order_recap", at: "2026-11-30T20:00:00Z" });
assert.equal(readSetupState({ firstJob: { agentId: "Bad Id!", at: "2026-11-30" } }).firstJob, null);
assert.equal(readSetupState({ firstJob: { agentId: "order_recap", at: "not a date" } }).firstJob, null);
assert.deepEqual(readPicked([{ task: "orders-recap", agent: "order_recap" }, { task: "orders-recap", agent: "other" }, { task: "Bad!", agent: "x_y" }, { task: "refund-requests", agent: "Bad Agent" }, "junk"]), [{ task: "orders-recap", agent: "order_recap" }], "each task once, well-shaped ids only");
assert.deepEqual(readStore({ orders: 12.4, toShip: 3, repeatPct: 40 }), { orders: 12, toShip: 3, repeatPct: 40 });
assert.deepEqual(readStore({ orders: 5, toShip: "x", repeatPct: 0 }), { orders: 5, toShip: null, repeatPct: 0 }, "an unknown to-ship count is null, not zero");
for (const bad of [null, {}, { orders: -1, repeatPct: 0 }, { orders: 3, repeatPct: 101 }, { orders: Infinity, repeatPct: 1 }]) assert.equal(readStore(bad), null);
assert.deepEqual(storeNumbers([{ total: 20, repeat: true }, { total: 30, repeat: false }, { total: Number.NaN, repeat: true }, { total: 10, repeat: false }], 2), { orders: 3, toShip: 2, repeatPct: 33 }, "counted in code; a bad total is left out");
assert.deepEqual(storeNumbers([], null), { orders: 0, toShip: null, repeatPct: 0 });

// ---- who goes to setup: a new business, never one with a crew
assert.equal(needsSetup({ done: false, departments: 0, agentIds: [] }), true, "a brand-new business");
assert.equal(needsSetup({ done: false, departments: 0, agentIds: [SETUP_AGENT] }), true, "only Avery, from the snapshot");
assert.equal(needsSetup({ done: false, departments: 2, agentIds: [SETUP_AGENT, "cfo"] }), false, "a business with a crew never");
assert.equal(needsSetup({ done: false, departments: 0, agentIds: ["scratch"] }), false, "an agent the owner built: not new");
assert.equal(needsSetup({ done: true, departments: 0, agentIds: [SETUP_AGENT] }), false);
assert.ok(!/https?:|Shopify|Klaviyo|Mercury/.test(SETUP_HANDOFF) && SETUP_HANDOFF.length < 200, "the hand-off line is code's own words");

// ---- Pick your tasks: the list, worked out in code
const none = new Set<ToolTileId>(), shop = new Set<ToolTileId>(["shopify"]);
const store = { orders: 10, toShip: 3, repeatPct: 40 };
{
  const { groups, soon } = taskList(TASKS, DEPT_SHELLS, AGENT_PACKS, shop, store);
  assert.deepEqual(groups.map((g) => g.key), DEPT_SHELLS.map((s) => s.key).filter((k) => TASKS.some((t) => t.dept === k)), "grouped by department in catalog order");
  assert.deepEqual(soon.map((s) => s.id), TASKS.filter((t) => !t.dept).map((t) => t.id), "tasks with no department yet sit on the Coming soon row");
  const rows = groups.flatMap((g) => g.rows);
  assert.equal(rows.length, TASKS.filter((t) => t.dept).length, "every task with a department shows once");
  for (const g of groups) {
    const rank = g.rows.map((r) => (r.soon ? 2 : r.needs.length ? 1 : 0));
    assert.deepEqual(rank, [...rank].sort(), `${g.key}: ready first, then needs a tool, then coming soon`);
  }
  for (const r of rows) {
    assert.ok(!r.needs.includes("Shopify"), `${r.id}: Shopify is connected, so it's never named as needed`);
    if (r.soon) assert.deepEqual([r.needs, r.hint, r.pre], [[], null, false], `${r.id}: coming soon needs nothing, hints nothing`);
    // suggested from the tools connected (decided 2026-12-06): pre-checked when it uses a tool and every tool it needs is in
    assert.equal(r.pre, !r.soon && r.uses.length > 0 && !r.missing.length, `${r.id}: pre-checked exactly when its tools are all connected`);
    assert.deepEqual(r.needs, r.missing.map((id) => TILE_BY_ID[id as ToolTileId].name), `${r.id}: needs names the missing tiles`);
    assert.ok(r.missing.every((id) => !shop.has(id as ToolTileId)), `${r.id}: a connected tool is never missing`);
  }
  assert.ok(rows.some((r) => r.pre && r.uses.join() === "Shopify"), "Shopify connected: its tasks are pre-checked");
  assert.ok(rows.filter((r) => !r.soon && !r.uses.length).every((r) => !r.pre), "a task that needs no outside tool is suggested but never pre-checked");
  const hinted = rows.filter((r) => r.hint);
  assert.ok(hinted.length >= 2, "the store's numbers point to tasks");
  assert.deepEqual(prechecked(groups), rows.filter((r) => r.pre).map((r) => r.id));
  for (const r of hinted) assert.match(r.hint!, /^(3 orders waiting to ship|40% of orders are repeat)$/, "hints are counts only, never a name from the store");
  const noStore = taskList(TASKS, DEPT_SHELLS, AGENT_PACKS, none, null);
  assert.deepEqual(prechecked(noStore.groups), [], "nothing connected: nothing pre-checked");

  // Suggested for your tools, and More tasks by the tool they need, ticked tools first
  const tiles = TOOL_TILES.map((t) => t.id);
  const lists = pickLists(groups, [], tiles);
  assert.ok(lists.suggested.every((r) => !r.soon && !r.missing.length), "suggested: every tool connected");
  assert.ok(lists.more.every((r) => !r.soon && r.missing.length && r.missing.includes(r.tool)), "more: needs a tool, and names one it needs");
  assert.equal(lists.suggested.length + lists.more.length, rows.filter((r) => !r.soon).length, "every live task shows once");
  assert.deepEqual(lists.more.map((r) => tiles.indexOf(r.tool as ToolTileId)), [...lists.more.map((r) => tiles.indexOf(r.tool as ToolTileId))].sort((x, y) => x - y), "with nothing ticked, in tile order");
  const meta = lists.more.find((r) => r.missing.includes("meta"));
  assert.ok(meta, "the catalog has a task that needs Meta Ads (the ticked-first test below needs one)");
  {
    const ticked = pickLists(groups, ["meta"], tiles);
    assert.equal(ticked.more[0].tool, "meta", "a tool ticked on Your tools comes first");
    assert.equal(moreWhy(ticked.more[0]), `Needs ${ticked.more[0].needs.join(" and ")}, which you ticked`);
    assert.ok(ticked.more.filter((r) => r.tool !== "meta").every((r) => !r.ticked));
  }
  assert.equal(moreWhy({ needs: ["Mercury"], ticked: false }), "Needs Mercury");
  // a task that needs two missing tools leads with the one the founder ticked
  const two = pickLists(taskList(TASKS, DEPT_SHELLS, AGENT_PACKS, none, null).groups, ["analytics"], tiles).more.find((r) => r.missing.length > 1 && r.missing.includes("analytics"));
  assert.ok(two, "the catalog has a task needing two tools, one of them Google Analytics");
  assert.equal(two.tool, "analytics"); assert.equal(two.ticked, true);
  assert.equal(moreWhy(two), `Needs ${two.needs.join(" and ")}, which you ticked`);
  const bare = pickLists(noStore.groups, [], tiles);
  assert.ok(bare.suggested.every((r) => !r.uses.length), "nothing connected: only tasks needing no tool are suggested");
  assert.ok(bare.more.length > 0, "and the rest wait under More tasks, each with a Connect");
  assert.ok(noStore.groups.flatMap((g) => g.rows).some((r) => r.needs.includes("Shopify")), "without Shopify, the tasks that read it say so");
}
assert.equal(hintWords("to_ship", { orders: 4, toShip: 1, repeatPct: 0 }), "1 order waiting to ship");
assert.equal(hintWords("to_ship", { orders: 4, toShip: 1234, repeatPct: 0 }), "1,234 orders waiting to ship");
assert.equal(hintWords("to_ship", { orders: 4, toShip: 0, repeatPct: 0 }), null, "zero shows nothing");
assert.equal(hintWords("to_ship", { orders: 4, toShip: null, repeatPct: 0 }), null);
assert.equal(hintWords("repeat_share", { orders: 0, toShip: 0, repeatPct: 50 }), null, "no orders: no share");
assert.equal(hintWords("repeat_share", { orders: 9, toShip: 0, repeatPct: 0 }), null);
assert.equal(hintWords(undefined, store), null);
assert.equal(hintWords("to_ship", null), null);
{
  const { groups } = taskList(TASKS, DEPT_SHELLS, AGENT_PACKS, shop, store);
  const rows = groups.flatMap((g) => g.rows), ok = rows.filter((r) => !r.soon), later = rows.find((r) => r.soon);
  const [a, b] = [ok[0], ok[ok.length - 1]];
  assert.deepEqual(readPicks([b.id, a.id, a.id], groups), { ids: [a.id, b.id] }, "picks in list order, each once");
  assert.match(problem(readPicks([], groups))!, /at least one/);
  assert.match(problem(readPicks(["made-up"], groups))!, /isn’t on the list/);
  assert.match(problem(readPicks("orders-recap", groups))!, /Pick from the list/);
  assert.match(problem(readPicks(Array(41).fill(a.id), groups))!, /Pick from the list/);
  if (later) assert.match(problem(readPicks([later.id], groups))!, /coming soon/);
  for (const s of TASKS.filter((t) => !t.dept)) assert.ok(problem(readPicks([s.id], groups)), `${s.id} can't be picked`);

  const crew = crewSummary([a.id, b.id], groups);
  assert.equal(crew.agents, 2);
  assert.equal(crew.depts, groups.find((g) => g.rows.includes(a))!.key === groups.find((g) => g.rows.includes(b))!.key ? 1 : 2);
  assert.deepEqual(crew.rows.map((r) => r.title), [a.title, b.title]);
  const needy = taskList(TASKS, DEPT_SHELLS, AGENT_PACKS, none, null).groups;
  const two = needy.flatMap((g) => g.rows).filter((r) => r.needs.length).slice(0, 2);
  const c2 = crewSummary(two.map((r) => r.id), needy);
  const names = [...new Set(two.flatMap((r) => r.needs))];
  assert.equal(c2.needsLine, `You’ll connect ${names.join(" and ")} on the next step. Those agents wait until then.`, "each tool named once");
  assert.equal(crewSummary([], groups).needsLine, null);
  assert.deepEqual([agentsWord(1), agentsWord(3), deptsWord(1), deptsWord(2)], ["1 agent", "3 agents", "in 1 department", "in 2 departments"]);
}

// ---- the free first run: only the snapshot and the agent the founder picked, while First run is open
const T = Date.parse("2026-11-30T20:00:00Z");
const fj = { agentId: "order_recap", at: new Date(T).toISOString() };
assert.equal(freeSetupOpen({ done: false, wrapUp: false, firstJob: null }, T), true, "before the picks are installed");
assert.equal(freeSetupOpen({ done: true, wrapUp: true, firstJob: fj }, T + 5 * 3600e3), true, "until Go to your Company page");
assert.equal(freeSetupOpen({ done: true, wrapUp: false, firstJob: fj }, T + FIRST_RUN_FREE_MS - 1), true, "left First run early: still the first hour");
assert.equal(freeSetupOpen({ done: true, wrapUp: false, firstJob: fj }, T + FIRST_RUN_FREE_MS), false, "then it isn't");
assert.equal(freeSetupOpen({ done: true, wrapUp: false, firstJob: null }, T), false, "Skip to the Company page with no first run");
const open = { wrapUp: true, firstJob: fj };
assert.equal(setupRunBlock({ agentId: SETUP_AGENT, enabled: false, departments: 0, state: NO_SETUP }), null, "the snapshot, before any department");
assert.ok(setupRunBlock({ agentId: SETUP_AGENT, enabled: true, departments: 2, state: NO_SETUP }), "never Avery once departments exist, unless picked");
assert.equal(setupRunBlock({ agentId: "order_recap", enabled: true, departments: 2, state: open }), null, "the picked agent, on duty, while First run is open");
assert.ok(setupRunBlock({ agentId: "order_recap", enabled: false, departments: 2, state: open }), "off duty: no");
assert.ok(setupRunBlock({ agentId: "refund_desk", enabled: true, departments: 2, state: open }), "another agent: no");
assert.ok(setupRunBlock({ agentId: "order_recap", enabled: true, departments: 2, state: { wrapUp: false, firstJob: fj } }), "after Go to your Company page: no");
assert.ok(setupRunBlock({ agentId: "order_recap", enabled: true, departments: 2, state: { wrapUp: true, firstJob: null } }), "nothing picked yet: no");

// ---- installing beside the Chief of Staff the snapshot installed: her rows stay, the flow gets a new version
for (const id of [SETUP_TEMPLATE, ...deptIds]) assert.deepEqual(packProblems(tpl(id), OPERATOR_VERSION), [], `${id} is a valid pack`);
{
  let n = 0;
  const all = installRows("x", mergePacks([tpl(SETUP_TEMPLATE), tpl(deptIds[0])]), () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`);
  const onto = ontoSetup(all, { agent: SETUP_AGENT, flowVersion: 3 });
  assert.ok(all.agents.some((a) => a.id === SETUP_AGENT));
  assert.ok(!onto.agents.some((a) => a.id === SETUP_AGENT), "her agent isn't inserted again");
  assert.ok(!onto.agent_defs.some((d) => d.agent_id === SETUP_AGENT) && !onto.agent_playbooks.some((p) => p.agent_id === SETUP_AGENT) && !onto.seats.some((s) => s.agent_id === SETUP_AGENT));
  assert.equal(onto.crew_flow[0].version, 4, "the merged chains go in as the next version");
  assert.ok(onto.seats.every((s) => s.parent_id === null || onto.seats.some((p) => p.id === s.parent_id)), "no seat hangs from one that isn't inserted");
}

// ---- prompt caching is billed at its own rates (the runner's cost check and call use one output limit)
{
  const id = "claude-sonnet-5-5", m = modelDef(id)!;
  assert.ok(m, `${id} is a model`);
  assert.equal(CACHE_WRITE, 1.25); assert.equal(CACHE_READ, 0.1);
  assert.equal(costUsd(id, 10000, 0), Number((10000 * m.in).toFixed(4)));
  assert.equal(costUsd(id, 10000, 1000, 0, { read: 9000 }), Number(((1000 + 9000 * 0.1) * m.in + 1000 * m.out).toFixed(4)));
  assert.equal(costUsd(id, 10000, 0, 0, { write: 10000 }), Number((10000 * 1.25 * m.in).toFixed(4)));
  const runner = read("core/runner.ts"), llm = read("integrations/llm.ts");
  assert.match(llm, /cache_control: \{ type: "ephemeral" \}/);
  assert.match(llm, /max_tokens: req\.maxOut,/);
  assert.match(runner, /const worst = lastCached \? costUsd\(spec\.model, lastIn \+ added, maxOut, 0, \{ read: lastIn, write: added \}\) : costUsd\(spec\.model, lastIn \+ 3000, maxOut\)/);
  assert.match(runner, /llm\.turn\(\{ model: spec\.model, maxOut,/);
  assert.match(runner, /costUsd\(billed, tin, tout, res\.usage\.searches, \{ write: res\.usage\.cacheWrite, read: res\.usage\.cacheRead \}\)/);
}

// ---- the wiring the rules depend on
{
  const runs = read("core/runs.ts"), credits = read("ee/credits.ts"), room = read("app/(room)/page.tsx"), page = read("app/start/page.tsx");
  const acts = read("dashboard/setupActions.ts"), actions = read("dashboard/actions.ts"), setup = read("core/setup.ts"), ui = read("dashboard/components/setup.tsx");
  assert.match(runs, /if \(trigger === "setup"\) \{[\s\S]{0,600}setupRunBlock\(\{ agentId, enabled: !!agent\.enabled, departments: depts\.count \?\? 0,/, "a setup run is held to setupRunBlock");
  assert.match(credits, /setupFreeOpen\(\)/, "the free allowance asks setupFreeOpen");
  assert.match(setup, /export async function setupFreeOpen[\s\S]{0,200}freeSetupOpen\(/);
  assert.match(room, /Promise\.all\(\[getFloor\(\), settingUp\(\)[\s\S]*?if \(setup\) redirect\("\/start"\);/, "the Company page sends a business mid-setup to /start, a part-installed pick included");
  assert.match(setup, /export async function settingUp[\s\S]{0,300}picked\.length > 0/);
  assert.match(page, /if \(!setting && !state\.wrapUp\) redirect\("\/"\)/, "/start keeps the founder through First run");
  assert.match(page, /jobFloor\(health\)\.then\(firstJobView\)/, "First run reads a small floor, not getFloor");
  assert.match(page, /action=\{setupToCompany\} follow>Go to your Company page/, "First run ends on the Company page");
  assert.match(page, /if \(!rows\.some\(\(r\) => r\.ready\)\) return <WaitingRun/, "with nothing ready, First run says each waits on a tool and moves on (no dead end)");
  assert.doesNotMatch(page, /setupToBrand|Next: your brand book/, "the brand book is no longer after First run");
  {
    const at = ['stage === "tools" && <Tools ', 'stage === "ai" && <Ai ', 'stage === "brand" && <Brand ', 'stage === "tasks" && <Tasks '].map((x) => page.indexOf(x));
    assert.ok(at.every((i) => i >= 0) && at.every((i, k) => k === 0 || at[k - 1] < i), "Your tools, then Your AI, then Brand book, then Pick your tasks");
    // Your AI: the steps, the member's own connection, a read-only status poll, and one action on to the Brand book
    assert.match(page, /<AiStep address=\{view\.address\} apps=\{view\.apps\} business=\{name\} who=\{aiWho\(app\)\} poll=\{myAppStatus\} next=\{setupAiDone\} owner=\{owner\} \/>/);
    const ai = read("dashboard/components/aiConnect.tsx");
    assert.match(ai, /if \(!poll \|\| who\) return;/, "the status stops asking once connected (and on Settings, never asks)");
    assert.match(ai, /document\.visibilityState !== "visible"\) return;/, "and doesn't ask from a hidden tab");
    assert.match(ai, /if \(Date\.now\(\) > until \|\| document\.visibilityState !== "visible"\) return;/, "and rests after a while, and in a hidden tab");
    assert.match(ai, /const back = \(\) => \{ if \(document\.visibilityState === "visible"\) \{ until = Date\.now\(\) \+ POLL_FOR_MS; void ask\(\); \} \};/, "coming back from the AI app asks at once");
    assert.match(ai, /return \(\) => \{ window\.clearInterval\(id\); document\.removeEventListener\("visibilitychange", back\); \};/, "and stops when the step goes");
    assert.match(ai, /const POLL_MS = 4000, POLL_FOR_MS = 20 \* 60e3;/, "every 4 seconds, for 20 minutes at a time (docs/setup.md)");
    assert.match(ai, /onClick=\{go\}>\{busy \? "Saving…" : "Next: your brand book"\}<\/button>[\s\S]{0,120}onClick=\{go\}>Skip for now/, "Next and Skip both go on through setupAiDone");
    assert.match(read("app/(room)/settings/apps/page.tsx"), /const \[tz, me, biz, apps, ai\] = await Promise\.all\(\[/, "Connected apps reads in one round");
    assert.doesNotMatch(ai, /router\.refresh|useRouter/, "no page refresh: only the status line changes (docs/speed.md)");
    const mcpActs = read("dashboard/mcpActions.ts");
    assert.match(mcpActs, /export async function myAppStatus\(\)[^\n]*\{\n  const \{ me, no \} = await asRole\("viewer"\)[\s\S]{0,160}aiWho\(await myApp\(me\)\)/, "the status reads only the member's own connection, by app");
    assert.match(read("core/operator-mcp.ts"), /export async function myApp[\s\S]{0,200}\.eq\("member_id", me\.id\)\.is\("revoked_at", null\)\.not\("access_hash", "is", null\)/, "a live grant of this member only");
    // Settings > Connected apps shows the same steps (the one-line Claude guide is gone)
    const apps = read("app/(room)/settings/apps/page.tsx");
    assert.match(apps, /<AiConnect address=\{ai\.address\} apps=\{ai\.apps\}/);
    assert.doesNotMatch(apps, /To connect Claude: in Claude/, "the old one-line guide went");
    assert.match(read("dashboard/aiConnect.ts"), /address: `\$\{origin\}\$\{MCP_PATH\}`/, "the address is this OPERATOR's own MCP server");
  }
  {
    const form = read("dashboard/components/setup.tsx");
    assert.match(form, /await keep\(on\);[\s\S]{0,120}window\.location\.assign\(href\)/, "the ticks are saved before a Connect leaves /start");
    assert.match(form, /t\.state === "connected" \|\| t\.state === "paused" \|\| uses\.includes\(t\.id\)/, "connected and paused tools start ticked, so Reconnect shows");
    assert.match(form, /disabled=\{!owner \|\| isOn \|\| busy\}/, "a connected tool can't be unticked");
    assert.match(form, /!tools\.some\(\(x\) => x\.id === "shopify" && x\.state === "connected"\)/, "Shopify's key form closes once it connects");
    assert.match(read("app/(room)/connections/page.tsx"), /if \(sp\.from === "start"\) q\.set\("from", "start"\)/, "the way back to setup survives the old-link redirect");
    assert.match(read("dashboard/components/connectionPage.tsx"), /fromSetup \? <Link href="\/start"/, "a connection opened from setup leads back to it (a fixed path)");
    assert.match(page, /uses=\{state\.uses\}/, "the saved ticks reach Your tools");
    const css = read("app/globals.css");
    for (const gone of [".ob-three", ".ob-foot", ".ob-main.welcome", ".ob-go {"]) assert.ok(!css.includes(gone), `${gone} went with Welcome`);
  }
  assert.match(page, /start=\{setupBrandStart\} skip=\{setupBrandDone\}\s*ai=\{owner \? aiWho\(app\) : null\} prompt=\{aiBrandPrompt\(name\)\}/, "Start, Skip on to Pick your tasks, and the member's own AI with its one prompt");
  {
    const bs = read("dashboard/components/brandStep.tsx");
    assert.match(bs, /useState<BrandWay \| "ai">\(ai \? "ai" : "here"\)/, "with their AI connected, In Claude is picked first");
    assert.match(bs, /\{ai \? \([\s\S]{0,200}<b>In \{ai\}<\/b>[\s\S]{0,800}\) : \([\s\S]{0,200}<b>Use your own AI<\/b>/, "In Claude replaces copy and paste for a connected member");
    assert.match(bs, /navigator\.clipboard\.writeText\(prompt\)/, "the prompt is copied in the browser; nothing is sent");
    assert.match(bs, /if \(!navigator\.clipboard\) \{ setShown\(true\); setCopied\(true\); return; \}/, "where the browser can't copy, the prompt is shown to select");
    assert.match(bs, /\{!owner \? <span[\s\S]{0,200}: way === "ai" \? \(copied\s*\? <button[^>]*onClick=\{\(\) => go\(skip\)\}>\{busy \? "Saving…" : "Next: pick your tasks"\}/, "after the copy, Next goes on to Pick your tasks; a non-owner gets no Copy");
  }
  assert.match(page, /back=\{setupGo\.bind\(null, "brand"\)\}/, "Pick your tasks' Back goes to the Brand book");
  assert.match(page, /pickLists\(groups, state\.uses, TOOL_TILES\.map\(\(t\) => t\.id\)\)/, "More tasks puts the tools ticked on Your tools first");
  assert.match(page, /id === "shopify" \? "\/connections\?c=shopify&from=start" : setupConnectHref\(/, "each More task's Connect comes back to setup");
  {
    const form = read("dashboard/components/setup.tsx");
    assert.match(form, /useState\(!suggested\.length \|\| more\.some\(\(r\) => initial\.includes\(r\.id\)\)\)/, "More tasks is folded, unless nothing is suggested or a pick is in it");
    assert.match(form, /className="ob-pk-tick" aria-pressed=\{sel\}/, "a More task can still be picked (its agent waits for the tool)");
    assert.match(form, /\{r\.hint && <span className="ob-pk-hint">\{r\.hint\}<\/span>\}\s*\{owner && href/, "a More task still shows the store's number");
    assert.match(form, /href=\{href\} onClick=\{keepPicks\}/, "the ticks are kept in the tab before a Connect leaves /start");
    assert.match(form, /filter\(\(id\) => known\.has\(id\)\)/, "and only ids on the list come back");
  }
  assert.match(page, /save=\{setupTools\} keep=\{setupUses\}/, "Your tools saves through its actions");
  assert.match(page, /href: setupConnectHref\(t\.tile, !!t\.pick\)/, "each tile's Connect from the rule");
  for (const fn of ["setupBrandStart", "setupBrandDone", "setupToCompany"]) {
    assert.match(acts, new RegExp(`export async function ${fn}\\([^)]*\\)[^\\n]*\\{\\n  const \\{[^}]*\\} = await asRole\\("approver"\\)`), `${fn} checks the role first`);
  }
  assert.match(acts, /export async function setupBrandDone[\s\S]{0,500}if \(!brandStepOpen\(st\) \|\| !atLeast\(me\.role, "owner"\) \|\| !\(await inSetup\(\)\)\) return away;[\s\S]{0,80}setStage\("tasks", st\)/, "the brand book done for now goes on to Pick your tasks: only the owner, only from setup's Brand book step, only in setup");
  assert.match(acts, /const away = \{ ok: true, href: st\.done \? HANDBOOK_HREF : "\/start", text: "" \}/, "elsewhere it only sends the founder on");
  assert.match(acts, /if \(next\) return \{ ok: true, href: brandWalkHref\(next, way\), text: "" \};\s*return await setupBrandDone\(\);/, "with the book done, Start goes straight on");
  assert.doesNotMatch(acts.slice(acts.indexOf("export async function setupBrandDone"), acts.indexOf("export async function setupToCompany")), /endWrapUp|finishSetup/, "it never ends setup");
  assert.match(acts, /export async function setupTools[\s\S]{0,1000}ensureAvery\(\)[\s\S]{0,600}await saveUses\(ticked, "ai"\);/, "Your tools seats the interviewer, then saves the ticks and the Your AI step in one write");
  assert.match(acts, /export async function setupAiDone[\s\S]{0,300}if \(st\.stage !== "ai"\) return[\s\S]{0,100}ensureAvery\(\);\s*await setStage\("brand", st\);/, "Your AI goes on to the Brand book, only from Your AI, with the interviewer seated");
  assert.doesNotMatch(acts.slice(acts.indexOf("export async function setupAiDone"), acts.indexOf("export async function setupUses")), /mcp_grants|revokeApp|startGrant/, "Your AI's Next changes no connection");
  assert.match(acts, /export async function setupGo[\s\S]{0,500}if \(stage === "brand"\) \{[\s\S]{0,200}stage !== "tasks"\) return[\s\S]{0,100}await ensureAvery\(\)/, "Back to the Brand book only from Pick your tasks, and it seats the interviewer too");
  assert.match(acts, /export async function setupUses[\s\S]{0,300}stage !== "tools"\) return/, "ticks change only on Your tools");
  assert.match(acts, /export async function setupBrandStart[\s\S]{0,400}isBrandWay\(way\)[\s\S]{0,200}walkNext\(/, "Start checks the way, then opens the walk (setup stays open until Finish later or the last keep)");
  for (const fn of ["setupGo", "setupTools", "setupAiDone", "setupUses", "setupShopifyConnect", "setupSnapshot", "setupPickTasks", "setupAskTask"]) {
    assert.match(acts, new RegExp(`export async function ${fn}\\([^)]*\\)[^\\n]*\\{\\n  const \\{[^}]*\\} = await asRole\\("owner"\\)`), `${fn} is the owner's, checked first`);
  }
  assert.match(acts, /export async function setupGo[\s\S]{0,400}\|\| stage === "first"\)/, "First run is never a step to jump to");
  assert.match(acts, /export async function setupPickTasks[\s\S]*?readPicks\(ids, taskList\([\s\S]*?pickTasks\(pick\.ids, me\.email\)/, "Set up N agents installs exactly the checked picks");
  assert.match(acts, /export async function setupAskTask[\s\S]*?if \(!t \|\| t\.pack\)/, "only a task coming soon can be asked for");
  assert.match(setup, /export async function pickTasks[\s\S]*?installTask\([\s\S]*?finishSetup\(true\)/, "each pick through installTask, then First run");
  const sf = actions.slice(actions.indexOf("export async function startFirstJob"));
  assert.match(sf, /startRun\(tap\.agentId, who\.name, "setup"\)/, "the first run is a setup run, so it's free and held to setupRunBlock");
  assert.match(setup, /export async function takeSnapshot[\s\S]*?ensureAvery\(\)/, "the snapshot runs under the Chief of Staff");
  assert.doesNotMatch(read("core/crew-rules.ts"), /^import /m, "the picker's words import nothing, so the client bundle never pulls in server code");
  assert.match(ui, /from "@\/core\/crew-rules"/);
  assert.doesNotMatch((ui + page).replace(/^\s*\/\/.*$/gm, ""), /router\.refresh\(\)/, "no refresh after actions");
  assert.doesNotMatch(page + ui + acts, /DASHBOARD_CONTROLS/, "no setting names in what a founder reads in setup");
  for (const gone of ["core/design-rules.ts", "dashboard/components/idea.tsx", "dashboard/setup.ts"]) assert.ok(!existsSync(gone), `${gone} is gone`);
  assert.doesNotMatch(page + ui + acts, /WelcomeForm|setupWelcome|setupToBrand/, "Welcome and the brand book after First run are gone (decided 2026-12-06)");
  assert.doesNotMatch(setup + acts + page + ui, /SETUP_MODEL|setupDirective|startCompany|design_department|CompanyChart|Meet your company/, "the interview and the company reveal are gone");
  assert.equal(read("core/tools-step-rules.ts").includes('"/start#'), false, "a sign-in comes back to /start, which opens on the saved step");
}

console.log("check:setup ok");
