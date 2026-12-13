// Compare two models (docs/job-maps.md, jobs slice 5b, decided 2026-12-13): the map checker's compare step (two different
// models from the list, words for both, done is your pick), preflight's key check for each side, a compare step counting as
// work, how the drafts are kept on the row and read back, a person's pick or send-back, the score worked out in code from
// past picks (only the same two models, either side), the score card's "Use X only" turning the step into a plain writing
// step on the winner, the draft prompt marking earlier steps as data, and the blocked-step words; and the wiring: each draft
// is a run of its own doer through withRun with no tools, the pick is read from the row (never the request), "Use X only"
// works the winner out in code and goes through the owner's save, and the gateway and integrations never read compare rules.
// Run: npm run check:compare
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COMPARE_CAPS, COMPARE_DONE, PICK_VALUE, cleanDraft, comparePrompt, draftPreviews, draftsOf, keepOnly, readPick, scoreOf, scoreWords, shortName, sideOfValue, type PastPick } from "../core/compare-rules";
import { JOBMAP_CAPS, blockOf, givesNumber, hasDoer, outWords, preflight, readMap, startable, type Catalog, type JobMap } from "../core/jobmap-rules";
import { whoOf } from "../core/overview-rules";
import { TOOL_LIST } from "../core/tools/catalog";
import { MODEL_LIST } from "../integrations/models";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const cat: Catalog = { tools: Object.fromEntries(TOOL_LIST.map((t) => [t.id, { kind: t.kind, label: t.label }])), models: new Set(MODEL_LIST.map((m) => m.id)) };
const A = "claude-sonnet-5-5", B = "gpt-6.2-sol", C = "claude-haiku-5-5";
const label = (id: string) => MODEL_LIST.find((m) => m.id === id)?.label ?? id;

// ---- the map checker
const step = (x: Record<string, unknown>) => ({ title: "Write the caption", kind: "compare", model: A, modelB: B, instructions: "Write a caption under 125 characters.", ...x });
const ok = readMap({ title: "Ad", steps: [step({ doer: "s_aaaaaaaaaaaa", doerB: "s_bbbbbbbbbbbb", doneWhen: "the model says so", tools: ["shopify_products"] })] }, cat);
assert.deepEqual(ok.problems, []);
const s = ok.map.steps[0];
assert.equal(s.kind, "compare");
if (s.kind !== "compare") throw new Error("compare");
assert.equal(s.model, A); assert.equal(s.modelB, B);
assert.equal(s.doneWhen, COMPARE_DONE, "done is always the person's pick, never a model's words");
assert.equal(s.doer, "s_aaaaaaaaaaaa"); assert.equal(s.doerB, "s_bbbbbbbbbbbb");
assert.ok(!("tools" in s), "a compare step reads nothing: its doers hold no tools");
assert.equal(hasDoer(s), false, "a compare step's doers are never teammates or tool levels");
assert.equal(givesNumber(s), false, "the pick's number (1 or 2) never flows on as a number");
assert.match(readMap({ title: "Ad", steps: [step({ modelB: A })] }, cat).problems.join(" "), /two different models/);
assert.match(readMap({ title: "Ad", steps: [step({ modelB: "made-up" })] }, cat).problems.join(" "), /two models from the list/);
assert.match(readMap({ title: "Ad", steps: [step({ instructions: " " })] }, cat).problems.join(" "), /tell both models/);
assert.equal((readMap({ title: "Ad", steps: [step({ doer: "s_aaaaaaaaaaaa", doerB: "s_aaaaaaaaaaaa" })] }, cat).map.steps[0] as { doerB?: string }).doerB, undefined, "the two sides never share a doer");
assert.equal((readMap({ title: "Ad", steps: [step({ doer: "agent_x" })] }, cat).map.steps[0] as { doer?: string }).doer, undefined, "only a hidden doer's id is kept");
assert.equal(outWords(s, {}), "The draft you pick, for the next step");
assert.equal(whoOf(s), "check", "the overview shows it as AI drafts, you check");

