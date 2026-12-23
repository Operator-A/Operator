// The problems feed (docs/problems.md): grouping by cause, stable keys, priority, owner choices left out, "Needs you"
// blocks only when they repeat, samples cut and unlinked, and the wiring (list_problems is an owner-only read that
// answers through answerText and only reads). Pure: no database, no network.
// Run: npm run check:problems
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NO_TOOL, PRIORITY_RULES, PROBLEM_CAPS, daysOf, problemsAnswer, problemsOf, sampleOf, toolKey, type BlockedStep, type ProblemFacts, type WantedAsk } from "../core/problem-rules";
import { WANTED_CAPS, cleanDraft, mergeWanted, wantedAfter, wantedName } from "../core/job-draft-rules";
import type { Catalog } from "../core/jobmap-rules";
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

// ---- slice 2: what a draft wanted that OPERATOR has no tool for
assert.equal(wantedName("post_to_Instagram"), "post to instagram");
assert.equal(wantedName("ab"), null);
assert.equal(wantedName(42), null);
assert.ok(!/@|http|555/.test(wantedName("text https://x.example.com/a pat@example.com +1 555 123 4567 me") ?? ""), "no link, address or phone in a wanted name");
assert.ok((wantedName("x".repeat(200)) ?? "").length <= WANTED_CAPS.chars);
const merged = mergeWanted([{ name: "Post to Instagram", step: "Post" }], [{ name: "post_to_instagram", step: "Again" }, ...Array.from({ length: 20 }, (_, i) => ({ name: `tool number ${String.fromCharCode(97 + i)}`, step: "s" }))]);
assert.equal(merged[0].step, "Post", "each name once, the earlier kept");
assert.equal(merged.length, WANTED_CAPS.perDraft);
assert.deepEqual(mergeWanted("junk", []), []);
// a talk's replies each write the whole map again: one need worded three ways is one ask, not three
const talk = (steps: { key: string; title: string; needs?: string }[], had: unknown) => {
  const c = cleanDraft({ title: "Bills", steps: steps.map((x) => ({ ...x, kind: "you", ask: "done", waitsOn: [] })) }, { tools: {}, models: new Set(["m1"]) } as unknown as Catalog, null, "m1");
  return wantedAfter(had, c.wanted, c.map.steps);
};
const t1 = talk([{ key: "gather", title: "Upload the bills", needs: "read your email inbox" }, { key: "pay", title: "Pay bills and update the sheet", needs: "pay bills" }, { key: "sheet", title: "Put bills in one sheet", needs: "read paper bills" }], []);
assert.equal(t1.length, 3);
const t2 = talk([{ key: "gather", title: "Check email and paper", needs: "read email inbox" }, { key: "pay", title: "Pay bills", needs: "make payments" }], t1);
assert.deepEqual(t2.map((w) => [w.name, w.step]), [["read email inbox", "Check email and paper"], ["make payments", "Pay bills"]], "a step's new words replace its old ones, and a need goes with its step");
assert.deepEqual(talk([{ key: "gather", title: "Check email", }, { key: "pay", title: "Pay bills" }], t2).map((w) => w.name), ["read email inbox", "make payments"], "a step the reply said nothing new about keeps its need");
assert.deepEqual(wantedAfter([{ name: "print labels", step: "Print" }], [], [{ key: "p", title: "Print" }]).map((w) => w.name), ["print labels"], "a need kept before steps had keys matches by title");

