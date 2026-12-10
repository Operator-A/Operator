// Hire, train and retire (docs/lifecycle.md, slice 1): each agent's stage and its training count. Checks the pure rules
// (core/lifecycle-rules.ts: the streak, who may move a stage, the Allow lock) and the wiring read from source: only
// owner-only actions move an agent up, a cap breach moves it down, Allow is refused in training at every door, the
// migration is additive and back-fills working agents as On its own. No database, no network.
// Run: npm run check:lifecycle
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  RETIRE_WHY_MAX, TRAINING_RUNS, allowLocked, allowLockedWhy, breachStage, chainsOff, chainsUsing, finished, onDutyStage, planMove, readStage, retiredLine,
  retiredRows, retireLines, retireWhy, stepLines, streak, turnedDownOf, verdictsOf, type RetireFacts,
  RETIRE_SNOOZE_DAYS, lifeNeeds, retireHint, stageChip, stageForClaude, type HintInput, type LifeRow,
} from "../core/lifecycle-rules";
import type { Chain } from "../core/flow-rules";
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

// slice 2: retire from any stage but Retired; rehire only from Retired, back to New hire (still off duty)
for (const st of ["new", "training", "own"] as const) assert.deepEqual(planMove("retire", st, 0, "Ada"), { to: "retired" }, `retire from ${st}`);
assert.match((planMove("retire", "retired", 0, "Ada") as { problem: string }).problem, /already retired/);
assert.deepEqual(planMove("rehire", "retired", 0, "Ada"), { to: "new" });
for (const st of ["new", "training", "own"] as const) assert.ok("problem" in planMove("rehire", st, 0, "Ada"), `no rehire from ${st}`);
for (const m of ["graduate", "skip", "back"] as const) assert.ok("problem" in planMove(m, "retired", 5, "Ada"), `no ${m} while retired`);
assert.ok("problem" in planMove("retire", null, 0, "Ada"), "nothing moves before the migration");

// the reason: one line, at most RETIRE_WHY_MAX, only text
assert.equal(retireWhy("  Wholesale  is on hold\n until spring. "), "Wholesale is on hold until spring.");
assert.equal(retireWhy("x".repeat(500)).length, RETIRE_WHY_MAX);
assert.equal(retireWhy(42), "");

// chains it runs in turn off (decided 2026-12-07); chains already off, or without it, stay as they are
const ch = (key: string, on: boolean, agents: string[]): Chain => ({ key, name: key, on, start: { type: "button" }, steps: agents.map((agent) => ({ agent })) });
const flow = [ch("monday", true, ["ada", "rico"]), ch("off", false, ["ada"]), ch("other", true, ["rico"]), { ...ch("ask", true, []), steps: [{ ask: { model: "m", prompt: "p", maxUsd: 0.1 } }] } as Chain];
assert.deepEqual(chainsUsing(flow, "ada").map((c) => c.key), ["monday"], "only chains that are on and have its step");
const after = chainsOff(flow, ["monday"]);
assert.deepEqual(after.map((c) => [c.key, c.on]), [["monday", false], ["off", false], ["other", true], ["ask", true]]);
assert.equal(after[0].steps.length, 2, "the step is kept, not skipped: the chain is off instead");

// the confirm's lines, in the mockup's order, with real names; empty parts left out
const facts: RetireFacts = { name: "Ada", seat: { title: "Lead finder", dept: "Marketing", boss: "Rico" }, chains: ["Monday leads"], drafts: ["First note to a cafe", "First note to a market"], allow: 1, onDuty: true };
assert.deepEqual(retireLines(facts).map((l) => l.head), ["Goes off duty", "Its seat opens", "1 chain turns off", "2 drafts are dropped", "Allow goes back", "Kept"]);
assert.equal(retireLines(facts)[1].sub, "Lead finder, under Rico in Marketing.");
assert.equal(retireLines(facts)[4].sub, "Its one action on Allow returns to Ask me.");
const bare = retireLines({ ...facts, seat: null, chains: [], drafts: [], allow: 0, onDuty: false });
assert.deepEqual(bare.map((l) => l.head), ["Stays off duty", "Kept"]);
assert.match(retireLines({ ...facts, drafts: ["a", "b", "c", "d", "e"] })[3].sub, /a, b, c and 2 more/);