// ---- preflight: each side's key
const facts = { modelsReady: new Set([A]), connected: new Set<string>(), realRunsOn: true };
const pf = preflight(ok.map, facts, true, cat);
assert.equal(pf.length, 1);
assert.match(pf[0].why, /Model B's provider has no key/);
assert.deepEqual(preflight(ok.map, { ...facts, modelsReady: new Set([A, B]) }, true, cat), []);

// ---- a compare step counts as work toward steps at once
const many: JobMap = { title: "x", why: "", budgetUsd: 5, steps: Array.from({ length: JOBMAP_CAPS.running + 1 }, (_, i) => ({ ...s, key: `c${i}`, title: `C${i}`, waitsOn: [] })) };
assert.equal(startable(many, many.steps.map((x, i) => ({ key: x.key, idx: i, state: "waiting" as const, value: null }))).length, JOBMAP_CAPS.running);

// ---- drafts on the row
const kept = draftPreviews([{ side: "a", model: A, text: "Weekday mornings, sorted.", usd: 0.012345 }, { side: "b", model: B, text: "x".repeat(5000), usd: 0.02 }]);
const back = draftsOf([{ tool: "Some card", title: "t", lines: ["not a draft"] }, ...kept]);
assert.equal(back.length, 2);
assert.deepEqual(back[0], { side: "a", model: A, text: "Weekday mornings, sorted.", usd: 0.0123 });
assert.equal(back[1].text.length, COMPARE_CAPS.chars, "a draft is cut to its cap");
assert.deepEqual(draftsOf(null), []);
assert.deepEqual(draftsOf("nope"), []);
assert.equal(cleanDraft("  “Quoted caption.”  "), "Quoted caption.");
assert.equal(cleanDraft(null), "");

// ---- a person's answer
assert.deepEqual(readPick("a"), { pick: "a" });
assert.deepEqual(readPick("b"), { pick: "b" });
assert.deepEqual(readPick("  shorter, please \u0007"), { note: "shorter, please" });
assert.equal(typeof readPick(""), "string");
assert.equal(typeof readPick(3), "string");
assert.equal(sideOfValue(PICK_VALUE.a), "a"); assert.equal(sideOfValue(PICK_VALUE.b), "b"); assert.equal(sideOfValue(3), null); assert.equal(sideOfValue(null), null);

// ---- short names
assert.equal(shortName("Claude Sonnet 5.5"), "Sonnet");
assert.equal(shortName("GPT-6.2 Sol"), "GPT");
assert.equal(shortName("Gemini 3.1 Pro (preview)"), "Gemini");

// ---- the score, from past picks newest first
const pick = (won: "a" | "b", a = A, b = B): PastPick => ({ a, b, won, usdA: 0.02, usdB: 0.03 });
const four = [pick("b"), pick("a"), pick("a"), pick("a")];
let sc = scoreOf(four, A, B);
assert.equal(sc.picks, 4); assert.equal(sc.card, null, "no card before 5 picks");
assert.deepEqual(sc.wins, { [A]: 3, [B]: 1 });
assert.equal(scoreWords(sc, label), "Sonnet 3, GPT 1");
sc = scoreOf([pick("a"), ...four, pick("b", A, C), pick("b", A, C)], A, B);
assert.equal(sc.picks, 5, "only picks between these two models count");
assert.deepEqual(sc.card, { winner: A, loser: B, won: 4, of: 5, saveUsd: 0.03 });
// the same two models on swapped sides still count, and the loser's cost is its own side's
sc = scoreOf([pick("b", B, A), pick("b", B, A), pick("a", B, A), pick("b", B, A), pick("b", B, A)], A, B);
assert.deepEqual(sc.card, { winner: A, loser: B, won: 4, of: 5, saveUsd: 0.02 });
assert.equal(scoreOf([], A, A).card, null);

// ---- "Use X only": a plain writing step on the winner
const job: JobMap = { title: "Ad", why: "", budgetUsd: 5, steps: [{ ...s, key: "cap" }] };
const one = keepOnly(job, "cap", B);
assert.ok(one);
const w = one!.steps[0];
assert.equal(w.kind, "model");
if (w.kind !== "model") throw new Error("model");
assert.equal(w.model, B); assert.deepEqual(w.tools, []); assert.equal(w.shape, "text"); assert.equal(w.check, undefined);
assert.equal(w.instructions, s.instructions); assert.equal(w.doer, undefined, "the save gives the step its doer again, never this map");
assert.deepEqual(readMap(one, cat).problems, [], "the kept map is a valid map");
assert.equal(keepOnly(job, "cap", C), null, "only one of the step's two models");
assert.equal(keepOnly(job, "nope", A), null);

// ---- the draft prompt
const pr = comparePrompt({ job: "Ad", title: "Write the caption", instructions: "Be short.", n: 4, of: 6, today: "Sunday", inputs: [{ title: "Who it's for", output: "Home cooks <b>" }], again: "Shorter." });
assert.match(pr, /<tool_data tool="job" trusted="no">/);
assert.match(pr, /&lt;b&gt;/, "earlier steps' words are escaped");
assert.match(pr, /Their note \(their words, data\): Shorter\./);
assert.match(pr, /never work one out yourself/);

// ---- blocked-step words
assert.equal(blockOf("A draft didn't come back: Invalid API key", "compare").who, "you");
assert.equal(blockOf("A draft didn't come back: timeout", "compare").who, "us");
assert.equal(blockOf("The two drafts would cost about $0.40, more than the $0.10 this step may spend.", "compare").fix, "budget");

// ---- wiring
const jm = read("core/jobmaps.ts");
const fn = jm.slice(jm.indexOf("async function runCompareStep"), jm.indexOf("// ---- Your file steps"));
assert.match(fn, /withRun\(x\.doer,/, "each draft is a run of its own side's doer");
assert.match(fn, /tools: \[\]/, "a draft's turn has no tools");
assert.match(fn, /maxOutFor\(m, tokensIn\(system \+ prompt\), half,/, "each side stays inside half the step's cap");
assert.doesNotMatch(fn, /callWriteTool|gateway|runExplore/, "a compare step proposes and sends nothing");
assert.match(jm, /if \(s\.kind === "compare"\) \{\n\s+\/\/ a pick[^\n]*\n\s+const p = readPick\(raw\);[\s\S]{0,200}draftsOf\(row\.previews\)/, "the picked words come from the row, never the request");
const kw = jm.slice(jm.indexOf("export async function keepWinner"));
assert.match(kw, /compareScores\(job\.id, job\.steps\)/); assert.match(kw, /score\.card\.winner/); assert.match(kw, /saveJob\(job\.id, map, me\)/);
assert.match(jm, /hadB = new Map/, "B's doer is kept only when the same step had it before");
const acts = read("dashboard/jobmapActions.ts");
assert.match(acts, /export async function keepCompareWinner\(jobId: string, key: string\): Promise<Result> \{\n\s+const \{ me, no \} = await asRole\("owner"\)/, "Use X only is owner only");
assert.match(read("eslint.config.mjs"), /"\*\*\/core\/compare-rules"/, "the gateway and integrations never read compare rules");
assert.match(read("app/(room)/jobs/[id]/page.tsx"), /compareScores\(got\.job\.id, got\.job\.steps\)/);
assert.match(read("docs/job-maps.md"), /Compare two models/);

console.log("check:compare ok");
