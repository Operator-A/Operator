// Packs (core/pack-rules.ts, core/packs.ts, docs/packs.md): `npm run check:packs`. Pure: no database.
// Packs are data: every file in packs/ is JSON, listed once in core/packs.ts, names only core's tools and
// measures, installs switched off on its own and with any other pick, never grants an action, names no
// business, and the compiled pack mechanism card 134 removed stays gone.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { mergePacks, packProblems, versionAtLeast, PACK_MAX_BYTES, type AgentPack, type DepartmentPack, type Pack } from "../core/pack-rules";
import { agentPackProblems, crewProblems, installRows } from "../core/install-rules";
import { livePlan, liveRows, seatPlan } from "../core/pack-install-rules";
import { agentDraft, deptDraft } from "../core/pack-export-rules";
import { BOOKKEEPING, packNumber, readScore } from "../core/scoreboard-rules";
import { TOOLS } from "../core/tools/catalog";
import { OPERATOR_VERSION } from "../core/version";
import { brandWords } from "./lib/brand.mjs";

const exists = (f: string) => { try { statSync(f); return true; } catch { return false; } };

// ---- packs/ holds data only, and one reader lists it
const files = readdirSync("packs");
assert.ok(files.length >= 4, "the starting set is there");
for (const f of files) assert.match(f, /^[a-z][a-z0-9-]+\.json$/, `packs/${f}: packs are JSON files, no code`);
const reader = readFileSync("core/packs.ts", "utf8");
for (const f of files) assert.match(reader, new RegExp(`from "@/packs/${f.replace(".", "\\.")}"`), `core/packs.ts lists packs/${f}`);
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx|mjs)$/.test(n) ? [p] : []; });
for (const f of ["core", "agents", "dashboard", "app", "integrations", "ee", "scripts"].flatMap(walk)) {
  if (f === "core/packs.ts" || f === "scripts/check-packs.ts") continue;
  assert.doesNotMatch(readFileSync(f, "utf8"), /from "(@\/|(\.\.\/)+)packs\//, `${f} reads packs/: only core/packs.ts does`);
}

// ---- the compiled mechanism card 134 removed stays gone: packs are data, never code
for (const gone of ["templates", "templates/index.ts", "templates/registry.ts", "templates/types.ts", "packs/index.ts", "core/templates.ts", "core/template-rules.ts", "scripts/check-templates.ts"]) {
  assert.ok(!exists(gone), `${gone} is gone`);
}
for (const f of ["core/tools/catalog.ts", "core/measures.ts", "core/shopify-queries.ts", "core/goal-rules.ts", "core/install.ts", "core/packs.ts", "dashboard/roster.ts", "dashboard/data.ts"]) {
  if (exists(f)) assert.doesNotMatch(readFileSync(f, "utf8"), /packTools|packMeasure|PACK_SHOPIFY|PACK_MEASURE_DEFS|plannedSeats|plannedIds/, `${f} has no compiled pack hooks or planned seats`);
}
assert.ok(!/check:templates/.test(readFileSync("package.json", "utf8")), "check:packs replaced check:templates");

// ---- each pack on its own
const all: Pack[] = files.map((f) => JSON.parse(readFileSync(join("packs", f), "utf8")));
const brand = brandWords();
for (const [i, t] of all.entries()) {
  assert.deepEqual(packProblems(t, OPERATOR_VERSION), [], `${files[i]}: shape`);
  assert.equal(`${t.id}.json`, files[i], `${files[i]}: named by its id`);
  const text = JSON.stringify(t);
  for (const re of brand) assert.doesNotMatch(text, re, `${t.id} names a business`);
  assert.doesNotMatch(text, /\b(coffee|roast\w*|green lots?)\b/i, `${t.id} is generic`);
  if (t.kind === "agent") { assert.deepEqual(agentPackProblems(t), [], `${t.id}: contents`); continue; }
  assert.deepEqual(crewProblems(mergePacks([t])), [], `${t.id} installs on its own`);
  for (const a of t.agents) for (const tool of (t.specs[a.id] as { tools: string[] }).tools) assert.ok(TOOLS[tool], `${t.id}: ${a.id} names ${tool}, which isn't a core tool`);
}
const depts = all.filter((t): t is DepartmentPack => t.kind === "department");
// ids are unique across department packs, so any pick merges cleanly
const ids = (k: (t: DepartmentPack) => string[]) => depts.flatMap(k);
for (const [what, list] of [["department", ids((t) => t.departments.map((d) => d.id))], ["agent", ids((t) => t.agents.map((a) => a.id))], ["seat", ids((t) => t.seats.map((s) => s.key))]] as const) {
  assert.equal(new Set(list).size, list.length, `a ${what} id is used by two packs`);
}
assert.equal(new Set(all.map((t) => t.id)).size, all.length, "pack ids are unique");

// ---- picks
const by = (id: string) => depts.find((t) => t.id === id)!;
const order = ["finance", "chief-of-staff", "prospecting", "email-marketing", "store-analytics"];
const everything = mergePacks(order.map(by));
assert.deepEqual(crewProblems(everything), [], "all five install together");
const morning = (everything.flow.chains as { key: string; steps: { agent: string }[] }[]).find((c) => c.key === "morning")!;
assert.deepEqual(morning.steps.map((s) => s.agent), ["cfo", "chief_of_staff"], "the morning chain: the numbers, then the brief");
const briefOnly = mergePacks([by("chief-of-staff")]);
assert.deepEqual((briefOnly.flow.chains as { steps: { agent: string }[] }[]).flatMap((c) => c.steps.map((s) => s.agent)), ["chief_of_staff"]);
const noBrief = mergePacks([by("finance"), by("prospecting")]);
assert.ok((noBrief.flow.chains as { steps: { agent: string }[] }[]).every((c) => c.steps.every((s) => s.agent !== "chief_of_staff")), "a step for an agent not installed is dropped");
for (let mask = 1; mask < 1 << order.length; mask++) {
  const pick = order.filter((_, i) => mask & (1 << i)).map(by);
  assert.deepEqual(crewProblems(mergePacks(pick)), [], `pick ${pick.map((t) => t.id).join("+")} installs`);
}
// everything installs switched off
const rows = installRows(order.join("+"), everything);
assert.ok(rows.agents.every((a) => a.enabled === false), "every agent off duty");
assert.ok(rows.agent_playbooks.every((p) => p.status === "proposed"), "every playbook waits for the owner");
assert.ok((rows.crew_flow[0].flow as { chains: { on: boolean }[] }).chains.every((c) => !c.on), "every chain off");
assert.ok(rows.agent_defs.every((d) => String(d.created_by).startsWith("pack:")), "install says which packs it came from");
assert.equal(rows.departments.length, 4);
const toolsOf = (id: string) => ((everything.specs as Record<string, { tools?: string[] }>)[id]?.tools ?? []);
// card 159: the first-version departments, each with a head; the store analytics head reads the week in code
for (const id of ["finance", "prospecting", "email_marketing", "store_analytics"]) assert.ok(everything.departments.some((d) => d.id === id), `${id} is offered`);
assert.ok(toolsOf("analytics_head").includes("weekly_numbers"), "the store analytics head reads Week over week");
assert.deepEqual(toolsOf("campaign_writer").filter((t) => TOOLS[t]?.kind === "action"), [], "card 159b, since 2026-12-10 (docs/needs.md): a pack grants no Klaviyo draft; any agent the owner gives it to may hold one");
assert.ok(TOOLS.klaviyo_campaign_draft.agents === "granted" && TOOLS.klaviyo_campaign_draft.params.some((p) => p.type === "pick" && p.name === "list"), "the list is a pick from Email lists, never typed by the model");
assert.ok(toolsOf("campaign_writer").includes("product_facts"), "the Campaign writer claims only Product facts");
// the gateway's action types still match the agents that use them
for (const id of ["cfo", "bookkeeper", "wholesale_hunter"]) assert.ok(everything.agents.some((a) => a.id === id), `${id} keeps its id: the gateway's policy names it`);

// ---- a department pack that reaches past its rights is refused
const refused = (f: (t: DepartmentPack) => void, why: RegExp) => { const t = structuredClone(by("finance")); f(t); assert.match(crewProblems(mergePacks([t])).join("; "), why); };
refused((t) => { (t.specs.cfo as { tools: string[] }).tools.push("send_money_now"); }, /cfo/);
const grantedAction = Object.values(TOOLS).find((t) => t.kind === "action" && t.agents === "granted")!;
refused((t) => { (t.specs.cfo as { tools: string[] }).tools.push(grantedAction.id); }, /only by an approver/);
refused((t) => { (t.specs.cfo as { notionPages: unknown[] }).notionPages = [{ id: "0123456789abcdef0123456789abcdef", label: "Ours" }]; }, /Notion pages/);
refused((t) => { (t.specs.cfo as { readsFrom: unknown[] }).readsFrom = [{ agentId: "someone_else", label: "x" }]; }, /isn't in the pack/);
refused((t) => { t.agents[0].daily_budget_usd = 51; }, /daily budget/);

// ---- shape and version
const head = { id: "x-pack", kind: "department", version: 1, name: "X", about: "A pack.", author: "Someone", license: "MIT", needs_operator: "0.1.0" };
const deptShape = { ...head, departments: [], agents: [], seats: [], chains: [], goals: [], specs: {}, playbooks: {} };
assert.deepEqual(packProblems(deptShape, "0.1.0"), []);
assert.deepEqual(packProblems(null, "0.1.0"), ["a pack is an object"]);
assert.ok(packProblems({ id: "X", name: "", about: "" }, "0.1.0").length >= 6, "every missing field is named");
assert.match(packProblems({ ...deptShape, kind: "theme" }, "0.1.0").join(), /kind/);
assert.match(packProblems({ ...deptShape, version: 0 }, "0.1.0").join(), /version/);
assert.match(packProblems({ ...deptShape, needs_operator: "9.0.0" }, "0.1.0").join(), /needs OPERATOR 9\.0\.0 or newer/);
assert.match(packProblems({ ...deptShape, needs_operator: "latest" }, "0.1.0").join(), /needs_operator/);
assert.match(packProblems({ ...deptShape, about: "x".repeat(PACK_MAX_BYTES) }, "0.1.0").join(), /at most 200 KB/);
assert.match(packProblems({ ...head }, "0.1.0").join(), /departments: a list/);
assert.ok(versionAtLeast("0.2.0", "0.1.9") && versionAtLeast("1.0.0", "1.0.0") && !versionAtLeast("0.1.0", "0.1.1") && !versionAtLeast("0.10", "0.1.0"));

// ---- agent packs: the same rules for one seat
const agentPack: AgentPack = {
  ...head, id: "search-seo", kind: "agent", name: "Search and SEO", about: "Drafts missing search titles and descriptions from the store's own facts.",
  seat: { title: "Search and SEO", sub: "Search titles, descriptions", matches: ["seo", "search"] },
  agent: { name: "Otto", role: "Search and SEO", model: "claude-sonnet-5-5", icon: null, hue: "#8FB8A8", daily_budget_usd: 1 },
  spec: { name: "Otto", model: "claude-sonnet-5-5", effort: "medium", tools: ["product_facts"], limits: { maxSteps: 12, maxCostUsd: 0.25 }, mandate: "Search and SEO", directive: "You hold the Search and SEO seat for the business.", goodResult: "", outputName: "search report", readsFrom: [], reportPage: null, notionPages: [] },
  playbook: [{ tool: "product_facts", input: {} }],
  starts: { days: "mondays", time: "08:00" },
  suggests: [grantedAction.id],
};
assert.deepEqual(packProblems(agentPack, "0.1.0"), [], "an agent pack's shape");
assert.deepEqual(agentPackProblems(agentPack), [], "an agent pack's contents");
const badAgent = (f: (p: AgentPack) => void, why: RegExp) => { const p = structuredClone(agentPack); f(p); assert.match([...packProblems(p, "0.1.0"), ...agentPackProblems(p)].join("; "), why); };
badAgent((p) => { (p.spec as { tools: string[] }).tools.push(grantedAction.id); }, /list it in suggests/);
badAgent((p) => { p.suggests = ["product_facts"]; }, /isn't an action an approver can give/);
badAgent((p) => { p.suggests = [grantedAction.id, grantedAction.id]; }, /listed twice/);
badAgent((p) => { (p.spec as { tools: string[] }).tools.push("send_money_now"); }, /not on the tool list/);
badAgent((p) => { p.agent.model = "claude-haiku-5-5"; }, /model isn't the agent's/);
badAgent((p) => { p.playbook = [{ tool: "web_search", input: {} }]; }, /isn't one of its tools/);
badAgent((p) => { p.starts = { days: "sometimes", time: "25:00" }; }, /24 hour time/);
badAgent((p) => { p.agent.daily_budget_usd = 0; }, /daily budget/);
badAgent((p) => { (p.spec as { reportPage: unknown }).reportPage = { id: "0123456789abcdef0123456789abcdef", label: "Ours" }; }, /Notion pages/);
badAgent((p) => { (p.spec as { readsFrom: unknown[] }).readsFrom = [{ agentId: "cfo", label: "CFO" }]; }, /isn't in the pack/);
badAgent((p) => { p.seat.title = ""; }, /seat:/);

// ---- an agent's number (scoreboard slice 3): checked like everything else, set on install, written on export
// every built-in agent carries one, except the ad watcher (its playbook can't pick an ad account, so its number would
// never fill once the playbook is approved); and installs with it
const NO_NUMBER = new Set(["ad-watcher"]);
for (const t of all) for (const a of t.kind === "agent" ? [t.agent] : t.agents) {
  const who = `${t.id}: ${"id" in a && a.id ? a.id : a.name}`;
  const n = packNumber(a.number);
  assert.deepEqual(n.problems, [], `${who}: its number holds its shape`);
  if (NO_NUMBER.has(t.id)) { assert.equal(n.score, null, `${who}: no number`); continue; }
  assert.ok(n.score && n.score.source === "run" && !BOOKKEEPING.has(n.score.key), `${who} carries a number its runs count`);
}
for (const r of rows.agents) assert.ok(readScore(r.score)?.source === "run", `${String(r.id)}: installing sets its number`);
// a department into a business that already runs carries its numbers too
const live1 = liveRows(by("finance"), livePlan(by("finance"), { deptIds: [], deptNames: [], agentIds: [], chainKeys: [], seats: 0, topSort: 0 }), []);
assert.ok(live1.rows.agents.every((a) => readScore(a.score)?.source === "run"), "a live department install sets each agent's number");
assert.deepEqual(readScore(rows.agents.find((a) => a.id === "cfo")!.score), { source: "run", key: "runway_months", label: "Months of runway", unit: "rate", better: "up", target: null });
// a pack without a number still installs, and its agent says Not picked yet (no score column written at all)
const bare = structuredClone(by("finance"));
for (const a of bare.agents) delete a.number;
assert.deepEqual(crewProblems(mergePacks([bare])), []);
assert.ok(installRows("finance", mergePacks([bare])).agents.every((a) => !("score" in a)), "no number, no score written");
// a bad number is refused with a plain reason
refused((t) => { t.agents[0].number = { key: "finished", label: "Done", better: "up" }; }, /agent cfo: number\.key finished is OPERATOR's own bookkeeping/);
refused((t) => { t.agents[0].number = { key: "Runway Months", label: "Runway", better: "up" }; }, /number\.key must be a metric/);
refused((t) => { t.agents[0].number = { key: "runway_months", label: "See https://x.example", better: "up" }; }, /number\.label must be a name of at most 40 characters/);
refused((t) => { t.agents[0].number = { key: "runway_months", label: "Runway", better: "sideways" }; }, /number\.better must be up/);
refused((t) => { t.agents[0].number = { key: "runway_months", label: "Runway", better: "up", unit: "lb" }; }, /number\.unit must be one of/);
refused((t) => { t.agents[0].number = { key: "runway_months", label: "Runway", better: "up", target: "12" }; }, /number\.target must be a number/);
refused((t) => { t.agents[0].number = { key: "runway_months", label: "Runway", better: "up", goalId: "x" }; }, /a field it doesn't know: goalId/);
refused((t) => { t.agents[0].number = "runway_months"; }, /number must be an object/);
assert.deepEqual(packNumber(undefined), { score: null, problems: [] });
assert.deepEqual(packNumber({ key: "revenue_usd", label: "Revenue", better: "up", target: 500 }).score, { source: "run", key: "revenue_usd", label: "Revenue", unit: "usd", better: "up", target: 500 }, "the unit comes from the key when left out");
badAgent((p) => { p.agent.number = { key: "tool_calls", label: "Calls", better: "down" }; }, /^.*number\.key tool_calls is OPERATOR's own bookkeeping/);
// an agent pack's seat install sets its number; without one, none
const withNumber = structuredClone(agentPack);
withNumber.agent.number = { key: "no_seo_title", label: "Products with no search title", better: "down", target: 0 };
const open = { holder: "open", title: "Search and SEO", sub: "" };
assert.deepEqual(seatPlan(withNumber, open, new Set(), []).agent.score, { source: "run", key: "no_seo_title", label: "Products with no search title", unit: "count", better: "down", target: 0 });
assert.ok(!("score" in seatPlan(agentPack, open, new Set(), []).agent), "an agent pack with no number installs without one");
// export writes a run number into the pack; a goal number (its id is this business's alone) never
const live = { id: "b_otto", name: "Otto", role: "Search and SEO", model: agentPack.agent.model, icon: null, hue: null, daily_budget_usd: 1, manual_only: false, spec: agentPack.spec, playbook: agentPack.playbook };
const ex = (score: unknown) => (agentDraft({ agent: { ...live, score }, seat: { title: "Search and SEO", sub: "" }, chains: [] }, { name: "Search and SEO", about: "Search titles.", appVersion: OPERATOR_VERSION }).pack as AgentPack).agent.number;
assert.deepEqual(ex({ source: "run", key: "no_seo_title", label: "No search title", unit: "count", better: "down", target: 3 }), { key: "no_seo_title", label: "No search title", unit: "count", better: "down", target: 3 });
assert.equal(ex({ source: "goal", goalId: "6f9619ff-8b86-4011-b42d-00c04fc964ff", label: "Orders" }), undefined, "a goal number stays home");
assert.equal(ex(null), undefined, "no number, none written");
const dd = deptDraft({ dept: { id: "finance", name: "Finance", leadChecksDrafts: true, overview: null }, seats: [{ id: "s1", parentId: null, title: "Head of money", sub: "", holder: "agent", agentId: "b_otto", sort: 0 }], agents: [{ ...live, id: "b_otto", score: { source: "run", key: "runway_months", label: "Runway", unit: "rate", better: "up", target: 6 } }], chains: [], goals: [] }, { name: "Money", about: "The money side.", appVersion: OPERATOR_VERSION });
assert.deepEqual((dd.pack as DepartmentPack).agents[0].number, { key: "runway_months", label: "Runway", unit: "rate", better: "up", target: 6 }, "a department export writes each agent's number");
// the install retries leave out only the columns an older database lacks, in either order
const pi = readFileSync("core/pack-install.ts", "utf8");
assert.match(pi, /NEWER_AGENT_COLS = \["pack", "score"\]/);
assert.match(pi, /const col = NEWER_AGENT_COLS\.find\(\(c\) => error!\.message\.includes\(c\) && left\.some\(\(r\) => c in r\)\);/, "each missing column is left out in turn");
assert.match(readFileSync("core/install.ts", "utf8"), /t === "agents" && \/score\/\.test\(error\.message\)[\s\S]*?k !== "score"/, "setup installs without numbers before the scoreboard migration");
assert.match(readFileSync("dashboard/packExport.ts", "utf8"), /x\.error && \/score\/\.test\(x\.error\.message\) \?/, "export reads without score only when that column is missing");

// ---- project templates (docs/projects.md, slice 3): a department pack's `projects` hold only words and its own agents
const withTpl = depts.filter((t) => Array.isArray((t as { projects?: unknown }).projects));
assert.ok(withTpl.length >= 2, "the starting set has project templates");
for (const t of withTpl) for (const p of (t as { projects: { tasks: { who?: string }[]; owner?: string }[] }).projects) {
  for (const k of p.tasks) if (k.who) assert.ok(t.agents.some((a) => a.id === k.who), `${t.id}: a template task names one of its own agents`);
  if (p.owner) assert.ok(t.agents.some((a) => a.id === p.owner), `${t.id}: a template's owner is one of its own agents`);
}
const base0 = withTpl[0];
const bad = (projects: unknown) => packProblems({ ...base0, projects }, OPERATOR_VERSION);
assert.ok(bad([{ id: "x1", title: "X", done_when: "Y", tasks: [{ title: "a" }], grants: ["gmail_send"] }]).some((x) => /grants isn’t a template field/.test(x)), "a template never grants");
assert.ok(bad([{ id: "x1", title: "X", done_when: "Y", tasks: [{ title: "a", who: "someone_else" }] }]).some((x) => /one of the pack’s agents/.test(x)), "a template task names only the pack's agents");
assert.ok(bad("x").some((x) => /projects: a list/.test(x)));
assert.ok(!/projects/.test(readFileSync("core/install.ts", "utf8")), "installing a pack makes no project");

console.log(`check:packs ok (${all.length} packs, ${everything.agents.length} agents in the department packs)`);
