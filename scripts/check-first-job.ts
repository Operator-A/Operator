// The first run (docs/setup.md, task-first onboarding slice 3, decided 2026-11-30): after the picks are installed, the
// founder picks which agent goes first from those that can run with what's connected; it runs now, free during setup.
// Pure: reads files, no database. Run: npm run check:first-job
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEPT_PACKS } from "../core/packs";
import { TOOLS } from "../core/tools/catalog";
import { SETUP_AGENT } from "../core/setup-rules";
import { DONE_FOR_MS, firstJobChains, firstJobPhase, firstReady, firstRunRows, missingTiles, readFirstJobTap, runnableSteps, tookWords, type FirstRunRow, type JobRun } from "../core/first-job-rules";
import { mergePacks } from "../core/pack-rules";
import { planOrgOn } from "../dashboard/orgPlan";
import type { Chain } from "../core/flow-rules";
import type { ToolTileId } from "../core/tools-step-rules";

const read = (f: string) => readFileSync(f, "utf8");
const needsOf = (id: string): readonly string[] => (TOOLS as Record<string, { needs?: readonly string[] }>)[id]?.needs ?? [];
const problem = (r: unknown) => (r && typeof r === "object" && "problem" in r ? (r as { problem: string }).problem : null);
const tiles = (...t: ToolTileId[]) => new Set<ToolTileId>(t);

// ---- the steps that can run, and the tiles missing
assert.deepEqual(runnableSteps(["mercury_charges", "kpi_snapshots", "product_facts"], needsOf, tiles("mercury")), [0, 1], "a step needing only the app's own data always can");
assert.deepEqual(runnableSteps(["product_facts"], needsOf, tiles()), []);
assert.deepEqual(runnableSteps([], needsOf, tiles()), []);
assert.deepEqual(missingTiles(["klaviyo_lists", "product_facts", "mercury_charges"], needsOf, tiles("mercury")), ["shopify", "klaviyo"], "in tile order, each once");
assert.deepEqual(missingTiles(["made_up_tool"], needsOf, tiles()), [], "an unknown tool needs nothing it can name");

// ---- the rows: the picks in pick order, each with whether it can go first
const TASK: Record<string, { title: string; back: string; dept: string }> = {
  "orders-recap": { title: "Daily orders recap", back: "A recap", dept: "Orders and stock" },
  "email-campaign": { title: "Write an email campaign", back: "A draft", dept: "Marketing" },
  "bank-transactions": { title: "Sort bank transactions", back: "Cards", dept: "Money" },
};
const picked = [{ task: "email-campaign", agent: "campaign_writer" }, { task: "orders-recap", agent: "order_recap" }, { task: "bank-transactions", agent: "bookkeeper" }, { task: "gone", agent: "ghost" }];
const agents = { campaign_writer: { name: "Cleo" }, order_recap: { name: "Otto" }, bookkeeper: { name: "Bea" } };
const pending = new Map<string, string[]>([["campaign_writer", ["product_facts", "klaviyo_campaigns"]], ["order_recap", ["shopify_open_orders", "kpi_snapshots"]]]);
const rowsWith = (connected: Set<ToolTileId>, p: Map<string, string[]> = pending) => firstRunRows(picked, { taskOf: (id) => TASK[id] ?? null, agents, pending: p, needsOf, connected });
{
  const rows = rowsWith(tiles("shopify"));
  assert.deepEqual(rows.map((r) => r.agentId), ["campaign_writer", "order_recap", "bookkeeper"], "pick order; a task no longer in the catalog is left out");
  assert.deepEqual(rows.map((r) => [r.ready, r.waitsOn]), [[false, ["klaviyo"]], [true, []], [false, []]], "the Bookkeeper has no playbook waiting: not ready, though it names no tool");
  assert.deepEqual([rows[1].name, rows[1].title, rows[1].dept, rows[1].steps], ["Otto", "Daily orders recap", "Orders and stock", ["shopify_open_orders", "kpi_snapshots"]]);
  assert.equal(firstReady(rows), "order_recap", "the first one that can run is shown picked");
  assert.equal(firstReady(rowsWith(tiles())), null, "nothing connected: none ready");
  assert.deepEqual(rowsWith(tiles()).find((r) => r.agentId === "order_recap")?.waitsOn, ["shopify"]);
  assert.equal(firstReady(rowsWith(tiles("shopify", "klaviyo"))), "campaign_writer", "with both, the first pick goes first");
  assert.deepEqual(firstRunRows(picked, { taskOf: (id) => TASK[id] ?? null, agents: {}, pending, needsOf, connected: tiles() }), [], "an agent not installed is left out");
}

