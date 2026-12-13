// Hire, train and retire (docs/lifecycle.md, slice 1): each agent's stage and its training count. Checks the pure rules
// (core/lifecycle-rules.ts: the streak, who may move a stage, the Allow lock) and the wiring read from source: only
// owner-only actions move an agent up, a cap breach moves it down, Allow is refused in training at every door, the
// migration is additive and back-fills working agents as On its own. No database, no network.
// Run: npm run check:lifecycle
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RETIRE_WHY_MAX, TRAINING_RUNS, allowLocked, allowLockedWhy, breachStage, finished, onDutyStage, planMove, readStage, retiredRows, retireWhy, stepLines, streak, turnedDownOf, verdictsOf, } from "../core/lifecycle-rules";
import { planUse } from "../core/tool-use-rules";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const since = "2026-12-01T00:00:00Z";
const run = (id: string, day: number, o: Partial<{ trigger: string; status: string }> = {}) => ({ id, at: `2026-12-${String(day).padStart(2, "0")}T09:00:00Z`, trigger: o.trigger ?? "schedule", status: o.status ?? "ok" });

// stages read only from the four names; anything else is "before the migration"
assert.equal(readStage("training"), "training");
assert.equal(readStage("hired"), null);
assert.equal(readStage(undefined), null);

// up only by the owner's tap, down only by a breach
assert.equal(onDutyStage("new"), "training", "putting a new hire on duty starts its training");
assert.equal(onDutyStage("own"), "own", "an agent already on its own stays there when it goes back on duty");
assert.equal(onDutyStage(null), null);
assert.equal(breachStage("own"), "training", "a cap breach sends an agent on its own back to training");
assert.equal(breachStage("training"), "training");
assert.equal(breachStage("new"), "new", "never up");
assert.equal(breachStage(null), null);

// Allow is locked for a new hire and in training, open on its own; nothing locked before the migration
assert.ok(allowLocked("new") && allowLocked("training"));
assert.ok(!allowLocked("own") && !allowLocked(null));
assert.match(allowLockedWhy("Sam", "training"), /Skip training/);
assert.match(allowLockedWhy("Sam", "new"), /put it on duty/);

// the streak: newest back, good counts, unrated is skipped, failed / not / turned down ends it
{
  const runs = [run("a", 2), run("b", 3), run("c", 4), run("d", 5), run("e", 6)];
  const s = streak(runs, { a: "good", b: "good", c: "not", d: "good", e: "good" }, new Set(), since);
  assert.equal(s.good, 2, "a Not this ends the streak, so only the two after it count");
  assert.equal(s.ask, null, "every run is rated");
  assert.deepEqual(s.runs.map((r) => r.id), ["e", "d", "c", "b", "a"], "newest first");
}
{
  const runs = [run("a", 2), run("b", 3), run("c", 4)];
  const s = streak(runs, { a: "good", c: "good" }, new Set(), since);
  assert.equal(s.good, 2, "an unrated run neither counts nor breaks it");
  assert.equal(s.ask, "b", "the newest unrated finished run is the one asked about");
}
{
  const runs = [run("a", 2), run("b", 3, { status: "failed" }), run("c", 4)];
  assert.equal(streak(runs, { a: "good", c: "good" }, new Set(), since).good, 1, "a failed run ends it");
  assert.equal(streak(runs, { a: "good", c: "good" }, new Set(), since).ask, null, "a failed run isn't asked about");
}
{
  const runs = [run("a", 2), run("b", 3)];
  assert.equal(streak(runs, { a: "good", b: "good" }, new Set(["b"]), since).good, 0, "a turned-down draft in the run ends it");
}
{
  const runs = [run("old", 1, {}), run("chat", 3, { trigger: "chat" }), run("try", 3, { trigger: "preview" }), run("skip", 4, { status: "skipped" }), run("live", 5, { status: "running" }), run("a", 6)];
  const s = streak(runs, { old: "good", chat: "good", try: "good", a: "good" }, new Set(), "2026-12-02T00:00:00Z");
  assert.equal(s.good, 1, "runs before training began, chats, tries, skipped and running runs don't count");
  assert.deepEqual(s.runs.map((r) => r.id), ["a"]);
}
{
  const runs = Array.from({ length: 8 }, (_, i) => run(`r${i}`, i + 2));
  const v = Object.fromEntries(runs.map((r) => [r.id, "good"]));
  const s = streak(runs, v, new Set(), since);
  assert.equal(s.good, TRAINING_RUNS, "never more than five");
  assert.ok(finished("training", s.good));
  assert.ok(!finished("own", s.good) && !finished("training", TRAINING_RUNS - 1));
}
// ratings on an item of a run (a lead) aren't the run's rating; only good / not count
assert.deepEqual(verdictsOf([{ run_id: "a", verdict: "good" }, { run_id: "b", verdict: "meh" }, { run_id: null, verdict: "good" }]), { a: "good" });
assert.deepEqual([...turnedDownOf([{ agent_actions: { run_id: "x" } }, { agent_actions: [{ run_id: "y" }] }, { agent_actions: null }])].sort(), ["x", "y"]);

