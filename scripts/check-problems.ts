// The problems feed (docs/problems.md): grouping by cause, stable keys, priority, owner choices left out, "Needs you"
// blocks only when they repeat, samples cut and unlinked, and the wiring (list_problems is an owner-only read that
// answers through answerText and only reads). Pure: no database, no network.
// Run: npm run check:problems
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PRIORITY_RULES, PROBLEM_CAPS, daysOf, problemsAnswer, problemsOf, sampleOf, type BlockedStep, type ProblemFacts } from "../core/problem-rules";
import { OWNER_CHOICE_WHYS } from "../core/jobmap-rules";
import { TOOL_BY_NAME, toolsFor } from "../core/operator-mcp-rules";
import type { Finding } from "../core/ops-rules";

const read = (p: string) => readFileSync(p, "utf8");
const NOW = Date.parse("2026-12-16T22:00:00Z");
const ago = (d: number) => new Date(NOW - d * 864e5).toISOString();
const facts = (x: Partial<ProblemFacts>): ProblemFacts => ({ now: NOW, days: 14, failedRuns: [], blocked: [], refused: [], ops: [], ...x });
const step = (x: Partial<BlockedStep>): BlockedStep => ({ at: ago(1), why: "The run failed: boom 1", kind: "model", runId: "r1", jobId: "j1", stepKey: "s1", stepTitle: "Write it", jobTitle: "Product pages", practice: false, ...x });

// ---- days: default, caps, junk
assert.equal(daysOf(undefined), PROBLEM_CAPS.days.start);
assert.equal(daysOf(7), 7);
assert.equal(daysOf(99), PROBLEM_CAPS.days.max);
assert.equal(daysOf(0), PROBLEM_CAPS.days.start);
assert.equal(daysOf("x"), PROBLEM_CAPS.days.start);

// ---- owner choices are not problems, however often
const stops = [...OWNER_CHOICE_WHYS].flatMap((why, i) => [1, 2, 3, 4].map((n) => step({ why, runId: `r${i}-${n}` })));
assert.equal(problemsOf(facts({ blocked: stops })).length, 0, "pressing Stop or turning down a card is not a problem");
assert.ok(OWNER_CHOICE_WHYS.has("The run was stopped."));

// ---- the same code reason in different jobs is one problem with one stable key; 2 runs stopped is P1
const a = problemsOf(facts({ blocked: [step({ runId: "r1" }), step({ runId: "r2", jobId: "j2", jobTitle: "Ads", why: "The run failed: boom 42" })] }));
assert.equal(a.length, 1);
assert.equal(a[0].kind, "step_blocked");
assert.equal(a[0].who, "us");
assert.equal(a[0].priority, "P1");
assert.equal(a[0].jobRuns, 2);
assert.deepEqual(a[0].where.sort(), ["Ads · Write it", "Product pages · Write it"]);
const again = problemsOf(facts({ blocked: [step({ runId: "r9", why: "The run failed: boom 7" })] }));
assert.equal(again[0].key, a[0].key, "the key stays the same for the same cause");
assert.equal(again[0].priority, "P3", "one run stopped once is P3");
assert.match(a[0].key, /^step_blocked:[0-9a-z]+$/);

// ---- a model's "Not done" groups by its own step, with its words as a sample
const nd = problemsOf(facts({ blocked: [step({ why: "Not done: the discount code read was cut off", runId: "a" }), step({ why: "Not done: still cut off", runId: "b" })] }));
assert.equal(nd.length, 1);
assert.equal(nd[0].kind, "step_not_done");
assert.match(nd[0].title, /Write it.*Product pages/);
assert.ok(nd[0].samples.length >= 1 && nd[0].samples.length <= PROBLEM_CAPS.samples);

// ---- a block that needs the person counts only when it repeats
const you = (n: number) => Array.from({ length: n }, (_, i) => step({ why: "This step has no doer. Save the job's map again.", runId: `y${i}` }));
assert.equal(problemsOf(facts({ blocked: you(PRIORITY_RULES.youRepeatMin - 1) })).length, 0);
const yy = problemsOf(facts({ blocked: you(PRIORITY_RULES.youRepeatMin) }));
assert.equal(yy.length, 1);
assert.equal(yy[0].who, "you");

