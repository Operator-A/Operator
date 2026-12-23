// Born teammates (docs/job-maps.md, jobs slice 3b, decided 2026-12-13): what counts as a clean run, the streak that makes an
// offer (10 in a row, restarted by Not now), a teammate's record, its name and a job's brief, and the wiring: only the
// owner's tap makes, edits or ends a teammate (asRole), a teammate's how is copied over a step from the teammate in code
// and never from the request, one job's save never rewrites a teammate, nothing is granted, and the migration is additive.
// Run: npm run check:teammates
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TEAMMATE, initials, isClean, offers, readBrief, readName, recordOf, recordWords, streakOf, type StepOutcome } from "../core/teammate-rules";
import { readMap, stepPrompt, type Catalog, type ModelStep } from "../core/jobmap-rules";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const o = (x: Partial<StepOutcome> = {}): StepOutcome => ({ state: "done", attempts: 0, sentBack: false, edited: false, costUsd: 0.04, at: "2026-12-13T10:00:00Z", ...x });
const at = (n: number) => new Date(Date.UTC(2026, 11, 13, 12) - n * 36e5).toISOString();

// a clean run: done the first time, never sent back, no card edited
assert.ok(isClean(o()));
assert.ok(!isClean(o({ attempts: 1 })), "a retry isn't clean");
assert.ok(!isClean(o({ sentBack: true })), "a send-back isn't clean");
assert.ok(!isClean(o({ edited: true })), "an edited card isn't clean");
assert.ok(!isClean(o({ state: "blocked" })));

// the streak, newest first; runs still going don't count either way
const ten = Array.from({ length: 10 }, (_, i) => o({ at: at(i) }));
assert.equal(streakOf(ten), 10);
assert.equal(streakOf([o({ state: "doing", at: at(0) }), ...ten]), 10, "a run still going is skipped");
assert.equal(streakOf([o({ state: "yours", at: at(0) }), ...ten]), 10, "a step waiting on a person is skipped");
assert.equal(streakOf([...ten.slice(0, 4), o({ sentBack: true, at: at(4) }), ...ten.slice(5)]), 4, "a send-back starts the count again");
assert.equal(streakOf([o({ state: "blocked", at: at(0) }), ...ten]), 0, "the newest blocked: no streak");
assert.equal(streakOf(ten, at(5)), 5, "Not now: only runs after it count");
assert.equal(streakOf([]), 0);
assert.ok(offers({ teammate: false, streak: 10 }));
assert.ok(!offers({ teammate: false, streak: 9 }), "9 isn't enough");
assert.ok(!offers({ teammate: true, streak: 40 }), "never offered twice");
assert.equal(TEAMMATE.streak, 10, "the approved bar");

// the record, worked out in code
const r = recordOf([o({ at: at(0) }), o({ sentBack: true, at: at(1), costUsd: 0.1 }), o({ state: "doing", at: at(2) }), o({ attempts: 1, at: at(3) })]);
assert.deepEqual([r.runs, r.clean, r.sentBack], [3, 1, 1], "finished runs only");
assert.equal(r.avgUsd, 0.06);
assert.deepEqual(r.squares, ["other", "back", "clean"], "oldest first");
assert.equal(recordOf(Array.from({ length: 50 }, (_, i) => o({ at: at(i) }))).runs, TEAMMATE.window, "only the last 30");
assert.equal(recordOf(Array.from({ length: 50 }, (_, i) => o({ at: at(i) }))).squares.length, TEAMMATE.squares);
assert.equal(recordWords({ runs: 0, clean: 0 }), "No runs yet");
assert.equal(recordWords({ runs: 14, clean: 13 }), "13 of 14 clean");

// names and briefs
assert.equal(readName("  Copy   writer "), "Copy writer");
assert.deepEqual(readName(""), { problem: "Give it a name." });
assert.ok(typeof readName("x".repeat(41)) !== "string", "40 characters at most");
assert.ok(typeof readName("see https://x.co") !== "string", "no links");
assert.ok(typeof readName("me@x.co") !== "string", "no addresses");
assert.equal(readBrief("x".repeat(900)).length, TEAMMATE.briefMax);
assert.equal(initials("Copywriter"), "CO");
assert.equal(initials("Fact checker"), "FC");