// cleanDraft keeps the name of a tool, action or kind OPERATOR doesn't have, and a "you" step's needs; a known tool that's only not connected isn't one
const cat = { tools: { shopify_orders: { kind: "read", label: "Shopify orders" }, klaviyo_campaign_draft: { kind: "action", label: "Klaviyo draft" } }, models: new Set(["m1"]) } as unknown as Catalog;
const draft = cleanDraft({ title: "Launch", steps: [
  { key: "a", title: "Read", kind: "model", model: "m1", tools: ["shopify_orders", "tiktok_views"], instructions: "x" },
  { key: "b", title: "Post", kind: "action", model: "m1", tools: [], action: "instagram_post", instructions: "x", waitsOn: ["a"] },
  { key: "c", title: "Email", kind: "action", model: "m1", tools: [], action: "klaviyo_campaign_draft", instructions: "x", waitsOn: ["a"] },
  { key: "d", title: "Print labels", kind: "you", ask: "done", needs: "print shipping labels", waitsOn: [] },
  { key: "e", title: "Call", kind: "phone_call", waitsOn: [] },
] }, cat, new Set(["shopify_orders"]), "m1");
assert.deepEqual(draft.wanted.map((w) => w.name).sort(), ["instagram post", "phone call", "print shipping labels", "tiktok views"]);
assert.ok(!draft.wanted.some((w) => /klaviyo/.test(w.name)), "a tool OPERATOR has but isn't connected is not a tool it lacks");
assert.ok(!draft.map.steps.some((st) => "needs" in st), "needs never reaches the map");
assert.match(read("core/job-chat-rules.ts"), /naming the tool or service it would take/, "the chat asks a reply to name what an owner's step would need");
assert.match(read("core/job-chat.ts"), /if \(reply\.map\) await keepWanted\(id, cleaned\.wanted, map\.steps\)\.catch\(/, "a reply's wanted tools are kept on its draft, never stopping the reply");
assert.match(read("core/job-drafts.ts"), /keep\("claude", "", map, left, by, wanted\)/, "draft_job keeps them too");
assert.match(read("core/job-drafts.ts"), /\/wanted\/\.test\(error\.message\)/, "before the migration a draft is kept without them");
const mig = read("supabase/migrations/20270315090000_job_draft_wanted.sql");
assert.match(mig, /add column if not exists wanted jsonb not null default '\[\]'/);
assert.match(mig, /jsonb_array_length\(wanted\) <= 12/);

// one problem per tool however it was asked; P2 at 3 asks, never P1
assert.equal(toolKey("Post to the Instagram!"), toolKey("post instagram"));
const ask = (name: string, from: WantedAsk["from"], d = 1): WantedAsk => ({ at: ago(d), name, from, where: from === "Find a tool" ? null : "Launch · Post" });
const tw = problemsOf(facts({ wanted: [ask("post to instagram", "job chat"), ask("Post to Instagram", "Find a tool"), ask("post instagram", "your Claude", 12)] }));
assert.equal(tw.length, 1);
assert.equal(tw[0].kind, "tool_wanted");
assert.equal(tw[0].priority, "P2");
assert.deepEqual(tw[0].from?.sort(), ["Find a tool", "job chat", "your Claude"]);
assert.equal(problemsOf(facts({ wanted: [ask("print labels", "job chat")] }))[0].priority, "P3");
const tenAsks = problemsOf(facts({ wanted: Array.from({ length: 10 }, () => ask("print labels", "job chat")) }));
assert.equal(tenAsks[0].priority, "P2", "a tool asked for is new work: never P1");
assert.equal(problemsAnswer(tw, 14, "https://op.example.com").problems[0].asked_from?.length, 3);

// a step saying it had no tool, in fixed words checked in code
for (const t of ["Not done: I don't have a tool for Instagram", "Not done: there is no tool to post", "Not done: TikTok isn’t connected", "Not done: I can't access the shipping site"]) assert.ok(NO_TOOL.test(t), t);
for (const t of ["Not done: the list was empty", "Not done: it needs your pick first"]) assert.ok(!NO_TOOL.test(t), t);
const lt = problemsOf(facts({ blocked: [step({ why: "Not done: I don't have a tool for Instagram", runId: "a" })] }));
assert.equal(lt[0].lacksTool, true);
assert.match(lt[0].title, /had no tool for it$/);
assert.equal(problemsAnswer(lt, 14, "x").problems[0].lacks_a_tool, true);

// the feed reads drafts' wanted and open Find a tool asks, only reading
assert.match(feed, /from\("job_drafts"\)\.select\("source, wanted, created_at, updated_at"\)/);
assert.match(feed, /from\("connector_requests"\)\.select\("name, notes, asks, last_asked_at"\)\.eq\("state", "open"\)/);

console.log("check:problems ok");
