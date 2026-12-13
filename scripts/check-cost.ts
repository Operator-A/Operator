// What an agent costs (card 155, core/cost-rules.ts): `npm run check:cost`. No database.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MIN_REAL_RUNS, REAL_RUNS, estimateRun, realCost, runCost, usd } from "../core/cost-rules";
import { modelDef } from "../integrations/models";

const price = (id: string) => { const m = modelDef(id); return m ? { in: m.in, out: m.out } : null; };
const near = (a: number | null, b: number, why: string) => assert.ok(a != null && Math.abs(a - b) < 0.0005, `${why}: ${a} vs ${b}`);

// the estimate: a turn per tool plus a wrap-up, capped, null without a price
// the old finance pack's CFO spec, kept here as a fixed example (the packs left with the agents, decided 2026-12-13)
const cfo = { model: "claude-sonnet-5-5", effort: "medium" as const, tools: ["calc_daily_snapshot", "calc_burn_rate", "report_kpi_snapshot", "goal_progress", "week_plan", "plan_week", "propose"], limits: { maxSteps: 12, maxCostUsd: 0.75 } };
near(estimateRun(cfo, price(cfo.model)), 0.179, "the CFO template's estimate a run");
assert.equal(estimateRun({ ...cfo, limits: { ...cfo.limits, maxCostUsd: 0.05 } }, price(cfo.model)), 0.05, "never more than its cap");
assert.equal(estimateRun(cfo, null), null, "no price, no estimate");
assert.ok(estimateRun({ ...cfo, effort: "high" }, price(cfo.model))! > estimateRun({ ...cfo, effort: "low" }, price(cfo.model))!, "more effort costs more");

// real runs replace the estimate after MIN_REAL_RUNS; only finished, non-try runs; the last REAL_RUNS
const run = (cost: number, o: Partial<{ agent_id: string; status: string; trigger: string }> = {}) => ({ agent_id: "cfo", status: "ok", trigger: "schedule", cost_usd: cost, ...o });
assert.equal(realCost([run(0.01), run(0.01)], "cfo"), null, `fewer than ${MIN_REAL_RUNS} real runs: no average yet`);
assert.deepEqual(realCost([run(0.004), run(0.006), run(0.008), run(9, { trigger: "preview" }), run(9, { status: "failed" }), run(9, { agent_id: "x" })], "cfo"), { count: 3, avg: 0.006 });
const many = [...Array(REAL_RUNS).fill(0).map(() => run(0.01)), ...Array(10).fill(0).map(() => run(5))];
near(realCost(many, "cfo")!.avg, 0.01, "only the newest runs count");
assert.deepEqual(runCost({ count: 6, avg: 0.006 }, 0.179), { perRun: 0.006, basis: "real", runs: 6 });
assert.deepEqual(runCost(null, 0.179), { perRun: 0.179, basis: "estimate", runs: 0 });
assert.deepEqual(runCost(null, null), { perRun: null, basis: "unknown", runs: 0 });

// money words
assert.equal(usd(0.0004), "under $0.001");
assert.equal(usd(0.006), "$0.006");
assert.equal(usd(5.375), "$5.38");

// one formula: the builder and the roster read core/cost-rules.ts, and the old ones are gone
const read = (f: string) => readFileSync(f, "utf8");
assert.match(read("dashboard/agentMap.ts"), /estimateRun\(/, "the agent map's estimate comes from core/cost-rules.ts");
assert.doesNotMatch(read("dashboard/roster.ts"), /avgCostOf/, "the roster's average comes from realCost");

console.log("check:cost ok");
