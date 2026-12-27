// The run feed (run feed slice 1, decided 2026-12-18): a run told as a conversation, made in code on read. Checks the order
// (start, steps by when they started, the coordinator's looks and your answers after their step, the end last), what each
// line says (who, how long, cost, tries, files), tool calls as lines (same tool twice is one line, capped, never inputs),
// the model's and coordinator's words labelled and clipped, your answers as "You" lines, the checklist and Needs you words,
// the live line, which tab opens first, and the wiring (no migration, no model, the Inbox deep link, the feed's cards use
// the Inbox's own approve and reject, the Blocked banner gone, reduced motion). No database, no network.
// Run: npm run check:run-feed
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { FEED_CAPS, NOTE_CAPS, cleanNote, noteFence, noteTargets, pausedWords, readNote, actLines, checklistOf, endWords, feedAnchor, feedOf, firstTab, liveLine, lookOf, needsLine, tookWords, type FeedIn, type FeedRow } from "../core/run-feed-rules";
import { stepPrompt, type JobStep } from "../core/jobmap-rules";

const read = (p: string) => readFileSync(p, "utf8");
const T = (m: number, s = 0) => new Date(Date.UTC(2026, 11, 18, 20, m, s)).toISOString();
const steps = [
  { key: "a", kind: "model", title: "Read the new product", model: "claude-haiku", tools: ["shopify_products"], waitsOn: [] },
  { key: "b", kind: "compare", title: "Write the email two ways", model: "claude-sonnet", modelB: "gpt-5", waitsOn: ["a"] },
  { key: "c", kind: "picture", title: "Make a header picture", model: "gpt-image", waitsOn: ["b"] },
  { key: "d", kind: "you", title: "Pick the picture", ask: "choose", options: [], unit: "", from: "c", waitsOn: ["c"] },
  { key: "e", kind: "model", title: "Check the facts", model: "claude-haiku", tools: [], waitsOn: ["b"] },
  { key: "f", kind: "action", title: "Draft the campaign", model: "claude-haiku", tools: ["klaviyo_lists"], action: "klaviyo_campaign_draft", waitsOn: ["d", "e"] },
  { key: "g", kind: "code", title: "Count it", waitsOn: ["f"] },
] as unknown as JobStep[];
const row = (key: string, idx: number, x: Partial<FeedRow>): FeedRow => ({ id: `id-${key}`, key, idx, state: "waiting", output: null, value: null, why: null, cost_usd: 0, attempts: 0, answered_by: null, started_at: null, ended_at: null, agent_run_id: null, action_ids: [], ...x });
const rows: FeedRow[] = [
  row("a", 0, { state: "done", started_at: T(6), ended_at: T(6, 18), cost_usd: 0.012, output: "Notes: peach, jasmine.", agent_run_id: "ra", attempts: 1 }),
  row("b", 1, { state: "done", started_at: T(7), ended_at: T(9), value: 2, answered_by: "owner@example.com", output: "New in: a washed coffee" }),
  row("c", 2, { state: "done", started_at: T(10), ended_at: T(11), cost_usd: 0.19, attempts: 2 }),
  row("d", 3, { state: "yours", started_at: T(12) }),
  row("e", 4, { state: "yours", started_at: T(13), ask: { question: "Say free shipping?", options: ["Yes", "No"], why: null, at: T(13), n: 1, from: "step" } }),
  row("f", 5, { state: "waiting" }),
  row("g", 6, { state: "waiting" }),
];
const run: FeedIn["run"] = { practice: false, state: "running", started_by: "owner@example.com", started_at: T(6), ended_at: null, budget_usd: 5, spent_usd: 0.41, steps };
const base: FeedIn = {
  run, rows, tz: "America/Chicago",
  calls: { ra: [{ kind: "tool", tool: "shopify_products" }, { kind: "tool", tool: "shopify_products" }, { kind: "model", tool: null }, { kind: "tool", tool: "finish" }] },
  coords: { c: { looks: [{ at: T(10, 30), case: "stuck", move: "again", words: "Asked for a size the model doesn’t make. Try 1536 × 1024.", model: "claude-haiku", usd: 0.004 }] } },
  labels: { shopify_products: "Shopify products", klaviyo_campaign_draft: "Klaviyo campaign draft" },
  models: { "claude-haiku": "Claude Haiku", "claude-sonnet": "Claude Sonnet", "gpt-5": "GPT-5", "gpt-image": "GPT Image" },
  files: { c: 3 },
};

