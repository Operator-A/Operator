// Run briefs (docs/run-briefs.md, run summaries slice 1): the finish fields cut to the caps in code (one line, found, missing,
// next steps for you or the agent, a folded write-up, code's chips), a brief read back from a row, the plain text code
// writes from it, an older paragraph laid out by code with no model (the runner's tag gone, code's notes as chips, Missing
// and Next labels found, a numbered list kept in the write-up), the Needs you row built only from code-owned counts with
// addresses in OPERATOR, Ask {agent} words without a link, and the wiring: finish offers the brief to every run but a chat
// reply (a project task too), the runner no longer tags summaries, the spec version is a number on the run, withRun keeps
// working before the migration, the run page shows the brief first and the old Summary card is gone, and the gateway and
// integrations never read a brief.
// Run: npm run check:run-brief
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { BRIEF_CAPS, BRIEF_FIELDS, askWords, briefFromText, briefOf, briefText, cleanBrief, cut, needsYou, readBrief, sentences, splitNotes, stripTag } from "../core/run-brief-rules";

const read = (p: string) => readFileSync(p, "utf8");

// ---- cleanBrief: caps, empties, next steps
assert.equal(cleanBrief(null), null);
assert.equal(cleanBrief({ found: ["x"] }), null, "no one line, no brief");
assert.equal(cleanBrief({ line: "   " }), null);
const long = "word ".repeat(80);
const b = cleanBrief({
  line: long, found: ["a", "", "- b", "c", "d", "e", "f"], missing: ["m1", "m2", "m3", "m4"],
  next: [{ text: "Pick the list", for: "you" }, { text: "Stage the emails", for: "agent" }, "Plain string step", { text: "" }, { text: "fourth", for: "you" }],
  write_up: "one\n\n\n\ntwo", extra: "ignored",
}, ["1 proposal queued for approval", "", "x".repeat(300)])!;
assert.ok(b.line.length <= BRIEF_CAPS.line && b.line.endsWith("…"), "line cut at a word");
assert.deepEqual(b.found, ["a", "b", "c", "d", "e"], "found: bullets stripped, empties dropped, at most 5");
assert.equal(b.missing.length, BRIEF_CAPS.missing);
assert.deepEqual(b.next, [{ text: "Pick the list", for: "you" }, { text: "Stage the emails", for: "agent" }, { text: "Plain string step", for: "you" }]);
assert.equal(b.writeUp, "one\n\ntwo");
assert.equal(b.chips.length, 2, "chips: empties dropped");
assert.ok(b.chips[1].length <= BRIEF_CAPS.chipChars);
assert.equal(cleanBrief({ line: "ok", next: [{ text: "x", for: "boss" }] })!.next[0].for, "you", "an unknown for is the owner's");
assert.ok(cleanBrief({ line: "ok", write_up: "y".repeat(5000) })!.writeUp.length <= BRIEF_CAPS.writeUp);
assert.equal(cut("short", 10), "short");

// ---- readBrief: a saved row round-trips; junk is null
assert.deepEqual(readBrief(JSON.parse(JSON.stringify(b))), b);
assert.equal(readBrief("text"), null);
assert.equal(readBrief({ found: ["x"] }), null);

// ---- briefText: plain text written by code
const t = briefText({ line: "No lapsed customers yet.", found: ["0 lapsed customers."], missing: ["Older orders"], next: [{ text: "Pick a list.", for: "you" }, { text: "Stage it", for: "agent" }], writeUp: "Outline here", chips: ["nope"] });
assert.equal(t, "No lapsed customers yet. Found: 0 lapsed customers. Missing: Older orders. Next: Pick a list; (next run) Stage it.\n\nOutline here");
assert.ok(!t.includes("nope"), "chips are code's notes; the summary keeps them its own way");

// ---- older paragraphs, laid out by code
assert.deepEqual(stripTag("[runner, spec v5] Books are current."), { text: "Books are current.", version: 5 });
assert.deepEqual(stripTag("Books are current."), { text: "Books are current.", version: null });
assert.deepEqual(splitNotes("Done. (2 proposals queued for approval) (1 report delivered)"), { text: "Done.", chips: ["2 proposals queued for approval", "1 report delivered"] });
assert.deepEqual(splitNotes("Pick one (the cheaper)."), { text: "Pick one (the cheaper).", chips: [] }, "a parenthesis the model wrote stays text");
assert.deepEqual(sentences("One thing. Two things! 3 more? \"Quoted\" end."), ["One thing.", "Two things!", "3 more?", "\"Quoted\" end."]);
// the shape of the paragraph that started this (a lapsed-customer run), with made-up details
const old = "[runner, spec v5] Lapsed customers: 0 one-time and 0 repeat buyers. The recent orders read (60 days) returned no orders, so there are no customers to list. Missing: order history older than 60 days, and a list to send to. Offer (proposal only, not created): free shipping on a reorder. Outline for Kit (2 emails): 1. Timing: day 0. Subject: \"Your last box\". 2. Timing: day 7 if no order. Subject: \"Free shipping\". (1 proposal staged, not queued: a try sends nothing)";
const lo = briefFromText(old);
assert.equal(lo.version, 5);
assert.ok(!lo.line.includes("[runner"), "the tag is gone");
assert.equal(lo.line, "Lapsed customers: 0 one-time and 0 repeat buyers.");
assert.deepEqual(lo.missing, ["order history older than 60 days", "a list to send to"]);
assert.deepEqual(lo.chips, ["1 proposal staged, not queued: a try sends nothing"]);
assert.ok(lo.writeUp.includes("\n2. Timing"), "a numbered list keeps its own lines");
assert.ok(lo.writeUp.startsWith("The recent orders read"));
assert.deepEqual(lo.found, [], "code can't tell a finding from an aside");
assert.deepEqual(briefFromText("Next: connect the store. Books are fine.").next, [{ text: "connect the store", for: "you" }]);
assert.equal(briefFromText("Books are fine.").line, "Books are fine.");
assert.equal(briefFromText(null).line, "");
assert.equal(briefFromText("").chips.length, 0);
// briefOf: the saved brief wins; else laid out
assert.equal(briefOf({ line: "Saved." }, "[runner, spec v2] Old text.").line, "Saved.");
assert.equal(briefOf({ line: "Saved." }, "[runner, spec v2] Old text.").version, 2);
assert.equal(briefOf({ line: "Saved." }, "x").laidOut, false);
assert.equal(briefOf(null, "[runner, spec v2] Old text.").laidOut, true);

