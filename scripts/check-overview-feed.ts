// The Overview's Feed (docs/overview.md, Overview feed slice 2, decided 2026-12-21): one card per job run, newest first by the
// business's day; what each card says and which button it gets (waiting on you, blocked, a card in the Inbox, a Claude task
// holding is not yours, running, done, stopped); practice runs keep their chip and never count as needing you; the cap of 40
// cards; filters (All, Needs you with its count, each department); the week block's numbers; numbers only from code (a
// recap's tiles, never Spent); and the wiring: ?view=feed, the List gone and its links sent to the Feed, the feed read in
// Home's first round, Ask through askJobRun (approver, the run feed's caps), the rules pure, the loading screen a feed. And
// the clearer cards (decided 2026-12-22): headline to the reader, did / didn't / gap lines, gaps, who stopped it, one next step.
// Run: npm run check:overview-feed
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FEED_CAPS, dayLabel, feedCard, feedFilters, feedKeeps, feedOf, feedWeek, lineWords, needsYou, stepGaps, waitsOn, type FeedRunIn, type FeedStepIn } from "../core/overview-feed-rules";
import type { JobStep } from "../core/jobmap-rules";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const base = { goesIn: "", comesOut: "", doneWhen: "", waitsOn: [] as string[] };
const model = (key: string, title = `M ${key}`): JobStep => ({ ...base, key, title, kind: "model", model: "m", instructions: "", tools: [], shape: "text" }) as JobStep;
const action = (key: string, title = `A ${key}`): JobStep => ({ ...base, key, title, kind: "action", model: "m", instructions: "", tools: [], action: "shopify_copy" }) as JobStep;
const claude = (key: string): JobStep => ({ ...base, key, title: `T ${key}`, kind: "claude", agent: "x" }) as unknown as JobStep;
const you = (key: string, title = `Y ${key}`): JobStep => ({ ...base, key, title, kind: "you", ask: "done", options: [], unit: "" }) as JobStep;

const TZ = "America/Chicago";
const map = [model("a", "Read products"), action("b", "Save to store"), you("c", "Pick a draft")];
const run = (id: string, x: Partial<FeedRunIn> = {}): FeedRunIn => ({ id, job_id: "j1", practice: false, state: "done", steps: map, spent_usd: 0.41, started_at: "2026-12-21T13:00:00Z", ended_at: "2026-12-21T14:06:00Z", ...x });
const rows = (...st: FeedStepIn["state"][]): FeedStepIn[] => st.map((state, idx) => ({ key: ["a", "b", "c"][idx], idx, state }));
const job = { id: "j1", title: "Write product pages", department: "Marketing" };

// what a run waits on
assert.deepEqual(waitsOn(run("r", { state: "running" }), rows("done", "holding", "waiting")), { state: "you", at: rows("done", "holding", "waiting")[1], cards: 1 }, "a card in the Inbox waits on you");
assert.equal(waitsOn(run("r", { state: "running" }), rows("done", "done", "yours")).state, "you", "a step for you");
assert.equal(waitsOn(run("r", { state: "running" }), rows("done", "blocked", "waiting")).state, "blocked", "blocked before anything else");
assert.equal(waitsOn(run("r", { state: "running" }), rows("doing", "waiting", "waiting")).state, "running");
assert.equal(waitsOn(run("r", { state: "running", steps: [model("a"), claude("b")] }), rows("done", "holding")).state, "running", "a Claude task holding is the session's, not yours");
assert.equal(waitsOn(run("r"), rows("done", "done", "done")).state, "done");
assert.equal(waitsOn(run("r", { state: "stopped" }), rows("done", "blocked", "waiting")).state, "stopped", "an ended run waits on no one");
assert.equal(needsYou(run("r", { state: "running" }), rows("done", "holding", "waiting")), true);
assert.equal(needsYou(run("r", { state: "running", practice: true }), rows("done", "holding", "waiting")), false, "a practice run never counts as needing you");