// ---- order: start, steps by start time, a look and your answer after their step, waiting steps left out
const items = feedOf(base);
assert.deepEqual(items.map((x) => x.id), ["start", "s1", "s2", "y2", "s3", "c3-0", "s4", "s5"], "oldest first; waiting steps aren't in the feed");
assert.equal(items[0].kind === "start" && items[0].text.startsWith("Started a run by hand. 7 steps, budget $5.00."), true, "OPERATOR's start line is code's template");
assert.match(feedOf({ ...base, run: { ...run, started_by: "schedule", practice: true } })[0].kind === "start" ? (feedOf({ ...base, run: { ...run, started_by: "schedule", practice: true } })[0] as { text: string }).text : "", /practice run on its schedule.*Nothing is sent/);
assert.equal(items[0].kind === "start" && items[0].time, "2:06 PM", "times in the business's zone");

// ---- what a step line says
const s1 = items.find((x) => x.id === "s1")!;
assert.ok(s1.kind === "step");
if (s1.kind === "step") {
  assert.deepEqual(s1.meta, ["Claude Haiku", "done in 18 s", "$0.01"], "who, how long, cost (worked out in code)");
  assert.deepEqual(s1.acts, ["Read Shopify products ×2"], "the same tool twice is one line; finish and model turns aren't lines");
  assert.equal(s1.out?.label, "What it handed on (the model’s words)", "a model's words are labelled");
  assert.equal(s1.look, "done");
}
const s3 = items.find((x) => x.id === "s3")!;
assert.ok(s3.kind === "step" && s3.meta.join(" · ") === "GPT Image · done in 1 min · 3 pictures · $0.19 · try 2", "files and tries counted");
const s2 = items.find((x) => x.id === "s2")!;
assert.ok(s2.kind === "step" && s2.out === null && s2.meta[0] === "Claude Sonnet vs GPT-5", "a compare step's pick is your line, not its output");
const y2 = items.find((x) => x.id === "y2")!;
assert.ok(y2.kind === "you" && y2.words === "Picked B", "your pick as a You line");
const c3 = items.find((x) => x.id === "c3-0")!;
assert.ok(c3.kind === "coord" && c3.head === "Step 3: tried again with a note" && c3.words.includes("1536"), "the coordinator's look, its words");
const s4 = items.find((x) => x.id === "s4")!, s5 = items.find((x) => x.id === "s5")!;
assert.ok(s4.kind === "step" && s4.look === "you" && s5.kind === "step" && s5.look === "you", "steps waiting on you are marked");
assert.equal(feedAnchor(4), "rf-s4");

// ---- clipping and your answers
const long = feedOf({ ...base, rows: rows.map((r) => (r.key === "a" ? { ...r, output: "x ".repeat(2000) } : r)) }).find((x) => x.id === "s1");
assert.ok(long?.kind === "step" && long.out!.text.length <= FEED_CAPS.outChars && long.out!.text.endsWith("…"), "a model's words are clipped");
const answered = feedOf({ ...base, rows: rows.map((r) => (r.key === "e" ? { ...r, state: "queued", ask: { ...r.ask!, answer: "No, leave it out", by: "o", answeredAt: T(14) } } : r)) });
const ye = answered.find((x) => x.id === "y5");
assert.ok(ye?.kind === "you" && ye.words === "No, leave it out", "a step's question answered is a You line at the time you answered");
const checked = feedOf({ ...base, rows: rows.map((r) => (r.key === "e" ? { ...r, ask: null, state: "done", ended_at: T(14), answered_by: "o" } : r)) }).find((x) => x.id === "y5");
assert.ok(checked?.kind === "you" && checked.words === "Looks good");
const mine = feedOf({ ...base, rows: rows.map((r) => (r.key === "d" ? { ...r, state: "done", ended_at: T(14), answered_by: "o", output: "You picked “Peach.png”." } : r)) }).find((x) => x.id === "y4");
assert.ok(mine?.kind === "you" && mine.words === "You picked “Peach.png”.");

