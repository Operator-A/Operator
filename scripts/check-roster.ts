// Checks the roster (dashboard/roster.ts): no database, no network. Run: npm run check:roster
import assert from "node:assert/strict";

import { buildCrew, costLabel, hueFor, memberOf, sinceLabel } from "../dashboard/roster";
import { runCost } from "../core/cost-rules";

const unknown = runCost(null, null);

const tools = { team_report: { label: "Your team", kind: "read" }, report_email_owner: { label: "Email the owner the result", kind: "report" }, gmail_draft_lead: { label: "Draft an email to a lead", kind: "action" } };

// an agent built in the app looks like any other: name from its live version, role from its seat
const reese = memberOf({ id: "b_reese", name: "Reese", role: "", icon: null, hue: null, manual_only: true, created_at: "2026-11-14T15:40:00Z" },
  { name: "Rico", mandate: "Head of sales: watches the pipeline", tools: ["team_report", "report_email_owner"], maxCostUsd: 0.25 },
  { tools, cost: unknown, seatTitle: "Head of sales" });
assert.equal(reese.name, "Rico");
assert.equal(reese.role, "Head of sales");
assert.equal(reese.tier, "Report");
assert.equal(reese.icon, "cpu");
assert.equal(reese.hue, hueFor("b_reese"));
assert.equal(reese.estCostLabel, "Up to $0.25");
assert.equal(reese.writes, "Email the owner the result");
assert.equal(reese.since, "Nov 14");
assert.equal(reese.manualOnly, true);
assert.deepEqual(reese.schedule, { kind: "manual" }, "agents run only as steps of jobs (chains removed, jobs slice 2)");

// a row's own role and avatar win; an action makes it Draft; no seat and no role says so
const rowan = memberOf({ id: "wholesale_hunter", name: "Rowan", role: "Wholesale Hunter", icon: "compass", hue: "#F5D35C", manual_only: true }, { name: "Rowan", tools: ["gmail_draft_lead"] }, { tools, cost: runCost({ count: 4, avg: 1.02 }, 0.004), seatTitle: "Wholesale prospecting" });
assert.equal(rowan.role, "Wholesale Hunter");
assert.equal(rowan.tier, "Draft");
assert.equal(rowan.estCostLabel, "About $1.02");
assert.equal(rowan.perRun, 1.02);
assert.equal(rowan.costBasis, "real");
assert.deepEqual(rowan.schedule, { kind: "manual" });
assert.equal(memberOf({ id: "x", name: "X" }, { tools: [] }, { tools, cost: unknown, seatTitle: null }).role, "Built in the app");
// before the roster migration there is no manual_only column: count it as by hand only
assert.equal(memberOf({ id: "x", name: "X" }, { tools: [] }, { tools, cost: unknown, seatTitle: null }).manualOnly, true);
assert.equal(memberOf({ id: "x", name: "X" }, null, { tools, cost: unknown, seatTitle: null }).job, "No job line yet");

assert.equal(costLabel(runCost({ count: 3, avg: 0 }, 0.1), 0.5), "$0");
assert.equal(costLabel(runCost({ count: 3, avg: 0.0031 }, 0.1), 0.5), "About $0.003");
assert.equal(costLabel(runCost(null, 0.18), 0.75), "About $0.18 (estimate)");
assert.equal(costLabel(unknown, undefined), "Unknown");
assert.equal(sinceLabel("2026-10-29T17:00:00Z"), "Oct 29");
assert.equal(sinceLabel(null), undefined);

// the roster: every agent with a live version, in order; no planned seats (card 134: a seat with no agent is open)
const r = buildCrew([reese, rowan]);
assert.deepEqual(r.crew.map((m) => m.id), [reese.id, rowan.id]);
assert.equal(r.byId.b_reese.name, "Rico");
assert.deepEqual(Object.keys(r).sort(), ["byId", "crew"]);

console.log("check:roster OK");