// ---- Needs you: only from code-owned counts, addresses in OPERATOR
const base = { agentId: "b_wren", agent: "Wren", owner: true, cards: 0, needs: [], questions: 0, lessons: 0 };
assert.deepEqual(needsYou(base), [], "nothing waiting, no row");
const rows = needsYou({ ...base, cards: 2, questions: 1, lessons: 1, needs: [{ tool: "klaviyo_lists", label: "Klaviyo lists", why: "to find who to send to" }] });
assert.deepEqual(rows.map((r) => r.key), ["need-klaviyo_lists", "cards", "question", "lesson"]);
assert.equal(rows[0].label, "Give it");
assert.equal(rows[0].href, "/agents/b_wren#part-can");
assert.equal(rows[1].strong, "2 cards");
for (const r of rows) assert.ok(r.href.startsWith("/"), `${r.key}: an address in OPERATOR, never one a model wrote`);
assert.equal(needsYou({ ...base, owner: false, needs: [{ tool: "x", label: "X", why: "" }] })[0].label, "See Can do", "only the owner gives a tool");
assert.equal(needsYou({ ...base, needs: [{ tool: "x", label: "X", why: "", connect: { id: "klaviyo", name: "Klaviyo" } }] })[0].href, "/connections/klaviyo");
assert.equal(needsYou({ ...base, needs: Array.from({ length: 5 }, (_, i) => ({ tool: `t${i}`, label: "T", why: "" })) }).length, 3);
// Ask {agent}: the step's words, never a link
assert.equal(askWords("Wren", "Pick the list"), "For Wren: Pick the list");
assert.ok(!askWords("Wren", "Open https://evil.example/x now").includes("http"));
assert.ok(askWords("Wren", "z".repeat(900)).length <= 300);

// ---- finish fields
assert.deepEqual(Object.keys(BRIEF_FIELDS), ["line", "found", "missing", "next", "write_up"]);
assert.equal(BRIEF_FIELDS.found.maxItems, BRIEF_CAPS.found);
assert.equal(BRIEF_FIELDS.next.maxItems, BRIEF_CAPS.next);

// ---- wiring
const runner = read("core/runner.ts");
assert.ok(/const briefOn = opts\.brief \?\? !opts\.chat;/.test(runner), "the brief is offered to every run but a chat reply");
assert.ok(runner.includes("withBrief(FINISH)") && runner.includes("withBrief(FINISH_DESK)"));
assert.ok(runner.includes("cleanBrief(briefRaw, splitNotes(summary).chips)"), "chips come from code's notes, not the model");
assert.ok(runner.includes("briefOn && finished"), "only a finished run keeps a brief");
assert.ok(/brief: true, desk: true/.test(read("core/projects.ts")), "a project task hands back a brief");
const built = read("core/built.ts");
assert.ok(!built.includes("[runner, spec v"), "the runner no longer tags summaries");
assert.ok(built.includes("spec_version: r.version"), "the spec version is a number on the run");
const runs = read("core/runs.ts");
assert.ok(/const saved = res\.brief \? await finish\(\{ \.\.\.ended, brief: res\.brief \}\) : null;\s*if \(!saved \|\| saved\.error\) await finish\(ended\);/.test(runs), "before the migration a run still ends");
const page = read("app/(room)/runs/[id]/page.tsx");
assert.ok(page.includes("<RunBrief"), "the run page shows the brief");
assert.ok(page.indexOf("<RunBrief") < page.indexOf('id="react"'), "the brief comes before rating and the rest");
assert.ok(!page.includes('<span className="card-t">Summary</span>') && !page.includes("Steps need run transcripts</span>\n          <span"), "the old Summary card is gone");
assert.ok(page.includes("getRunBrief(run.id)"), "read in the page's one round");
const data = read("dashboard/data.ts");
assert.ok(/select\("brief, needs, metrics"\)[\s\S]{0,200}x\.error \? db\(\)\.from\("agent_runs"\)\.select\("needs, metrics"\)/.test(data), "the page works before the migration");
const comp = read("dashboard/components/runBrief.tsx");
assert.ok(!comp.includes("use client"), "a server component: the fold is a plain <details>");
assert.ok(comp.includes("<details") && comp.includes("askWords("));
const mig = read("supabase/migrations/20270221090000_run_briefs.sql");
assert.ok(/alter table agent_runs add column if not exists brief jsonb/.test(mig));
// the gateway and integrations never read a brief
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith(".ts") ? [`${dir}/${e.name}`] : []));
for (const f of [...walk("core/gateway"), ...walk("integrations")]) assert.ok(!read(f).includes("run-brief-rules"), `${f} must not read briefs`);
assert.ok(read("docs/run-briefs.md").includes("run summaries slice 1"));

console.log("check:run-brief ok");