// ---- tool calls as lines
const labels = { r: "Shopify orders", s: "Klaviyo draft" };
assert.deepEqual(actLines([{ kind: "tool", tool: "r" }, { kind: "tool", tool: "s" }, { kind: "tool", tool: "r" }], labels, new Set(["s"])), ["Read Shopify orders", "Staged a card: Klaviyo draft", "Read Shopify orders"]);
const many = actLines(Array.from({ length: 12 }, (_, i) => ({ kind: "tool", tool: `t${i}` })), {}, new Set());
assert.equal(many.length, FEED_CAPS.acts, "at most FEED_CAPS.acts lines");
assert.equal(many[many.length - 1], "and 7 more");
assert.deepEqual(actLines([{ kind: "tool", tool: "some_tool" }], {}, new Set()), ["Read some tool"], "an unknown tool still reads in words");

// ---- the end
const done = { ...run, state: "done" as const, ended_at: T(12), spent_usd: 0.58 };
const allDone = rows.map((r) => ({ ...r, state: "done" as const, ended_at: r.ended_at ?? T(12), started_at: r.started_at ?? T(11) }));
const end = feedOf({ ...base, run: done, rows: allDone }).at(-1)!;
assert.ok(end.kind === "end" && end.text === "Run done in 6 min · $0.58 of $5.00." && !end.stopped, "the end line in code");
assert.equal(endWords({ run: { ...done, state: "stopped" }, rows, files: { c: 3 } }).text, "Run stopped after 6 min · $0.58 of $5.00.");
assert.equal(endWords({ run: done, rows, files: { c: 3 } }).sub, "3 of 7 steps done · 3 files · 1 answer from you");
assert.equal(feedOf(base).some((x) => x.kind === "end"), false, "no end while it runs");

// ---- checklist, Needs you, the live line, the first tab
const ck = checklistOf(steps, rows);
assert.equal(ck.done, 3); assert.equal(ck.total, 7);
assert.deepEqual(ck.steps.map((s) => s.look), ["done", "done", "done", "you", "you", "wait", "wait"]);
assert.equal(needsLine(steps, rows), "Pick a picture (step 4) and answer a question (step 5)");
assert.equal(needsLine(steps, rows.map((r) => (r.state === "yours" ? { ...r, state: "done" as const } : r))), null);
assert.equal(needsLine(steps, rows.map((r) => (r.key === "f" ? { ...r, state: "holding" as const } : r.state === "yours" ? { ...r, state: "done" as const } : r))), "Approve a card (step 6)");
assert.equal(liveLine(steps, rows), "Waiting on you to pick a picture (step 4) and answer a question (step 5). The steps that wait on it start once you do.");
assert.equal(liveLine(steps, rows.map((r) => (r.key === "f" ? { ...r, state: "doing" as const } : r.state === "yours" ? { ...r, state: "done" as const } : r))), "Working on step 6, Draft the campaign.");
assert.equal(lookOf("holding", "claude"), "now", "a Claude task holding is the session's, not yours");
assert.equal(lookOf("holding", "action"), "you");
assert.equal(firstTab({ state: "running" }, false), "feed", "a running run opens on its feed");
assert.equal(firstTab({ state: "done" }, true), "recap", "a finished run opens on its recap");
assert.equal(firstTab(null, false), "run", "no run: the steps");
assert.equal(tookWords(T(1), T(66, 30)), "1 h 6 min");