// moves: graduate needs five, skip doesn't, back only from On its own; nothing before the migration or once retired
assert.deepEqual(planMove("graduate", "training", 5, "Sam"), { to: "own" });
assert.match((planMove("graduate", "training", 4, "Sam") as { problem: string }).problem, /4 of 5/);
assert.deepEqual(planMove("skip", "training", 0, "Sam"), { to: "own" });
assert.ok("problem" in planMove("skip", "new", 0, "Sam"), "a new hire isn't on duty yet");
assert.ok("problem" in planMove("graduate", "own", 5, "Sam"));
assert.deepEqual(planMove("back", "own", 0, "Sam"), { to: "training" });
assert.ok("problem" in planMove("back", "training", 0, "Sam"));
assert.match((planMove("graduate", null, 5, "Sam") as { problem: string }).problem, /20270130090000_agent_stage\.sql/);
assert.ok("problem" in planMove("skip", "retired", 0, "Sam"));

assert.match((planMove("retire", "retired", 0, "Ada") as { problem: string }).problem, /already retired/);
assert.deepEqual(planMove("rehire", "retired", 0, "Ada"), { to: "new" });
for (const m of ["graduate", "skip", "back"] as const) assert.ok("problem" in planMove(m, "retired", 5, "Ada"), `no ${m} while retired`);
assert.ok("problem" in planMove("retire", null, 0, "Ada"), "nothing moves before the migration");

// the reason: one line, at most RETIRE_WHY_MAX, only text
assert.equal(retireWhy("  Wholesale  is on hold\n until spring. "), "Wholesale is on hold until spring.");
assert.equal(retireWhy("x".repeat(500)).length, RETIRE_WHY_MAX);
assert.equal(retireWhy(42), "");

// the Retired list: newest retirement per agent, only agents still retired, the reason cleaned
const rows = [
  { target: "hal", at: "2027-01-04T10:00:00Z", detail: { dept: "d", why: "Season is over" } },
  { target: "rae", at: "2026-11-20T10:00:00Z", detail: { dept: "d", why: null } },
  { target: "hal", at: "2026-10-01T10:00:00Z", detail: { dept: "d", why: "older" } },
  { target: "back", at: "2026-10-01T10:00:00Z", detail: { dept: "d" } },
];
assert.deepEqual(retiredRows(rows, new Set(["hal", "rae"])), [{ id: "hal", at: "2027-01-04T10:00:00Z", why: "Season is over" }, { id: "rae", at: "2026-11-20T10:00:00Z", why: "" }], "a rehired agent drops off the list");
assert.match(stepLines("training", 2, "Dec 3").training, /2 of 5/);
assert.equal(stepLines("own", 0, "Dec 3").own, "Since Dec 3");

// planUse refuses a write on Allow while training, not Ask me or Off, and not a read
{
  const tags = { id: "shopify_tag", label: "Tag orders", kind: "action", becomes: "shopify.add_tags", agents: "granted" as const };
  const base = { kind: "write" as const, defs: [tags], agentId: "sam", tools: ["shopify_tag"], level: "draft" as const, name: "Sam" };
  const r = planUse({ ...base, use: "allow", stage: "training" });
  assert.ok("problem" in r && /in training/.test(r.problem));
  assert.ok("problem" in planUse({ ...base, use: "allow", stage: "new" }));
  assert.ok(!("problem" in planUse({ ...base, use: "allow", stage: "own" })));
  assert.ok(!("problem" in planUse({ ...base, use: "allow" })), "before the migration nothing is locked");
  assert.ok(!("problem" in planUse({ ...base, use: "off", stage: "training" })), "Off always works");
  const read = planUse({ kind: "read", defs: [{ id: "q", label: "Q", kind: "read" }], agentId: "sam", tools: [], level: null, use: "allow", stage: "training" });
  assert.ok(!("problem" in read), "a read tool's Allow is just holding it");
}