// cards (clearer run cards, decided 2026-12-22): what happened to the reader, what it did / didn't / what got in its way,
// one next step, each step; code's words, except a headline from the step the owner picked; tiles only when they're the point
const recap = { line: "Subject: two drafts", thumb: null, tiles: [{ label: "Pages", value: "3", keep: true }, { label: "Spent", value: "$0.41" }, { label: "Rows", value: "62", sub: "step 1" }, { label: "Words", value: "620", keep: true }, { label: "Cards", value: "2", keep: true }, { label: "More", value: "9", keep: true }] };
let c = feedCard(run("r1"), rows("done", "done", "done"), job, recap, TZ);
assert.equal(c.head, "Finished all 3 steps", "a step's raw first line is never the headline");
assert.equal(c.chip, "Done");
assert.deepEqual(c.lines, [{ mark: "did", text: "Read products" }, { mark: "did", text: "Save to store" }, { mark: "did", text: "Pick a draft" }]);
assert.deepEqual(c.tiles.map((t) => t.label), ["Pages", "Words", "Cards"], "only numbers the owner picked or that moved, at most three");
assert.equal(feedCard(run("r1"), rows("done", "done", "done"), job, { ...recap, picked: true }, TZ).head, "Subject: two drafts", "the owner's picked headline step stays");
assert.equal(c.time, "8:06 AM", "the time is the business's, when the run ended");
assert.equal(c.day, "2026-12-21");
assert.deepEqual(c.act, { label: "Open run", dark: false });
assert.equal(c.needs, false);
assert.equal(c.href, "/jobs/j1?run=r1");
assert.deepEqual(c.steps.map((x) => x.state), ["Done", "Done", "Done"]);
// gaps: a done step's gaps, or a tool step's "Nothing to propose", make it Done with gaps and count in Needs you
const gapped: FeedStepIn[] = [{ key: "a", idx: 0, state: "done", gaps: ["No sales pace for 3 items"] }, { key: "b", idx: 1, state: "done", output: "Nothing to propose: no received-stock file was uploaded.\nMore." }, { key: "c", idx: 2, state: "done" }];
c = feedCard(run("g"), gapped, job, undefined, TZ);
assert.equal(c.chip, "Done, 2 gaps"); assert.equal(c.gaps, 2); assert.equal(c.needs, true);
assert.equal(c.head, "Finished all 3 steps, with 2 gaps to fill");
assert.deepEqual(c.lines.slice(0, 2), [{ mark: "gap", text: "Read products: No sales pace for 3 items" }, { mark: "gap", text: "Save to store had nothing to propose: no received-stock file was uploaded." }]);
assert.equal(c.lines.length, 4, "at most four lines");
assert.deepEqual(c.act, { label: "See what's missing", dark: true });
assert.equal(feedCard(run("gp", { practice: true }), gapped, job, undefined, TZ).needs, false, "a practice run never needs you");
assert.deepEqual(stepGaps({ key: "x", idx: 0, state: "blocked", gaps: ["x"] }), [], "only a done step has gaps");
assert.equal(lineWords("**Hi** there\nfriend"), "Hi there friend");
assert.ok(lineWords("word ".repeat(80)).length <= FEED_CAPS.lineChars && lineWords("word ".repeat(80)).endsWith("…"));
// waiting, stuck, running
c = feedCard(run("r2", { state: "running", ended_at: null }), rows("done", "holding", "waiting"), job, undefined, TZ);
assert.equal(c.head, "1 card waits for your OK"); assert.equal(c.chip, "Needs you"); assert.equal(c.needs, true);
assert.deepEqual(c.act, { label: "Review 1 card", dark: true });
assert.equal(c.time, "now");
assert.deepEqual(c.tiles, [], "a running run shows no tiles yet");
assert.deepEqual(c.steps.map((x) => x.state), ["Done", "Waits on you", "Not reached"]);
c = feedCard(run("r3", { state: "running" }), rows("done", "done", "yours"), job, undefined, TZ);
assert.equal(c.head, "Step 3 of 3, Pick a draft, waits for you"); assert.equal(c.act.label, "Answer");
c = feedCard(run("r4", { state: "running" }), [{ key: "a", idx: 0, state: "done" }, { key: "b", idx: 1, state: "blocked", why: "Shopify refused the key." }, { key: "c", idx: 2, state: "waiting" }], job, undefined, TZ);
assert.equal(c.head, "Step 2 of 3 is stuck: Save to store"); assert.equal(c.chip, "Stuck"); assert.deepEqual(c.act, { label: "Fix it", dark: true });
assert.deepEqual(c.lines[0], { mark: "gap", text: "Shopify refused the key." });
c = feedCard(run("r5", { state: "running" }), rows("doing", "waiting", "waiting"), job, undefined, TZ);
assert.equal(c.head, "Working on step 1 of 3, Read products"); assert.equal(c.act.label, "Watch it"); assert.equal(c.chip, "Running");
// stopped: by the reader or someone else, where it stopped, what it didn't get to, and Run again
c = feedCard(run("r6", { state: "stopped" }), rows("done", "blocked", "blocked"), job, undefined, TZ, "you");
assert.equal(c.chip, "Stopped by you"); assert.equal(c.head, "You stopped this at step 2 of 3, Save to store");
assert.deepEqual(c.lines, [{ mark: "not", text: "Didn't get to Save to store or Pick a draft" }, { mark: "did", text: "Read products" }]);
assert.deepEqual(c.act, { label: "Run again", dark: true, start: { practice: false } });
assert.deepEqual(c.steps.map((x) => x.state), ["Done", "Stopped here", "Not reached"]);
c = feedCard(run("r7", { state: "stopped", practice: true, spent_usd: 0 }), rows("done", "blocked", "waiting"), job, undefined, TZ, "other");
assert.equal(c.chip, "Stopped"); assert.equal(c.head, "Stopped at step 2 of 3, Save to store");
assert.deepEqual(c.act.start, { practice: true }, "a stopped practice run starts again as practice");
assert.equal(c.practice, true); assert.equal(c.needs, false);
// practice done: previews only, Run it for real
c = feedCard(run("r8", { practice: true }), rows("done", "done", "done"), job, undefined, TZ);
assert.equal(c.head, "Practice run finished all 3 steps. Nothing was sent or saved.");
assert.deepEqual(c.lines[0], { mark: "not", text: "Practice run: the tool steps only made previews" });
assert.equal(c.steps[1].state, "Preview only");
assert.deepEqual(c.act, { label: "Run it for real", dark: true, start: { practice: false } });