// ---- wiring
const rules = read("core/run-feed-rules.ts");
assert.deepEqual([...rules.matchAll(/^import (?!type)[^\n]*from "([^"]+)"/gm)].map((m) => m[1]), ["@/core/job-ask-rules", "@/core/result-pages"], "the rules import only types and import-free rules: pure, no database");
const feedRead = read("core/run-feed.ts");
assert.match(feedRead, /select\("run_id, kind, tool, ok, said:input->>said"\)/, "only which tool and whether it worked are read, and the line code wrote about a calculation; never a call's other inputs or its output");
assert.match(feedRead, /r\.tool === MATH && r\.ok && r\.said/, "that line only from a calculation that worked, so no other tool's input can write one");
assert.doesNotMatch(read("core/result-pages.ts"), /^import /m, "import-free");
assert.doesNotMatch(feedRead + rules + read("dashboard/components/runFeed.tsx"), /integrations\/llm|modelClient|withRun/, "no model writes the feed");
const ui = read("dashboard/components/runFeed.tsx");
assert.match(ui, /approve\.bind\(null, i\.id\)/, "the feed's Approve is the Inbox's own action");
assert.match(ui, /reject\.bind\(null, i\.id, "", undefined, undefined, null, "not_now"\)/, "Not now is the Inbox's own reject");
assert.match(ui, /the model’s words/, "a card's reasoning is labelled as the model's words");
const jobs = read("dashboard/components/jobs.tsx");
assert.match(jobs, /choice\(s, r, i, "steps"\)/, "the Steps list and the feed share one choice block");
assert.match(jobs, /choice\(s, r, i, "feed"\)/);
assert.doesNotMatch(jobs + read("app/globals.css"), /jb-jump/, "the Blocked banner is gone: the feed's Needs you replaces it");
assert.match(jobs, /<JobTabs key=\{run\?\.id \?\? "none"\}/, "a new run (Start goes to ?run=<new> on the same page) opens on its feed, not the last tab picked");
assert.match(read("dashboard/jobmapActions.ts"), /href: `\/jobs\/\$\{id\}\?run=\$\{res\.runId\}`/, "Start and Practice run go to the new run");
assert.match(read("dashboard/inbox.ts"), /#rf-s\$\{st\.n\}/, "the Inbox's step card links to its place in the feed");
assert.match(read("dashboard/components/jobDesk.tsx"), /startsWith\("rf-"\)/, "a feed link opens the Feed tab");
const css = read("app/globals.css");
assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\n {2}\.rf \*, \.rf \{ animation: none !important; transition: none !important; \}/, "all feed motion off under reduced motion");
assert.match(read("dashboard/components/runFeedClient.tsx"), /useLayoutEffect/, "new lines get their class before paint, and the first draw animates nothing");
assert.doesNotMatch(read("dashboard/components/runFeedClient.tsx"), /router\.refresh|useState/, "no refresh and no state for motion");
const page = read("app/(room)/jobs/[id]/page.tsx");
assert.match(page, /feedCalls\(feedRuns\)/, "the feed's reads are in the page's one round");
assert.deepEqual(readdirSync("supabase/migrations").filter((f) => /feed/.test(f)), ["20270319090000_run_feed_notes.sql"], "only slice 2 has a migration");
assert.match(read("docs/job-maps.md"), /## The run feed/, "docs/job-maps.md says how the feed works");

// ---- slice 2: a note to a step before it starts, and Pause after this step
assert.deepEqual(cleanNote("  Lead with  the peach note. "), { text: "Lead with the peach note." }, "a note is plain text, spaces folded");
assert.deepEqual(cleanNote(""), { text: "" }, "empty takes the note off");
assert.ok("problem" in cleanNote("x".repeat(NOTE_CAPS.chars + 1)), "a note is at most NOTE_CAPS.chars");
assert.ok("problem" in cleanNote("the password is hunter2"), "never a password");
assert.ok("problem" in cleanNote("card 4242 4242 4242 4242"), "never a card number");
assert.deepEqual(readNote({ text: "Hi", by: "o", at: T(1) }), { text: "Hi", by: "o", at: T(1) });
assert.equal(readNote({ text: "", at: T(1) }), null); assert.equal(readNote("x"), null);
assert.deepEqual(noteTargets(steps, rows).map((t) => t.n), [6], "only model and tool steps that haven't started (the code step 7 takes none)");
assert.deepEqual(noteTargets(steps, rows.map((r) => (r.key === "f" ? { ...r, state: "doing" as const } : r))), [], "a step that started takes no note");
assert.match(noteFence({ text: "Say <b>hi</b>" }), /<owner_note>\nSay ‹b›hi‹\/b›\n<\/owner_note>/, "the note is fenced as the owner's words, tags defused");
assert.match(noteFence({ text: "x" }), /never pick who or what a card goes to/);
const noted = feedOf({ ...base, rows: rows.map((r) => (r.key === "f" ? { ...r, note: { text: "Use the peach picture", by: "o", at: T(13, 30) } } : r)) });
const nf = noted.find((x) => x.id === "n6");
assert.ok(nf?.kind === "you" && nf.words === "Note to step 6: Use the peach picture", "your note shows as a You line, even before its step starts");
assert.equal(liveLine(steps, rows, true), "Paused. Nothing new starts until you carry on.");
assert.equal(liveLine(steps, rows.map((r) => (r.key === "f" ? { ...r, state: "doing" as const } : r)), true), "Pausing: step 6, Draft the campaign finishes, then nothing new starts until you carry on.");
assert.equal(pausedWords([{ state: "doing" }]), "Pausing"); assert.equal(pausedWords([{ state: "waiting" }]), "Paused");
const sp = stepPrompt({ job: "J", step: steps[5] as Extract<JobStep, { kind: "action" }>, n: 6, of: 7, today: "Friday", inputs: [], practice: false, note: noteFence({ text: "Use the peach picture" }) });
assert.match(sp, /<owner_note>\nUse the peach picture/, "the step is told the note when it starts");
const jm = read("core/jobmaps.ts");
assert.match(jm, /const paused = await pausedRun\(runId\);[\s\S]*for \(const key of paused \? \[\] : startable\(/, "a paused run starts nothing new");
assert.match(jm, /\.update\(\{ note \}\)\.eq\("run_id", runId\)\.eq\("key", stepKey\)\.eq\("state", "waiting"\)/, "a note only reaches a step that hasn't started");
assert.match(jm, /note: ownerNote \? noteFence\(ownerNote\) : null/, "the runner tells the step its note, fenced");
const acts = read("dashboard/jobmapActions.ts");
for (const f of ["noteJobStep", "pauseJobRun", "carryOnJobRun"]) assert.match(acts, new RegExp(`export async function ${f}\\([^)]*\\): Promise<Result> \\{\\n  const \\{ me, no \\} = await asRole\\("approver"\\)`), `${f} is approver only`);
const mig = read("supabase/migrations/20270319090000_run_feed_notes.sql");
assert.doesNotMatch(mig, /\b(drop|delete|update|rename)\b/i, "the migration only adds");
assert.match(mig, /add column if not exists note jsonb/); assert.match(mig, /add column if not exists pause_after text/);
assert.match(jm, /select\("pause_after"\)[\s\S]*select\("id, note"\)/, "notes and the pause are read apart, so pages work before the migration");
const outward = readdirSync("core/gateway").filter((f) => f.endsWith(".ts")).map((f) => read(`core/gateway/${f}`)).join("\n") + readdirSync("integrations").filter((f) => f.endsWith(".ts")).map((f) => read(`integrations/${f}`)).join("\n");
assert.doesNotMatch(outward, /run-feed-rules|select\("note"\)|"id, note"|pause_after/, "the gateway and integrations never read a step's note or the pause");

// the feed's own small header (decided 2026-12-18): JobTabs swaps the big header for it while the feed shows,
// and the phone pill names the job only then
{
  const tabs = read("dashboard/components/jobDesk.tsx");
  assert.match(tabs, /\{small \? feedHead : head\}/, "JobTabs shows the small header on the feed and the full one elsewhere");
  assert.match(tabs, /setPhoneTitle\(\{ title: pillTitle/, "the phone pill names the job on the feed");
  assert.match(tabs, /return \(\) => setPhoneTitle\(null\)/, "the pill goes back when the feed closes");
  const page = read("dashboard/components/jobs.tsx");
  assert.match(page, /className="rf-head"/, "the job page builds the feed's small header");
  assert.match(page, /head=\{head\} feedHead=\{feedHead\}/, "the job page hands both headers to JobTabs");
}

console.log("check:run-feed ok");