// wiring
{
  const actions = src("dashboard/actions.ts");
  const fn = (name: string) => { const i = actions.indexOf(`export async function ${name}(`); assert.ok(i >= 0, name); return actions.slice(i, actions.indexOf("\nexport ", i + 10)); };
  assert.match(fn("graduateAgent"), /asRole\("owner"\)/, "only the owner lets it run on its own");
  assert.match(fn("graduateAgent"), /trainingOf\(/, "the count is read again on the server");
  assert.match(fn("skipTraining"), /asRole\("owner"\)/);
  assert.match(fn("skipTraining"), /if \(!confirmed\)/, "Skip training asks for a confirm");
  assert.match(fn("sendBackToTraining"), /asRole\("approver"\)/, "sending back only restricts, so an approver may");
  assert.match(fn("setEnabled"), /startTraining\(\[agentId\]\)/, "putting a new hire on duty starts its training");
  assert.match(actions, /planUse\(\{[^}]*stage: st\?\.stage/, "Can do and Connections pass the stage to planUse");
  for (const f of ["graduateAgent", "skipTraining", "sendBackToTraining"]) assert.match(fn(f), /audit\(me, "/, `${f} is on Audit`);
  const trust = src("core/trust.ts");
  assert.match(trust, /export async function acceptOffer[\s\S]{0,120}await mayAllow\(agentId\)/, "accepting a suggestion is locked in training too");
  assert.match(trust, /export async function setLevel[\s\S]{0,260}await mayAllow\(agentId\)/, "and any Allow");
  const gw = src("core/gateway/index.ts");
  assert.match(gw, /export async function onBreach[\s\S]{0,500}backToTraining\(b\.agentId/, "a cap breach sends it back to training");
  assert.ok(!/stage:\s*"own"/.test(src("core/gateway/index.ts")), "the gateway never moves an agent up");
  const mig = src("supabase/migrations/20270130090000_agent_stage.sql");
  assert.match(mig, /add column if not exists stage text not null default 'new'/);
  assert.match(mig, /check \(stage in \('new', 'training', 'own', 'retired'\)\)/);
  assert.match(mig, /set stage = 'own'[\s\S]*a\.enabled[\s\S]*r\.org_id = a\.org_id/, "back-fill: working agents are On its own, matched within their org");
  assert.ok(!/drop table|drop column|delete from/i.test(mig), "additive");
  // slice 2: retire and rehire are the owner's; retire does everything it lists, through the gateway's own demote
  assert.match(fn("retireAgent"), /asRole\("owner"\)/, "only the owner retires");
  assert.match(fn("retireAgent"), /if \(!confirmed\)/, "retire asks for a confirm");
  assert.match(fn("rehireAgent"), /asRole\("owner"\)/, "only the owner rehires");
  assert.match(fn("rehireAgent"), /audit\(me, "rehire_agent"/);
  assert.match(fn("setEnabled"), /stage === "retired"\) return/, "a retired agent can't go on duty: rehire first");
  // a retired agent never runs, not even a Preview; it is never offered for a seat
  assert.match(src("core/runs.ts"), /if \(agent\.stage === "retired"\) return "Agent is retired\."/);
}

{
  // wiring: Keep is the owner's, audited; the snooze column is additive; the chip replaced Off duty
  const acts = src("dashboard/actions.ts");
  const keep = acts.slice(acts.indexOf("export async function keepAgent"), acts.indexOf("export async function", acts.indexOf("export async function keepAgent") + 10));
  assert.ok(!/enabled|stage:/.test(keep), "Keep changes nothing but the snooze");
  const mig = src("supabase/migrations/20270131090000_retire_snooze.sql");
  assert.match(mig, /add column if not exists retire_snooze_until timestamptz/);
  assert.ok(!/\b(drop|delete|update|rename)\b/i.test(mig.replace(/--.*$/gm, "")), "additive only");
  assert.ok(!/\.asb-off\b/.test(src("app/globals.css")));
  // OPERATOR never retires on its own: the hint is only words, and nothing outside the owner's actions calls retireNow
  assert.ok(!/retireNow|retireAgent/.test(src("core/operator-mcp.ts")), "Claude's connection never retires");
  // Claude no longer reads agents (jobs slice 2 part 3f): no list_agents, so no stages there
  assert.ok(!/name: "list_agents"|include_retired/.test(src("core/operator-mcp-rules.ts")));
}

// the learning loop (docs/learning.md, slice 1): training is rated with the shared Rate row, Good / Not this, on every run

console.log("check:lifecycle ok");