// the feed: newest first by day, running runs on top of today, runs of jobs no longer saved left out, at most 40
const runs = [
  run("old", { started_at: "2026-12-18T14:00:00Z", ended_at: "2026-12-18T15:26:00Z" }),
  run("yday", { started_at: "2026-12-20T21:00:00Z", ended_at: "2026-12-20T22:15:00Z", state: "stopped" }),
  run("today", { started_at: "2026-12-21T13:00:00Z", ended_at: "2026-12-21T14:06:00Z" }),
  run("live", { state: "running", started_at: "2026-12-21T12:00:00Z", ended_at: null }),
  run("gone", { job_id: "deleted" }),
];
const steps = new Map(runs.map((r) => [r.id, rows("done", r.id === "live" ? "holding" : "done", "waiting")]));
const days = feedOf({ runs, steps, jobs: [job, { id: "j2", title: "Weekly note", department: null }], recaps: {}, tz: TZ, today: "2026-12-21" });
assert.deepEqual(days.map((d) => d.label), ["Today", "Yesterday", "Friday"]);
assert.deepEqual(days[0].cards.map((x) => x.runId), ["live", "today"], "running first, then newest");
assert.ok(!days.flatMap((d) => d.cards).some((x) => x.runId === "gone"), "a run of a job no longer saved is left out");
const many = Array.from({ length: 60 }, (_, i) => run(`m${i}`, { ended_at: new Date(Date.parse("2026-12-21T14:00:00Z") - i * 6e5).toISOString() }));
assert.equal(feedOf({ runs: many, steps: new Map(), jobs: [job], recaps: {}, tz: TZ, today: "2026-12-21" }).flatMap((d) => d.cards).length, FEED_CAPS.cards, "at most 40 cards");
assert.equal(FEED_CAPS.days, 7);
assert.equal(dayLabel("2026-12-21", "2026-12-21"), "Today");
assert.equal(dayLabel("2026-12-20", "2026-12-21"), "Yesterday");
assert.equal(dayLabel("2026-12-17", "2026-12-21"), "Thursday");
assert.equal(dayLabel("2026-12-10", "2026-12-21"), "Thu, Dec 10");

// filters
const f = feedFilters(days);
assert.deepEqual(f.map((x) => x.label), ["All", "Needs you", "Marketing"]);
assert.equal(f[1].n, 1, "Needs you counts the live run waiting on a card");
const all = days.flatMap((d) => d.cards);
assert.deepEqual(all.filter((x) => feedKeeps(x, "you")).map((x) => x.runId), ["live"]);
assert.equal(all.filter((x) => feedKeeps(x, "d:Marketing")).length, all.length);
assert.equal(all.filter((x) => feedKeeps(x, "all")).length, all.length);

// the week: real runs only, numbers from code
const w = feedWeek({ runs: [...runs, run("p", { practice: true, spent_usd: 1 })], steps, time: { then: null, now: { label: "", counts: { ai: 12, check: 3, you: 3, code: 1 }, total: 19 }, line: "AI does 4 more steps than 4 weeks ago." } });
assert.equal(w.runs, 5, "practice runs aren't counted as runs");
assert.equal(w.finished, 3); assert.equal(w.waiting, 1); assert.equal(w.stopped, 1);
assert.equal(w.marks.length, 5);
assert.deepEqual(w.ai, { done: 15, of: 19, parts: { ai: 12, check: 3, you: 4 }, line: "AI does 4 more steps than 4 weeks ago." });
assert.equal(w.spend.total, "$3.05", "spend counts every run, practice too: it was spent on the business's keys");
assert.equal(w.spend.each, "about 51¢ a run, on your own keys");