// ---- the tap: checked against the rows worked out in code now
{
  const rows = rowsWith(tiles("shopify"));
  const s = { offer: true, firstJob: null };
  assert.deepEqual(readFirstJobTap("order_recap", s, rows), { agentId: "order_recap" });
  assert.match(problem(readFirstJobTap("campaign_writer", s, rows))!, /Cleo waits on a tool/);
  assert.match(problem(readFirstJobTap("bookkeeper", s, rows))!, /waits on a tool/, "no playbook waiting is never a first run");
  assert.match(problem(readFirstJobTap("someone_else", s, rows))!, /isn’t one of your picks/);
  assert.match(problem(readFirstJobTap(undefined, s, rows))!, /isn’t one of your picks/);
  assert.match(problem(readFirstJobTap("order_recap", { offer: true, firstJob: { agentId: "order_recap" } }, rows))!, /already started/);
  assert.match(problem(readFirstJobTap("order_recap", { offer: false, firstJob: null }, rows))!, /wasn’t set up/);
  const none: FirstRunRow[] = [];
  assert.match(problem(readFirstJobTap("order_recap", s, none))!, /isn’t one of your picks/);
}

// ---- the phases over time
const T = Date.parse("2026-11-30T20:00:00Z");
const run = (p: Partial<JobRun>): JobRun => ({ agent_id: "order_recap", trigger: "setup", started_at: new Date(T + 5e3).toISOString(), ended_at: null, status: "running", ...p });
const started = { offer: true, firstJob: { agentId: "order_recap", at: new Date(T).toISOString() } };
assert.equal(firstJobPhase({ offer: false, firstJob: null }, [], T), null, "not offered: no card");
assert.deepEqual(firstJobPhase({ offer: true, firstJob: null }, [], T), { phase: "offer" });
assert.equal(firstJobPhase(started, [], T + 1e3)?.phase, "running", "tapped, row not written yet");
assert.equal(firstJobPhase(started, [run({})], T + 60e3)?.phase, "running");
assert.equal(firstJobPhase(started, [run({ trigger: "preview", status: "ok", ended_at: new Date(T + 9e3).toISOString() })], T + 60e3)?.phase, "running", "a preview isn't the first run");
assert.equal(firstJobPhase(started, [run({ agent_id: "bookkeeper", status: "ok", ended_at: new Date(T + 9e3).toISOString() })], T + 60e3)?.phase, "running", "another agent's run isn't it");
assert.equal(firstJobPhase(started, [run({ started_at: new Date(T - 3600e3).toISOString(), status: "ok", ended_at: new Date(T - 3000e3).toISOString() })], T + 60e3)?.phase, "running", "an older run isn't it");
{
  const ended = run({ status: "ok", ended_at: new Date(T + 200e3).toISOString() });
  const done = firstJobPhase(started, [ended, run({ started_at: new Date(T + 900e3).toISOString() })], T + 300e3);
  assert.equal(done?.phase, "done");
  assert.equal(done && "run" in done ? done.run : null, ended, "the first run after the tap, not a later one");
  assert.equal(firstJobPhase(started, [ended], T + 200e3 + DONE_FOR_MS + 1), null, "gone a day after it ended");
  assert.equal(firstJobPhase(started, [], T + DONE_FOR_MS + 1), null, "a run that never started stops showing after a day");
}

// ---- how long it took
assert.equal(tookWords("2026-11-30T20:00:00Z", null), null);
assert.equal(tookWords("2026-11-30T20:00:00Z", "2026-11-30T20:00:01Z"), "1 second");
assert.equal(tookWords("2026-11-30T20:00:00Z", "2026-11-30T20:00:11Z"), "11 seconds");
assert.equal(tookWords("2026-11-30T20:00:00Z", "2026-11-30T20:02:10Z"), "2 minutes");
assert.equal(tookWords("2026-11-30T20:00:10Z", "2026-11-30T20:00:00Z"), "0 seconds", "a clock skew never reads negative");
assert.equal(tookWords("nope", "2026-11-30T20:00:00Z"), null);