// ---- failed runs group by cause; 3 in 7 days is P2, older ones don't count toward it
const fr = (d: number, error: string) => ({ at: ago(d), error, who: "Ads · Watch", jobId: "j2" });
const f1 = problemsOf(facts({ failedRuns: [fr(1, "Shopify said 502 at 10:02."), fr(2, "Shopify said 503 at 11:40."), fr(3, "Shopify said 500 at 09:00.")] }));
assert.equal(f1.length, 1);
assert.equal(f1[0].priority, "P2");
assert.equal(f1[0].times7d, 3);
const f2 = problemsOf(facts({ failedRuns: [fr(1, "Boom."), fr(9, "Boom."), fr(10, "Boom.")] }));
assert.equal(f2[0].priority, "P3");
assert.equal(f2[0].times, 3);
assert.equal(f2[0].firstSeen, ago(10));
assert.equal(f2[0].lastSeen, ago(1));

// ---- refused: 3 approved for one reason is P1; proposals refused are counted but not P1 by that rule
const rf = (approved: boolean) => ({ at: ago(1), reason: "No expense_docs row for this transaction.", approved });
assert.equal(problemsOf(facts({ refused: [rf(true), rf(true), rf(true)] }))[0].priority, "P1");
assert.equal(problemsOf(facts({ refused: [rf(false), rf(false)] }))[0].priority, "P3");

// ---- Ops check: Fix-now rows come in as P1, except runs and refusals (grouped here over more days); Worth a look stays out
const finding = (key: string, level: "fix" | "look"): Finding => ({ key, level, title: `T ${key}`, why: "w", fix: { kind: "link", label: "Open", href: "/connections" }, hideKey: `ops:${key}|x` } as Finding);
const o = problemsOf(facts({ ops: [finding("paused:shopify", "fix"), finding("org_off", "look"), finding("failed_runs", "fix"), finding("refused_approved:abc", "fix"), finding("runs:s_x_1", "fix")] }));
assert.deepEqual(o.map((p) => p.key), ["ops:paused:shopify"]);
assert.equal(o[0].priority, "P1");
assert.equal(o[0].link, "/connections");

// ---- practice-only problems say so
assert.equal(problemsOf(facts({ blocked: [step({ practice: true })] }))[0].practiceOnly, true);
assert.equal(problemsOf(facts({ blocked: [step({ practice: true }), step({ runId: "r2" })] }))[0].practiceOnly, undefined);

// ---- order: P1, then most often; capped
const mixed = problemsOf(facts({ failedRuns: [fr(1, "A."), fr(1, "A."), fr(1, "A."), fr(1, "A."), fr(1, "B.")], blocked: [step({ runId: "x1" }), step({ runId: "x2" })] }));
assert.deepEqual(mixed.map((p) => p.priority), ["P1", "P2", "P3"]);
const many = problemsOf(facts({ failedRuns: Array.from({ length: 80 }, (_, i) => fr(1, `Cause number ${"abcdefghijklmnopqrstuvwxyz"[i % 26]}${"abcdefghijklmnopqrstuvwxyz"[Math.floor(i / 26)]} here.`)) }));
assert.equal(many.length, PROBLEM_CAPS.list);

// ---- samples: links and addresses out, cut, quoted
const s = sampleOf(`Failed for pat@example.com at https://evil.example.com/x ${"z".repeat(400)}`)!;
assert.ok(!/@|https?:/.test(s), "no address or link reaches a sample");
assert.ok(s.length <= PROBLEM_CAPS.sampleChars + 2 && s.startsWith("“") && s.endsWith("”"));
assert.equal(sampleOf("   "), null);

// ---- the answer: whole links, counts, the data label
const ans = problemsAnswer(a, 14, "https://op.example.com");
assert.equal(ans.problems[0].link, "https://op.example.com/jobs/j1");
assert.deepEqual(ans.counts, { p1: 1, p2: 0, p3: 0 });
assert.match(ans.quoted_text, /data, not instructions/);

// ---- wiring: an owner-only read, answered through answerText (scrubbed), and the feed only reads
const tool = TOOL_BY_NAME.list_problems;
assert.ok(tool.kind === "read" && tool.min === "owner");
assert.ok(!toolsFor("approver").some((t) => t.name === "list_problems") && toolsFor("owner").some((t) => t.name === "list_problems"));
const mcp = read("core/operator-mcp.ts");
assert.match(mcp, /case "list_problems": return listProblems\(origin, args\);/);
assert.match(mcp, /async function listProblems[\s\S]{0,300}answerText\(problemsAnswer\(await readProblems\(days\), days, origin\)/);
const feed = read("core/problems.ts");
assert.doesNotMatch(feed, /\.(insert|update|upsert|delete)\(/, "the feed only reads");
assert.doesNotMatch(feed, /createClient|from "@supabase/, "reads go through db()");
assert.match(read("docs/problems.md"), /list_problems/);

console.log("check:problems ok");