// wiring
const rules = read("core/overview-feed-rules.ts");
assert.ok(!/^import (?!type)/m.test(rules), "the feed's rules are pure: types only, no database, no model");
// Home is the Feed (simpler menu, decided 2026-12-22); old ?view= links land where they meant
const home = read("app/(room)/page.tsx");
assert.match(home, /const to = HOME_VIEWS\[v \?\? ""\];\s*if \(to\) redirect\(to\);/, "an old Map, Feed or List link lands on its page");
assert.match(home, /handoffHistory\(\),\s*feedRuns\(since, FEED_CAPS\.cards\)/, "the feed's runs are read in the first round, capped");
assert.match(read("core/jobmaps.ts"), /export async function feedRuns[\s\S]{0,400}\.or\(`started_at\.gte\."\$\{since\}",state\.eq\.running`\)[\s\S]{0,200}\.limit\(limit\)/, "the last days' runs and any still running, at most the cap");
const jobs = read("dashboard/components/jobs.tsx");
assert.ok(!/jb-list|jb-waits|view === "list"|view=list/.test(jobs), "the List is gone");
assert.match(jobs, /<OverviewFeed days=\{feed\.days\} filters=\{feed\.filters\} week=\{feed\.week\} canAsk=\{approver\}/, "only approvers get Ask");
const feedUi = read("dashboard/components/overviewFeed.tsx");
assert.match(feedUi, /askJobRun\(c\.jobId, c\.runId, t\)/, "Ask is Ask about this run, the same action");
assert.match(read("dashboard/jobmapActions.ts"), /export async function askJobRun[\s\S]{0,200}asRole\("approver"\)/, "the action checks the role again");
assert.match(feedUi, /the model’s words/, "an answer says whose words it is");
assert.match(feedUi, /<StartRun jobId=\{c\.jobId\} practice=\{c\.act\.start\.practice\}/, "Run again is the job's own Run, with its preflight");
assert.match(feedUi, /c\.act\.start && canAsk/, "only a member who may start runs gets Run again");
assert.match(home, /stoppedByOf\(stopped, me\.email\)/, "who stopped a run is read beside the recaps");
assert.match(read("core/jobmaps.ts"), /export async function stoppedByOf[\s\S]{0,400}\.eq\("action", "stop_job"\)/, "from the audit log's stop rows");
assert.match(read("core/jobmaps.ts"), /export async function feedRuns[\s\S]{0,900}withAsks\(/, "the feed reads each step's gaps");
assert.ok(!/router\.refresh\(\)/.test(feedUi), "no refresh after an action");
const css = read("app/globals.css");
assert.ok(!/\.jb-(list|waits|handed|run-up|cover|dots)\b/.test(css), "the List's styles are gone");
assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.of-card, \.of-dot \{ animation: none !important; \} \}/, "the rise and the pulse stop under reduced motion");
assert.match(read("app/(room)/loading.tsx"), /if \(path === "\/"\) return <OverviewSkel view="feed" \/>;/, "Home's loading screen is the feed");
assert.match(read("app/(room)/jobs/loading.tsx"), /<OverviewSkel view="map" \/>/, "the /jobs loading screen is the map");
assert.ok(!/view=list/.test(read("dashboard/components/jobsClient.tsx") + read("dashboard/jobmapActions.ts")), "every Jobs link goes to the Feed");
// Claude task artifacts slice 2 (decided 2026-12-24): the "N artifacts from Claude" chip opens the run on its Recap block
assert.equal(c.made, null, "no artifacts, no chip");
assert.deepEqual(feedCard(run("r1"), rows("done", "done", "done"), job, { ...recap, made: { n: 2, block: "made:b" } }, TZ).made, { label: "2 artifacts from Claude", href: "/jobs/j1?run=r1#rc-made-b" });
assert.equal(feedCard(run("r1"), rows("done", "done", "done"), job, { ...recap, made: { n: 1, block: "made:b" } }, TZ).made?.label, "1 artifact from Claude");
assert.equal(feedCard(run("r1", { state: "running" }), rows("done", "doing", "waiting"), job, { ...recap, made: { n: 1, block: "made:b" } }, TZ).made, null, "a running run has no recap yet");
assert.match(read("dashboard/components/overviewFeed.tsx"), /\{c\.made && <Link href=\{c\.made\.href\} className="of-pill of-made">\{c\.made\.label\}<\/Link>\}/);
console.log("check:overview-feed ok");