// ---- the chains the tap turns on: every chain with the first agent or Avery in it, nothing else
{
  const chains = (mergePacks([...DEPT_PACKS]).flow.chains as Chain[]).map((c) => ({ ...c, on: false }));
  const ids = ["bookkeeper", SETUP_AGENT];
  const turned = firstJobChains(chains, ids);
  assert.deepEqual(turned.on.sort(), chains.filter((c) => c.steps.some((s) => !!s.agent && ids.includes(s.agent))).map((c) => c.key).sort());
  assert.ok(turned.on.includes("morning"), "the morning chain (Avery's summary)");
  const morning = turned.chains.find((c) => c.key === "morning")!;
  const avStep = morning.steps.findIndex((s) => s.agent === SETUP_AGENT);
  assert.ok(avStep === 0 || morning.steps[avStep].when === "any", "a step skipped while off duty still hands on to Avery");
  assert.deepEqual(firstJobChains(turned.chains, ids).on, [], "turning on twice changes nothing");
  assert.deepEqual(firstJobChains(chains, ["nobody"]).on, []);
  const allAgents = DEPT_PACKS.flatMap((t) => t.agents.map((a) => a.id));
  const plan = planOrgOn(allAgents.map((id) => ({ id, name: id, inOrg: ids.includes(id), perRun: 0.01 })), turned.chains, T, "America/Chicago");
  assert.deepEqual(plan.wake.map((w) => w.id).sort(), [...ids].sort(), "only the two wake");
  assert.ok(plan.wake.find((w) => w.id === SETUP_AGENT)?.firstRun, "Avery's morning summary is scheduled");
}

// ---- the action re-checks in code; /start and the Company page draw it
{
  const actions = read("dashboard/actions.ts");
  const fn = actions.slice(actions.indexOf("export async function startFirstJob"), actions.indexOf("function firstJobPlan"));
  assert.match(fn, /^export async function startFirstJob\(agentId: string\): Promise<ActionResult> \{\n  const \{ me, no \} = await asRole\("owner"\)/, "the owner's, checked first");
  assert.match(fn, /controlsOn\(\)/);
  assert.match(fn, /readFirstJobTap\(agentId, st, cur\.rows\)/, "the tap is checked against the rows now");
  assert.match(fn, /planBlock\(\{ kind: "agent_on"/);
  assert.ok(fn.indexOf("planBlock") < fn.indexOf("approvePlaybook"), "the plan check comes before anything changes");
  assert.match(fn, /runnableSteps\(p\.steps\.map\(\(s\) => s\.tool\), needsOf, cur\.connected\)/, "each first playbook is approved with only the steps that can run");
  assert.doesNotMatch(fn, /approvePlaybook\(id, p\.id, p\.steps\.map\(\(_, i\) => i\)\)/, "never every step blindly");
  assert.match(fn, /firstJobChains/);
  assert.ok(fn.indexOf("setOrg(true") > fn.indexOf("saveFlowVersion"), "the switch last, after the chains");
  assert.ok(fn.indexOf("markFirstJob") < fn.indexOf("startRun("), "marked before the run, so setupRunBlock lets it through");
  assert.match(fn, /startRun\(tap\.agentId, who\.name, "setup"\)/, "through Run now's path (withRun, the daily budget), as a setup run");
  assert.doesNotMatch(fn, /startTry|isTry/, "no first try: every pick has a playbook from its pack");
  assert.match(read("app/(room)/page.tsx"), /FirstJobCard/, "the Company page offers it to a founder who skipped First run");
  assert.match(read("app/start/page.tsx"), /<FirstRunPicker [^>]*run=\{startFirstJob\}/, "First run on /start");
  assert.match(read("dashboard/firstJob.ts"), /firstRunRows\(st\.picked,/, "the rows are the founder's picks");
}

console.log("check:first-job ok");
