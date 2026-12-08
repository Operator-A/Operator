// Checks long runs (docs/desk.md, "Long runs"; agent desk slice 3): the run length rules, the hop decision, the live
// card, and the runner saving its place and picking it up in the next hop with a stand-in model. Plus the wiring:
// every hop goes through withRun, the job kind and migration exist, Stop and Run length are owner only and audited,
// the Job part no longer edits steps or cost. No network, no database.
// Run: npm run check:long-runs
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { withOrg } from "../core/tenancy";
import { TEST_ORG } from "./lib/test-org";
import { readSpec } from "../core/agent-spec";
import { runExplore } from "../core/runner";
import { claudeClient } from "../integrations/llm";
import { JOB_KINDS } from "../core/job-rules";
import {
  DEFAULT_LENGTH, HOP_MS, LONG, LONG_LIVE_MS, MAX_HOPS, QUICK_LIVE_MS, WRAP_NOTE, checkRunLength, continueKey, hopCheck, isLiveRun, lengthLooser,
  lengthWords, limitsOf, liveCard, longMonth, mayRunLong, readContinuePayload, readRunLength, runLengthLine, runLimits,
} from "../core/long-run-rules";

const read = (p: string) => readFileSync(p, "utf8");

type Block = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: unknown };
let n = 0;
const reply = (content: Block[], stop = "tool_use") => ({ id: `m${++n}`, type: "message", role: "assistant", model: "claude-haiku-5-5", content, stop_reason: stop, usage: { input_tokens: 1000, output_tokens: 200 } });
const fake = (script: (turn: number, body: any) => ReturnType<typeof reply>) => { let t = 0; return claudeClient({ beta: { messages: { create: async (body: any) => script(t++, body) as any } } }); }; // eslint-disable-line @typescript-eslint/no-explicit-any
const call = (i: number) => reply([{ type: "tool_use", id: `c${i}`, name: "mercury_balances", input: {} }]);
const finish = (leftOff: string) => reply([{ type: "tool_use", id: "f", name: "finish", input: { result: "Done.", left_off: leftOff } }]);