// a step names a teammate only as a doer id; the brief is kept only with one, and reaches the prompt as this job's words
const cat: Catalog = { tools: { shopify_products: { kind: "read", label: "Products" } }, models: new Set(["claude-sonnet-5-5"]) };
const step = (x: Record<string, unknown>) => readMap({ title: "T", steps: [{ title: "Write", kind: "model", model: "claude-sonnet-5-5", instructions: "Write it.", tools: [], doneWhen: "Written", ...x }] }, cat).map.steps[0] as ModelStep;
assert.equal(step({ teammate: "s_abc123", brief: "Only the first product." }).teammate, "s_abc123");
assert.equal(step({ teammate: "s_abc123", brief: "Only the first product." }).brief, "Only the first product.");
assert.equal(step({ teammate: "agent_kit" }).teammate, undefined, "only a doer id");
assert.equal(step({ brief: "no teammate" }).brief, undefined, "a brief needs a teammate");
const p = stepPrompt({ job: "J", step: step({ teammate: "s_abc123", brief: "Only the first product." }), n: 1, of: 1, today: "Dec 13", inputs: [], practice: false });
assert.match(p, /In this job: Only the first product\./);

// wiring
const core = read("core/teammates.ts");
const make = core.slice(core.indexOf("export async function makeTeammate"), core.indexOf("\nexport", core.indexOf("export async function makeTeammate") + 10));
assert.match(make, /streakOf\(/, "the streak is checked again in code at the tap");
assert.match(make, /TEAMMATE\.max/, "a cap on teammates");
assert.match(make, /audit\(/);
assert.doesNotMatch(make, /trust_levels|setLevel|tools:/, "making a teammate grants nothing and moves no level");
const res = core.slice(core.indexOf("export async function resolveTeammates"), core.indexOf("\nexport", core.indexOf("export async function resolveTeammates") + 10));
assert.match(res, /teammate_at/, "only a teammate of this business");
assert.match(res, /sp\.directive/, "the how comes from the teammate's own spec, not the request");
assert.match(res, /goes on a tool step|only writes/, "a teammate goes only on a step of its kind");
const edit = core.slice(core.indexOf("export async function editTeammate"), core.indexOf("\nexport", core.indexOf("export async function editTeammate") + 10));
assert.match(edit, /\.\.\.sp, name, directive: instructions, model/, "an edit keeps its tools: reads and action never change here");
const jm = read("core/jobmaps.ts");
assert.match(jm, /resolveTeammates\((map\.steps|withPages)\)/, "saveJob checks teammates");
assert.match(jm, /if \(\(s\.kind === "model" \|\| s\.kind === "action"\) && s\.teammate && s\.doer && mates\.has\(s\.doer\)\) \{ out\.push\(s\); continue; \}/, "one job's save never rewrites a teammate");
assert.match(jm, /!wasMate\.has\(s\.doer\)/, "a teammate's doer never goes to a plain step");
const acts = read("dashboard/teamActions.ts");
for (const f of ["makeTeammateNow", "skipTeammateOffer", "editTeammateNow", "unTeammateNow"]) {
  const body = acts.slice(acts.indexOf(`export async function ${f}`), acts.indexOf("\n}", acts.indexOf(`export async function ${f}`)));
  assert.match(body, /asRole\("owner"\)/, `${f} is owner only`);
}
assert.doesNotMatch(acts + read("dashboard/components/teamClient.tsx"), /router\.refresh/);
const sql = read("supabase/migrations/20270304090000_teammates.sql");
assert.match(sql, /add column if not exists teammate_at/);
assert.doesNotMatch(sql, /drop |delete from|update /i, "additive");
assert.doesNotMatch(read("dashboard/nav-rules.ts"), /label: "Team"/, "Team left the menu (simpler menu, decided 2026-12-22): teammates are listed on Jobs");
assert.match(read("dashboard/components/jobsClient.tsx"), /A teammate/, "the editor offers teammates");
assert.match(read("dashboard/inbox.ts"), /source: "teammate"/, "offers reach the Inbox");
assert.doesNotMatch(read("core/gateway/index.ts"), /teammate/, "the gateway never reads teammates");
console.log("check:teammates ok");