// the Retired list: newest retirement per agent, only agents still retired, the reason cleaned
const rows = [
  { target: "hal", at: "2027-01-04T10:00:00Z", detail: { dept: "d", why: "Season is over" } },
  { target: "rae", at: "2026-11-20T10:00:00Z", detail: { dept: "d", why: null } },
  { target: "hal", at: "2026-10-01T10:00:00Z", detail: { dept: "d", why: "older" } },
  { target: "back", at: "2026-10-01T10:00:00Z", detail: { dept: "d" } },
];
assert.deepEqual(retiredRows(rows, new Set(["hal", "rae"])), [{ id: "hal", at: "2027-01-04T10:00:00Z", why: "Season is over" }, { id: "rae", at: "2026-11-20T10:00:00Z", why: "" }], "a rehired agent drops off the list");
assert.equal(retiredLine("Jan 4", "Season is over"), "Retired Jan 4 · “Season is over”");
assert.equal(retiredLine("Nov 20", ""), "Retired Nov 20");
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
  assert.match(fn("startFirstJob"), /startTraining\(ids\)/);
  assert.match(actions, /planUse\(\{[^}]*stage: st\?\.stage/, "Can do and Connections pass the stage to planUse");
  for (const f of ["graduateAgent", "skipTraining", "sendBackToTraining"]) assert.match(fn(f), /audit\(me, "/, `${f} is on Audit`);
  const trust = src("core/trust.ts");
  assert.match(trust, /export async function acceptOffer[\s\S]{0,120}await mayAllow\(agentId\)/, "accepting a suggestion is locked in training too");
  assert.match(trust, /export async function setLevel[\s\S]{0,260}await mayAllow\(agentId\)/, "and any Allow");
  const gw = src("core/gateway/index.ts");
  assert.match(gw, /export async function onBreach[\s\S]{0,500}backToTraining\(b\.agentId/, "a cap breach sends it back to training");
  const life = src("core/lifecycle.ts");
  assert.match(life, /\.eq\("stage", from\)/, "a move only lands from the stage it was read in");
  assert.match(life, /export async function backToTraining[\s\S]*demote\(/, "back to training puts every Allow back to Ask me");
  assert.ok(!/stage:\s*"own"/.test(src("core/gateway/index.ts")), "the gateway never moves an agent up");
  const mig = src("supabase/migrations/20270130090000_agent_stage.sql");
  assert.match(mig, /add column if not exists stage text not null default 'new'/);
  assert.match(mig, /check \(stage in \('new', 'training', 'own', 'retired'\)\)/);
  assert.match(mig, /set stage = 'own'[\s\S]*a\.enabled[\s\S]*r\.org_id = a\.org_id/, "back-fill: working agents are On its own, matched within their org");
  assert.ok(!/drop table|drop column|delete from/i.test(mig), "additive");
  const page = src("app/(room)/agents/[id]/page.tsx");
  assert.match(page, /graduate: me\.role === "owner" \? graduateAgent/);
  assert.match(page, /skip: me\.role === "owner" \? skipTraining/);
  assert.match(page, /rate: atLeast\(me\.role, "approver"\) \? react/);
  // slice 2: retire and rehire are the owner's; retire does everything it lists, through the gateway's own demote
  assert.match(fn("retireAgent"), /asRole\("owner"\)/, "only the owner retires");
  assert.match(fn("retireAgent"), /if \(!confirmed\)/, "retire asks for a confirm");
  assert.match(fn("retirePreview"), /asRole\("owner"\)/);
  assert.match(fn("rehireAgent"), /asRole\("owner"\)/, "only the owner rehires");
  assert.match(fn("rehireAgent"), /audit\(me, "rehire_agent"/);
  assert.match(fn("setEnabled"), /stage === "retired"\) return/, "a retired agent can't go on duty: rehire first");
  const retire = life.slice(life.indexOf("export async function retireNow"), life.indexOf("export async function rehireNow"));
  assert.match(retire, /update\(\{ enabled: false \}\)/, "off duty");
  assert.match(retire, /moveStage\(agentId, st!\.stage, plan\.to\)/, "stage Retired, only from the stage it was read in");
  assert.match(retire, /await unseat\(agentId\)/, "its seat opens");
  assert.match(retire, /saveFlowVersion\(\{ chains: chainsOff\(/, "its chains turn off in a new flow version");
  assert.match(retire, /status: "expired"[^)]*reject_reason: "retired"[\s\S]*\.eq\("status", "pending"\)/, "its waiting drafts expire as retired");
  assert.match(retire, /dropAllows\(/, "Allow goes back to Ask me");
  assert.match(retire, /audit\(\{ email: by \}, "retire_agent", agentId, \{\s*dept:/, "the audit row names its department for the Retired list");
  assert.ok(!/\.delete\(/.test(life), "nothing is deleted");
  assert.match(life, /async function dropAllows[\s\S]*demote\(/);
  const rehire = life.slice(life.indexOf("export async function rehireNow"), life.indexOf("export async function retiredIn"));
  assert.match(rehire, /moveStage\(agentId, "retired", plan\.to\)/, "rehire: back to New hire");
  assert.ok(!/enabled: true/.test(rehire), "rehire leaves it off duty");
  // a head's retire proposal goes through the same retire; the old off-duty-only branch is gone
  const props = src("core/proposals.ts");
  assert.match(props, /await retireNow\(p\.agentId/);
  assert.ok(!/Off duty, not deleted/.test(props), "the old line is gone");
  assert.match(src("dashboard/proposalActions.ts"), /withActor\(me\.email, \(\) => acceptProposal\(id\)\)/, "the retire row names who said yes");
  // a retired agent never runs, not even a Preview; it is never offered for a chain step, a seat or After another agent
  assert.match(src("core/runs.ts"), /if \(agent\.stage === "retired"\) return "Agent is retired\."/);
  assert.match(src("dashboard/components/chains.tsx"), /const free = d\.palette\.filter\(\(a\) => !a\.retired/);
  assert.match(src("dashboard/org.ts"), /f\.crew\.filter\(\(a\) => f\.agents\[a\.id\]\?\.stage !== "retired"\)/);
  assert.match(src("dashboard/agentPage.ts"), /follow: roster\.crew\.filter\(\(x\) => x\.id !== id && roster\.agents\[x\.id\]\?\.stage !== "retired"\)/);
  assert.match(page, /retire: me\.role === "owner" \? retireAgent/);
  assert.match(page, /rehire: me\.role === "owner" \? rehireAgent/);
  assert.match(src("app/(room)/dept/[id]/page.tsx"), /<RetiredList [\s\S]{0,300}?rehire=\{owner \? rehireAgent : null\}/, "the Retired list's Rehire is the owner's");
  const ui = src("dashboard/components/agentLife.tsx");
  assert.ok(!/router\.refresh\(\)/.test(ui + src("dashboard/components/agentPage.tsx")), "no router.refresh after actions");
}

// ---- slice 3: stage chips, What needs you lines, retire hints, Claude reads the stage
{
  // the chip on a Scoreboard row (replaces Off duty), in the mockup's words
  assert.deepEqual(stageChip("training", 2), { word: "In training · 2 of 5", tone: "train" });
  assert.deepEqual(stageChip("training", 7), { word: "In training · 5 of 5", tone: "ready" }, "finished: ready, the owner decides");
  assert.deepEqual(stageChip("new", 0), { word: "New hire", tone: "new" });
  assert.deepEqual(stageChip("own", 0), { word: "On its own", tone: "own" });
  assert.equal(stageChip(null, 0), null, "no chip before the migration");
  assert.equal(stageChip("retired", 0), null);

  // retire hints: OPERATOR only suggests; Keep snoozes 30 days
  const D = 864e5, now = Date.parse("2026-12-31T12:00:00Z");
  const base: HintInput = { stage: "own", onDuty: true, stageAt: "2026-10-01T00:00:00Z", snoozeUntil: null, now, runs: [], decided: [], numberRed: false };
  assert.equal(retireHint(base), "No work in 30 days");
  assert.equal(retireHint({ ...base, runs: [{ at: new Date(now - 5 * D).toISOString(), trigger: "schedule", status: "ok" }] }), null, "a work run in 30 days");
  assert.equal(retireHint({ ...base, runs: [{ at: new Date(now - 5 * D).toISOString(), trigger: "preview", status: "ok" }] }), "No work in 30 days", "a preview isn't work");
  assert.equal(retireHint({ ...base, onDuty: false }), null, "off duty is a pause, not idle");
  assert.equal(retireHint({ ...base, stageAt: new Date(now - 10 * D).toISOString() }), null, "not 30 days in its stage yet");
  assert.equal(retireHint({ ...base, stage: "new" }), null, "never for a new hire");
  assert.equal(retireHint({ ...base, stage: "retired" }), null);
  assert.equal(retireHint({ ...base, stage: null }), null);
  assert.equal(retireHint({ ...base, snoozeUntil: new Date(now + D).toISOString() }), null, "Keep snoozes it");
  assert.equal(retireHint({ ...base, snoozeUntil: new Date(now - D).toISOString() }), "No work in 30 days", "the snooze ends");
  assert.equal(RETIRE_SNOOZE_DAYS, 30);
  const busy = { ...base, runs: [{ at: new Date(now - D).toISOString(), trigger: "schedule", status: "ok" }] };
  assert.equal(retireHint({ ...busy, numberRed: true }), "Its number has been red for 30 days");
  const dec = (down: number, n = 10) => Array.from({ length: n }, (_, i) => ({ status: i < down ? "rejected" : "approved" }));
  assert.equal(retireHint({ ...busy, decided: dec(6) }), "You turned down 6 of its last 10 drafts");
  assert.equal(retireHint({ ...busy, decided: dec(5) }), null, "5 of 10 isn't enough");
  assert.equal(retireHint({ ...busy, decided: dec(6, 9) }), null, "needs 10 decided drafts");
  assert.equal(retireHint({ ...busy, decided: [...dec(0, 10), ...dec(10, 10)] }), null, "only the newest 10 count");
  assert.equal(retireHint({ ...busy, stage: "training", decided: dec(8) }), "You turned down 8 of its last 10 drafts", "in training too");

  // What needs you: ready first, then up to 3 runs to rate (newest first) and "and N more", then suggestions
  const chip = (g: number) => ({ word: `In training · ${g} of 5` });
  const rows: LifeRow[] = [
    { id: "a", name: "Ada", chip: { word: "On its own" }, ask: null, ready: false, hint: "No work in 30 days" },
    { id: "s", name: "Sam", chip: chip(2), ask: { id: "r1", at: "2026-12-07T13:02:00Z" }, ready: false, hint: null },
    { id: "t", name: "Tia", chip: chip(1), ask: { id: "r2", at: "2026-12-07T15:00:00Z" }, ready: false, hint: null },
    { id: "u", name: "Ugo", chip: chip(0), ask: { id: "r3", at: "2026-12-06T15:00:00Z" }, ready: false, hint: null },
    { id: "v", name: "Vi", chip: chip(3), ask: { id: "r4", at: "2026-12-05T15:00:00Z" }, ready: false, hint: null },
    { id: "l", name: "Lou", chip: chip(5), ask: { id: "r5", at: "2026-12-07T16:00:00Z" }, ready: true, hint: null },
    { id: "o", name: "Otis", chip: { word: "On its own" }, ask: null, ready: false, hint: null },
  ];
  const { lines, moreRate } = lifeNeeds(rows, (at) => at.slice(11, 16));
  assert.deepEqual(lines.map((l) => `${l.kind}:${l.agentId}`), ["ready:l", "rate:t", "rate:s", "rate:u", "retire:a"]);
  assert.equal(moreRate, 1, "and 1 more");
  assert.equal(lines[0].title, "Lou finished training");
  assert.equal(lines[2].title, "Rate Sam’s run from 13:02");
  assert.equal(lines[2].sub, "2 of 5 good");
  assert.equal(lines[4].title, "Retire Ada? No work in 30 days");
  assert.equal(lines[4].sub, "OPERATOR never retires on its own");
  assert.deepEqual(lifeNeeds([], () => ""), { lines: [], moreRate: 0 }, "nothing when nothing needs you");

  // Claude reads the stage (read only)
  assert.deepEqual(stageForClaude("training", 2), { stage: "in training", training: "2 of 5 good runs in a row" });
  assert.match(stageForClaude("training", 5)!.training!, /finished, the owner decides/);
  assert.deepEqual(stageForClaude("own", null), { stage: "on its own", training: null });
  assert.equal(stageForClaude(null, null), null);

  // wiring: Keep is the owner's, audited; the snooze column is additive; the chip replaced Off duty
  const acts = src("dashboard/actions.ts");
  const keep = acts.slice(acts.indexOf("export async function keepAgent"), acts.indexOf("export async function", acts.indexOf("export async function keepAgent") + 10));
  assert.match(keep, /asRole\("owner"\)/, "only the owner keeps");
  assert.match(keep, /audit\(me, "keep_agent"/);
  assert.match(keep, /retire_snooze_until/);
  assert.ok(!/enabled|stage:/.test(keep), "Keep changes nothing but the snooze");
  assert.match(src("app/(room)/agents/[id]/page.tsx"), /keepOn: me\.role === "owner" \? keepAgent/);
  const mig = src("supabase/migrations/20270131090000_retire_snooze.sql");
  assert.match(mig, /add column if not exists retire_snooze_until timestamptz/);
  assert.ok(!/\b(drop|delete|update|rename)\b/i.test(mig.replace(/--.*$/gm, "")), "additive only");
  const card = src("dashboard/components/scoreboardCard.tsx");
  assert.match(card, /lf-chip/);
  assert.ok(!/asb-off|offChip|Off duty/.test(card + src("app/(room)/dept/[id]/page.tsx")), "the Off duty chip is gone");
  assert.ok(!/\.asb-off\b/.test(src("app/globals.css")));
  assert.match(src("app/(room)/page.tsx"), /<TeamNeeds rows=\{rows\} tz=\{f\.tz\} \/>/);
  assert.match(src("app/(room)/dept/[id]/page.tsx"), /<TeamNeeds rows=\{rows\} tz=\{tz\} \/>/);
  assert.match(src("dashboard/components/agentPage.tsx"), /d\.hint && !d\.retired && <RetireHint/);
  // OPERATOR never retires on its own: the hint is only words, and nothing outside the owner's actions calls retireNow
  for (const f of ["core/scoreboard.ts", "dashboard/agentPage.ts", "core/operator-mcp.ts", "dashboard/components/teamNeeds.tsx"]) assert.ok(!/retireNow|retireAgent/.test(src(f)), `${f} never retires`);
  // Claude: stage and training count read only; list_agents hides retired unless asked
  const mcp = src("core/operator-mcp.ts");
  assert.match(mcp, /stagesFor\(/);
  assert.match(mcp, /showRetired \|\| stages\?\.\[a\.id\]\?\.stage !== "retired"/);
  assert.match(src("core/operator-mcp-rules.ts"), /include_retired: \{ type: "string", enum: \["yes", "no"\]/);
  assert.ok(!/\.update\(|\.insert\(/.test(src("core/lifecycle.ts").slice(src("core/lifecycle.ts").indexOf("export async function stagesFor"))), "stagesFor only reads");
}

// the learning loop (docs/learning.md, slice 1): training is rated with the shared Rate row, Good / Not this, on every run
{
  const life = src("dashboard/components/agentLife.tsx");
  assert.match(life, /Rate each run Good or Not this under Its work\./);
  assert.ok(!/RateBox|VERDICT_WORDS|Not quite/.test(life), "the training card's own buttons are gone");
  const ap = src("dashboard/agentPage.ts");
  assert.ok(!/\bverdicts: /.test(ap) && !/ask: finished\(/.test(ap), "the page no longer picks one run to ask about");
  assert.match(ap, /rated: ratedRuns\(reacted\.data \?\? \[\]\)/, "every run's rating, from the reactions the page already reads");
}

console.log("check:lifecycle ok");