async function main() {
  // ---- run length: Quick by default, Long's limits in code, the owner's cap checked
  assert.deepEqual(readRunLength(null), DEFAULT_LENGTH);
  assert.deepEqual(readRunLength({ length: "long", capUsd: 9 }), { length: "long", capUsd: LONG.cap.max }, "a stored cap over the limit is clamped");
  assert.deepEqual(readRunLength({ length: "forever" }), { length: "quick", capUsd: LONG.cap.default });
  assert.ok("problem" in checkRunLength("long", 5.5), "a typed cap over $5 is refused, not clamped");
  assert.ok("problem" in checkRunLength("long", 0.1));
  assert.ok("problem" in checkRunLength("medium", 1));
  assert.deepEqual(checkRunLength("long", 3.333), { length: "long", capUsd: 3.33 });
  assert.deepEqual(checkRunLength("quick", 99), { length: "quick", capUsd: LONG.cap.default }, "Quick ignores the cap");
  const spec = { maxSteps: 12, maxCostUsd: 0.5 };
  assert.deepEqual(runLimits(spec, DEFAULT_LENGTH), { maxSteps: 12, maxCostUsd: 0.5, maxMs: 5 * 60_000, long: false });
  assert.deepEqual(runLimits(spec, { length: "long", capUsd: 4 }), { maxSteps: 80, maxCostUsd: 4, maxMs: 30 * 60_000, long: true });
  assert.equal(LONG.maxSteps, 80); assert.equal(LONG.maxMinutes, 30); assert.equal(LONG.cap.max, 5); assert.equal(LONG.cap.default, 2);
  assert.equal(lengthLooser(DEFAULT_LENGTH, { length: "long", capUsd: 2 }, spec).length, 3, "Long lets a run do more: steps, cost and time");
  assert.deepEqual(lengthLooser({ length: "long", capUsd: 4 }, { length: "long", capUsd: 2 }, spec), [], "a lower cap needs no confirm");
  assert.deepEqual(lengthLooser({ length: "long", capUsd: 4 }, DEFAULT_LENGTH, spec), [], "back to Quick needs no confirm");
  assert.equal(lengthWords(spec, { length: "long", capUsd: 4 }), "Long · up to 80 steps, 30 minutes and $4.00 a run");
  assert.equal(lengthWords(spec, DEFAULT_LENGTH), "Quick · up to 12 steps, 5 minutes and $0.50 a run");
  assert.ok(mayRunLong("cron") && mayRunLong("manual") && mayRunLong("chain"));
  for (const t of ["preview", "chat", "interview", "setup", "approval", "report"]) assert.ok(!mayRunLong(t), `${t} stays Quick`);
  assert.equal(longMonth({ runsPerMonth: 4, capUsd: 4, avgLongUsd: 2.3 }), 9, "four long runs at $2.30 is about $9");
  assert.equal(longMonth({ runsPerMonth: 4, capUsd: 2, avgLongUsd: 3 }), 8, "never more than the cap per run");
  assert.equal(longMonth({ runsPerMonth: 22, capUsd: 2, avgLongUsd: null }), 44, "no history yet: the cap");

  // ---- the hop decision before each turn
  const base = { now: 1000, hopStart: 1000, runStart: 1000, maxMs: 30 * 60_000, stopAsked: false, wrapping: false, hops: 0 };
  assert.equal(hopCheck(base), "go");
  assert.equal(hopCheck({ ...base, now: 1000 + HOP_MS }), "hop");
  assert.equal(hopCheck({ ...base, now: 1000 + HOP_MS, hops: MAX_HOPS }), "wrap", "at the most hops it wraps up");
  assert.equal(hopCheck({ ...base, stopAsked: true }), "wrap", "Stop wraps up");
  assert.equal(hopCheck({ ...base, now: 1000 + 30 * 60_000 }), "wrap", "the time limit wraps up");
  assert.equal(hopCheck({ ...base, now: 1000 + HOP_MS, wrapping: true }), "go", "a run wrapping up never hops");
  assert.ok(HOP_MS + 110_000 < 300_000, "a hop and its last turn fit one 300-second function");
  assert.equal(continueKey("r", 2), "run:r:2");
  const rid = "11111111-2222-4333-8444-555555555555";
  assert.deepEqual(readContinuePayload({ runId: rid, agentId: "ivy" }), { runId: rid, agentId: "ivy", chain: null });
  assert.equal(readContinuePayload({ runId: "x", agentId: "ivy" }), null);
  assert.equal(readContinuePayload({ runId: rid, agentId: "Ivy!" }), null);
  assert.equal(readContinuePayload({ runId: rid, agentId: "ivy", chain: [] }), null);

  // ---- live windows and the live card
  const t0 = Date.parse("2026-12-08T13:00:00Z");
  assert.ok(isLiveRun({ status: "running", started_at: new Date(t0 - 10 * 60_000).toISOString(), hops: 2 }, t0), "a long run that hopped is live at 10 minutes");
  assert.ok(!isLiveRun({ status: "running", started_at: new Date(t0 - 10 * 60_000).toISOString(), hops: 0 }, t0), "a quick run isn't");
  assert.ok(LONG_LIVE_MS > LONG.maxMinutes * 60_000 && QUICK_LIVE_MS === 6 * 60_000);
  const card = liveCard({
    runId: rid, startedAt: new Date(t0 - 14 * 60_000).toISOString(), now: t0, limits: { maxSteps: 80, maxCostUsd: 4, maxMs: 30 * 60_000 }, stopAt: null,
    steps: [{ tool: null, kind: "model", ok: true, costUsd: 0.5 }, { tool: "a", kind: "tool", ok: true, costUsd: 0 }, { tool: "b", kind: "tool", ok: true, costUsd: 0.62 }],
    label: (t) => `Tool ${t}`,
  });
  assert.equal(card.steps, 2, "steps count tool calls, as the limit does");
  assert.equal(card.spent, 1.12); assert.equal(card.spentPct, 28);
  assert.equal(card.minutes, 14); assert.equal(card.timePct, 47);
  assert.deepEqual(card.lines, [{ label: "Tool a", done: true }, { label: "Tool b", done: false }], "the newest is what it is on now");
  assert.deepEqual(limitsOf({ maxSteps: 500, maxCostUsd: 50, maxMs: 1e9 }), { maxSteps: 80, maxCostUsd: 5, maxMs: 30 * 60_000 }, "saved limits never read above the ceiling");
  assert.equal(limitsOf(null), null);
  assert.equal(runLengthLine({ long: 1, tool_calls: 41 }, 2.3, 22), "Long · 41 steps · $2.30 · 22 min");
  assert.equal(runLengthLine({ tool_calls: 9 }, 0.06, 1), null);

  // ---- the runner: a long run saves its place, and the next hop picks it up where it was
  const { spec: s } = readSpec({ name: "Ivy", directive: "Plan the reorder.", model: "claude-haiku-5-5", effort: "low", tools: ["mercury_balances"], limits: { maxSteps: 3, maxCostUsd: 0.5 } });
  let now = 0;
  let place: Record<string, unknown> | null = null, hopTotals: { costUsd: number } | null = null, began = false;
  const longOpts = (o: Partial<Parameters<typeof runExplore>[1]["long"] & object> = {}) => ({
    limits: { maxSteps: 80, maxCostUsd: 4, maxMs: 30 * 60_000, long: true }, runStart: 0, hops: 0, clock: () => now,
    begin: async () => { began = true; }, stopAsked: async () => false,
    hop: async (st: Record<string, unknown>, t: { costUsd: number }) => { place = JSON.parse(JSON.stringify(st)); hopTotals = t; return null; },
    ...o,
  });
  const h1 = await runExplore(s, { agentId: "scratch", desk: true, long: longOpts(), client: fake((t) => { if (t === 2) now = HOP_MS; return call(t); }) });
  assert.ok(began, "a long run is marked long before its first turn");
  assert.equal(h1.hopped, true, "past HOP_MS it saved its place");
  assert.equal(h1.finished, false);
  assert.ok(place, "the place was handed to be saved");
  const p = place as unknown as Record<string, unknown>;
  assert.equal(p.toolCalls, 3, "three steps in, beyond the spec's own 3-step limit is still allowed");
  assert.equal(p.turn, 2);
  assert.ok(Array.isArray(p.messages) && (p.messages as unknown[]).length === 7, "the conversation so far rides along");
  assert.ok((p.steps as { output?: unknown }[]).every((x) => x.output === undefined), "step outputs stay in run_steps, not the place");
  assert.ok(hopTotals!.costUsd > 0, "what it spent so far goes on the row");
  // the next hop
  now = HOP_MS + 5_000;
  const seen: number[] = [];
  const h2 = await runExplore(s, { agentId: "scratch", desk: true, long: longOpts({ hops: 1, resume: p, runStart: 0, begin: async () => { throw new Error("only the first hop begins"); } }), client: fake((t, body) => {
    seen.push(body.messages.length);
    return t === 0 ? call(9) : finish("Priced 2 of 3 suppliers; Oak next.");
  }) });
  assert.equal(seen[0], 7, "the next hop sends the whole conversation back");
  assert.equal(h2.finished, true);
  assert.equal(h2.leftOff, "Priced 2 of 3 suppliers; Oak next.");
  assert.equal(h2.steps[0].idx, 0);
  assert.deepEqual(h2.steps.map((x) => x.idx), [...h2.steps.keys()], "step numbers carry on across hops");
  assert.ok((h2.costUsd ?? 0) > hopTotals!.costUsd, "the cost adds up across hops");
  assert.equal(h2.metrics?.long, 1); assert.equal(h2.metrics?.hops, 1);
  assert.equal(h2.metrics?.tool_calls, 4);

  // Stop: one more turn asking for finish and left_off, so the work and the note are saved
  now = 0;
  let asked = false;
  const st = await runExplore(s, { agentId: "scratch", desk: true, long: longOpts({ stopAsked: async () => asked }), client: fake((t, body) => {
    if (t === 0) { asked = true; return call(0); }
    const last = body.messages[body.messages.length - 1];
    assert.ok(JSON.stringify(last.content).includes(WRAP_NOTE.slice(0, 30)), "the wrap-up note rides with the last tool results");
    assert.ok(JSON.stringify(last.content).includes("the owner pressed Stop"));
    return finish("Stopped at Oak.");
  }) });
  assert.equal(st.finished, true); assert.equal(st.leftOff, "Stopped at Oak.");
  // a model that ignores the wrap-up stops there and says why
  now = 0;
  const ig = await runExplore(s, { agentId: "scratch", desk: true, long: longOpts({ stopAsked: async () => true }), client: fake((t) => call(t)) });
  assert.equal(ig.finished, false);
  assert.match(ig.summary, /Stopped at the owner pressed Stop/);
  // the time limit, and a place too big to carry, wrap up too
  now = 30 * 60_000;
  const tl = await runExplore(s, { agentId: "scratch", desk: true, long: longOpts(), client: fake(() => finish("Out of time.")) });
  assert.equal(tl.finished, true);
  now = 0;
  const big = await runExplore(s, { agentId: "scratch", desk: true, long: longOpts({ hop: async () => "size" }), client: fake((t, body) => {
    if (t === 0) { now = HOP_MS; return call(0); }
    assert.ok(JSON.stringify(body.messages[body.messages.length - 1].content).includes("the most a run may carry between hops"));
    return finish("Too big to carry.");
  }) });
  assert.equal(big.finished, true); assert.equal(big.hopped, undefined);
  // a quick run keeps the spec's limits and never hops
  now = 0;
  const q = await runExplore(s, { agentId: "scratch", client: fake((t) => { now = HOP_MS * 2; return call(t); }) });
  assert.equal(q.hopped, undefined);
  assert.match(q.summary, /3-step limit/);

  // ---- wiring
  const runs = read("core/runs.ts"), built = read("core/built.ts"), chain = read("core/chain.ts"), jobs = read("app/api/jobs/[id]/route.ts");
  assert.ok(JOB_KINDS.includes("run_continue"));
  const mig = "supabase/migrations/20270204090000_long_runs.sql";
  assert.ok(existsSync(mig));
  const sql = read(mig);
  for (const c of ["run_length", "state jsonb", "hops integer", "stop_at timestamptz", "'run_continue'"]) assert.ok(sql.includes(c), `migration has ${c}`);
  assert.ok(!/drop table|drop column|delete from/i.test(sql), "the migration is additive");
  assert.match(jobs, /job\.kind === "run_continue"[\s\S]*continueLong\(/, "the worker runs the next hop");
  assert.match(chain, /export async function continueLong[\s\S]*withRun\(found\.id, hop\.trigger,[\s\S]*\{ resume: p\.runId \}\)/, "every hop goes through withRun, in the run row it started with");
  assert.match(chain, /res\.hopped[\s\S]*continues as a long run/, "a chain waits for its long step");
  assert.match(chain, /resumeChain\(origin, ctx, p\.runId/, "and goes on after the last hop");
  assert.match(runs, /opts\.resume[\s\S]*blockedReason|blockedReason[\s\S]*opts\.resume/, "the on-duty and budget checks run at every hop");
  assert.match(runs, /if \(res\.hopped\) return/, "a hop leaves the row running");
  assert.match(runs, /wasLong \? \{ state: null \}/, "the place is cleared when the run ends");
  assert.match(built, /mayRunLong\(/, "only real runs of the job may be long");
  assert.match(read("core/long-run.ts"), /scrubSecrets/, "the saved place is scrubbed");
  assert.match(read("app/api/dispatch/route.ts"), /failLostRuns\(/, "lost long runs are swept");
  const actions = read("dashboard/actions.ts");
  for (const fn of ["setRunLength", "stopLongRun"]) {
    const body = actions.slice(actions.indexOf(`export async function ${fn}(`), actions.indexOf(`export async function ${fn}(`) + 1600);
    assert.match(body, /asRole\("owner"\)/, `${fn} is owner only`);
    assert.match(body, /await audit\(me,/, `${fn} is on Audit`);
  }
  assert.match(actions.slice(actions.indexOf("export async function setRunLength(")), /looser\.length && !controlsOn\(\)[\s\S]*Confirm first/, "Long needs real runs on and a confirm");
  const page = read("dashboard/components/agentPage.tsx");
  assert.ok(!/Step limit a run|Cost cap a run/.test(page), "the Job part no longer edits steps or cost");
  assert.match(page, /k="length"/, "How it works has the Run length part");
  assert.match(page, /<LongRunCard/, "Its work has the live card");
  const card2 = read("dashboard/components/longRun.tsx");
  assert.match(card2, /\/agents\/\$\{agentId\}\/live/, "the live card polls its own small route");
  assert.ok(!/setInterval\([^\n]*router\.refresh/.test(card2), "it never refreshes the page on a timer");
  assert.ok(existsSync("app/(room)/agents/[id]/live/route.ts"));
  assert.match(read("app/(room)/agents/[id]/live/route.ts"), /memberFromCookie[\s\S]*withOrg\(me\.orgId/, "the live route runs as the signed-in member's business");
  assert.match(read("docs/desk.md"), /## Long runs/);
  console.log("check:long-runs ok");
}

withOrg(TEST_ORG, main).catch((e) => { console.error(e); process.exit(1); });
