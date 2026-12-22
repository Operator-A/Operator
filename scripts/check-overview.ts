// The Overview map (docs/overview.md, decided 2026-12-13): who does each step (AI, AI drafts and you check, you, code) for
// every doer kind and hand-off level, where each step stands from its row in the job's latest run (stopped and practice
// runs too), the job's chip, the legend counts, departments A to Z with No department last, the poll's signature, the
// one view (who as colour, state on top), and the wiring: Home is the map with a Feed view, /jobs opens the feed, the menu says Overview, the
// poll only reads (viewer, READ_ONLY) and redraws only on a change, the rules ask no model, and the page reads in one round.
// Slice 2: Allow levels per job, the daily who-does-it counts, then/now bars and Ready to hand off (owner only).
// Run: npm run check:overview
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { KEY_NOW, KEY_WORDS, NOW_WORDS, keyWho, jobLine, lineWords, ranBy, startsOf, whenWords, THEN_DAYS, WHO_WORDS, minusDays, nowOf, changedSince, overviewOf, overviewSig, readyOf, stepId, thenNow, whoCounts, whoOf } from "../core/overview-rules";
import { nextStart, type JobStart, type JobStep } from "../core/jobmap-rules";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const base = { goesIn: "", comesOut: "", doneWhen: "", waitsOn: [] as string[] };
const model = (key: string, extra: object = {}): JobStep => ({ ...base, key, title: `M ${key}`, kind: "model", model: "m", instructions: "", tools: [], shape: "text", ...extra }) as JobStep;
const action = (key: string): JobStep => ({ ...base, key, title: `A ${key}`, kind: "action", model: "m", instructions: "", tools: [], action: "shopify_copy" }) as JobStep;
const code = (key: string): JobStep => ({ ...base, key, title: `C ${key}`, kind: "code", op: "add", a: { value: 1 }, b: { value: 2 }, unit: "" }) as JobStep;
const you = (key: string): JobStep => ({ ...base, key, title: `Y ${key}`, kind: "you", ask: "done", options: [], unit: "" }) as JobStep;

// who does it
assert.equal(whoOf(model("a")), "ai");
assert.equal(whoOf(model("a", { check: true })), "check", "a model step with Check it first is checked by you");
assert.equal(whoOf(action("b")), "check", "a tool step starts at Ask me");
assert.equal(whoOf(action("b"), true), "ai", "a tool step at Allow is AI does it");
assert.equal(whoOf(code("c")), "code");
assert.equal(whoOf(you("d")), "you");

// where it stands
assert.equal(nowOf(undefined), "todo");
assert.equal(nowOf("waiting"), "todo");
assert.equal(nowOf("queued"), "now"); assert.equal(nowOf("doing"), "now");
assert.equal(nowOf("yours"), "you"); assert.equal(nowOf("holding"), "you", "a card waiting is waiting on you");
assert.equal(nowOf("blocked"), "block");
assert.equal(nowOf("done"), "done"); assert.equal(nowOf("done", true), "done");
assert.equal(nowOf("doing", true), "todo", "a stopped run's unfinished step is not yet");
assert.equal(Object.keys(WHO_WORDS).length, 4); assert.equal(Object.keys(NOW_WORDS).length, 5);

// a business: two departments and one job with none
const jobs = [
  { id: "j1", title: "Write pages", department: "Marketing", steps: [model("a"), you("b"), action("c")] },
  { id: "j2", title: "Restock", department: "Operations", steps: [model("a"), code("b"), you("c")] },
  { id: "j3", title: "Loose", department: null, steps: [model("a")] },
  { id: "j4", title: "Email", department: "marketing", steps: [model("a"), action("b")] },
];
const runs = new Map([
  ["j1", { id: "r1", job_id: "j1", practice: false, state: "running" as const, steps: jobs[0].steps, started_at: "2026-12-19T15:00:00Z" }],
  ["j2", { id: "r2", job_id: "j2", practice: true, state: "running" as const, steps: jobs[1].steps, started_at: "2026-12-19T15:00:00Z" }],
  ["j4", { id: "r4", job_id: "j4", practice: false, state: "stopped" as const, steps: jobs[3].steps, started_at: "2026-12-18T15:00:00Z" }],
]);
const steps = new Map([
  ["r1", [{ run_id: "r1", key: "a", state: "done" as const, why: null }, { run_id: "r1", key: "b", state: "done" as const, why: null }, { run_id: "r1", key: "c", state: "holding" as const, why: null }]],
  ["r2", [{ run_id: "r2", key: "a", state: "doing" as const, why: null }, { run_id: "r2", key: "b", state: "waiting" as const, why: null }]],
  ["r4", [{ run_id: "r4", key: "a", state: "blocked" as const, why: "Sign-in   expired\nfor the store" }]],
]);
const ov = overviewOf(jobs, runs, steps);
assert.deepEqual(ov.depts.map((d) => d.name), ["Marketing", "Operations", "No department"], "A to Z, labels matched without case, No department last");
assert.deepEqual(ov.depts[0].jobs.map((j) => j.title), ["Write pages", "Email"]);
const [pages, email] = ov.depts[0].jobs, restock = ov.depts[1].jobs[0], loose = ov.depts[2].jobs[0];
assert.equal(pages.chip, "yours"); assert.equal(pages.steps[2].now, "you"); assert.equal(pages.steps[2].inbox, true, "a held step opens the Inbox");
assert.equal(pages.href, "/jobs/j1?run=r1");
assert.equal(restock.chip, "practice"); assert.equal(restock.steps[0].now, "now"); assert.equal(restock.steps[2].now, "todo", "a step with no row yet is not yet");
assert.equal(email.chip, "stopped"); assert.equal(email.steps[0].now, "todo", "a stopped run's blocked step reads as not yet");
assert.equal(loose.chip, "new"); assert.equal(loose.href, "/jobs/j3"); assert.equal(loose.line.start, "By hand"); assert.equal(loose.line.ran, null, "never run");
assert.deepEqual(ov.who, { ai: 4, check: 2, you: 2, code: 1 }, "every step counted once by who");
assert.equal(Object.values(ov.now).reduce((a, b) => a + b, 0), 9);
assert.deepEqual(ov.now, { now: 1, you: 1, block: 0, done: 2, todo: 5 });
assert.equal(ov.depts[0].byAi, 4); assert.equal(ov.depts[0].total, 5);
assert.equal(ov.working, true, "a working step turns the poll on");
assert.equal(ov.sig, overviewSig([...steps.get("r1")!, ...steps.get("r2")!]), "the signature covers running runs only");
const blocked = overviewOf([{ id: "x", title: "X", steps: [model("a")] }], new Map([["x", { id: "rx", job_id: "x", practice: false, state: "running" as const, steps: [model("a")], started_at: "2026-12-19T15:00:00Z" }]]),
  new Map([["rx", [{ run_id: "rx", key: "a", state: "blocked" as const, why: "Sign-in   expired\nfor the store" }]]]));
assert.equal(blocked.depts[0].jobs[0].chip, "blocked"); assert.equal(blocked.depts[0].jobs[0].steps[0].note, "Sign-in expired for the store", "why in one line");
// a job saved after its last run ended draws its new steps (fix 2026-12-21: Weekly wholesale outreach kept its old 5 squares)
const was = { id: "ro", job_id: "w", practice: false, state: "stopped" as const, steps: [model("a"), model("b")], started_at: "2026-12-21T22:29:00Z", version: 3 };
const oldRows = new Map([["ro", [{ run_id: "ro", key: "a", state: "done" as const, why: null }]]]);
const grown = overviewOf([{ id: "w", title: "W", steps: [model("a"), model("b"), model("c")], version: 5 }], new Map([["w", was]]), oldRows).depts[0].jobs[0];
assert.deepEqual(grown.steps.map((x) => x.key), ["a", "b", "c"], "an ended run of an older version: the job as saved now");
assert.ok(grown.steps.every((x) => x.now === "todo"), "its squares are not yet: they weren't run"); assert.equal(grown.chip, "stopped", "the chip still says how the last run ended");
assert.equal(grown.href, "/jobs/w", "the square opens the job, not the old run");
const same = overviewOf([{ id: "w", title: "W", steps: [model("a"), model("b")], version: 3 }], new Map([["w", was]]), oldRows).depts[0].jobs[0];
assert.equal(same.steps[0].now, "done", "same version: the run's own squares"); assert.equal(same.href, "/jobs/w?run=ro");
const going = overviewOf([{ id: "w", title: "W", steps: [model("a")], version: 5 }], new Map([["w", { ...was, state: "running" as const }]]), oldRows).depts[0].jobs[0];
assert.equal(going.steps.length, 2, "a running run keeps the steps it is running");
assert.equal(changedSince({ steps: [model("a")] }, { steps: [model("a")] }), false, "no versions: same steps, same map");
assert.equal(changedSince({ steps: [model("a"), model("b")] }, { steps: [model("a")] }), true, "no versions: other steps, changed");
assert.match(read("core/jobmaps.ts"), /const latest = runs\[0\] && \(runs\[0\]\.state === "running" \|\| !changedSince\(job, runs\[0\]\)\) \? runs\[0\] : null;/, "a job's page opens on the map as saved, not an ended run of an older version");
assert.equal(blocked.working, false, "nothing working: no poll");
assert.equal(overviewOf([], new Map(), new Map()).depts.length, 0, "no jobs: no panels");
assert.equal(overviewSig([{ run_id: "b", key: "x", state: "done" }, { run_id: "a", key: "y", state: "doing" }]), "a/y:doing,b/x:done", "order doesn't change the signature");

// Allow is per job: the same key in another job stays Ask me
const al = overviewOf(jobs, runs, steps, new Set([stepId("j1", "c")]));
assert.equal(al.depts[0].jobs[0].steps[2].who, "ai", "j1's tool step on Allow"); assert.equal(al.depts[0].jobs[1].steps[1].who, "check", "j4's tool step still Ask me");
assert.deepEqual(al.who, { ai: 5, check: 1, you: 2, code: 1 });

// who does it, day by day (slice 2)
assert.deepEqual(whoCounts(jobs), { ai: 4, check: 2, you: 2, code: 1 }, "the day's counts match the map's");
assert.deepEqual(whoCounts(jobs, new Set([stepId("j4", "b")])), { ai: 5, check: 1, you: 2, code: 1 });
assert.equal(minusDays("2027-03-01", 1), "2027-02-28"); assert.equal(minusDays("2027-01-10", -THEN_DAYS), "2027-02-07");
const today = { ai: 6, check: 2, you: 3, code: 1 };
const fresh = thenNow([], today, "2027-01-10");
assert.equal(fresh.then, null, "no history yet: only today's bar"); assert.equal(fresh.now.total, 12); assert.match(fresh.line, /from Feb 7/);
const young = thenNow([{ day: "2027-01-05", ai: 1, check: 1, you: 1, code: 1 }], today, "2027-01-10");
assert.equal(young.then, null, "a row from 5 days ago is not 4 weeks ago"); assert.match(young.line, /from Feb 2/);
const rows = [{ day: "2026-12-01", ai: 1, check: 1, you: 9, code: 1 }, { day: "2026-12-12", ai: 2, check: 2, you: 6, code: 1 }, { day: "2026-12-20", ai: 9, check: 0, you: 0, code: 0 }];
const tn = thenNow(rows, today, "2027-01-10");
assert.deepEqual(tn.then?.counts, { ai: 2, check: 2, you: 6, code: 1 }, "the latest row at least 4 weeks back");
assert.equal(tn.then?.label, "4 weeks ago, 11 steps"); assert.equal(tn.now.label, "Today, 12 steps");
assert.equal(tn.line, "AI does 4 more steps than 4 weeks ago.");
assert.equal(thenNow([{ day: "2026-12-01", ai: 8, check: 1, you: 0, code: 0 }], today, "2027-01-10").line, "AI does 1 fewer step than 4 weeks ago.");
assert.equal(thenNow([{ day: "2026-12-01", ai: 7, check: 1, you: 0, code: 0 }], today, "2027-01-10").line, "AI does as many steps as 4 weeks ago.");
assert.equal(thenNow([{ day: "junk", ai: 7, check: 1, you: 0, code: 0 }], today, "2027-01-10").then, null, "a bad day is skipped");

// Ready to hand off: only tool steps with an open suggestion, most clean first, at most 5
const offers = new Map([[stepId("j1", "c"), { offer: { clean: 28 } }], [stepId("j4", "b"), { offer: { clean: 30 } }], [stepId("j1", "a"), { offer: { clean: 30 } }], [stepId("j2", "a"), { offer: null }]]);
const ready = readyOf(jobs, offers, 30);
assert.deepEqual(ready.map((r) => `${r.jobId}/${r.key}:${r.clean}`), ["j4/b:30", "j1/c:28"], "a model step is never offered; no offer, no row");
assert.equal(ready[0].job, "Email"); assert.equal(ready[0].of, 30);
assert.equal(readyOf(jobs, new Map(), 30).length, 0);

// one view (decided 2026-12-21): no lens; the key is who does the steps, then Needs you and Blocked
assert.deepEqual([...KEY_NOW], ["you", "block"]); assert.equal(KEY_WORDS.you, "Needs you"); assert.equal(KEY_WORDS.block, "Blocked");
assert.deepEqual(keyWho({ ai: 3, check: 1, you: 2, code: 0 }), ["ai", "check", "you"], "code joins the key only once a job has a code step");
assert.deepEqual(keyWho({ ai: 0, check: 0, you: 0, code: 1 }), ["ai", "check", "you", "code"]);

// wiring
const rules = read("core/overview-rules.ts");
assert.ok(!/import[^;]+from "[^"]*(llm|runner|gateway|db|jobmaps)"/.test(rules), "the map's rules ask no model and read nothing");
const home = read("app/(room)/page.tsx");
assert.ok(/Promise\.all\(\[requireSession\(\), getTz\(\), listJobs\(\), handoffHistory\(\),\s*view === "feed" \? feedRuns\(/.test(home), "Home reads in one parallel round, the feed's runs beside the jobs");
assert.ok(/await Promise\.all\(\[jobHandoffs\(got\.jobs\)\.catch\(\(\) => new Map\(\)\), cardsOf\(\)[,\]]/.test(home), "one trust read for every tool step beside the recaps; unreadable reads as Ask me");
assert.ok(/const view = v === "feed" \? "feed" : "map";/.test(home) && /if \(v === "list"\) redirect\("\/\?view=feed"\);/.test(home), "Map is the default view; an old List link opens the Feed");
assert.ok(/redirect\("\/\?view=feed"\)/.test(read("app/(room)/jobs/page.tsx")), "/jobs opens Home's Feed");
const jobsView = read("dashboard/components/jobs.tsx");
assert.ok(/<OverviewMap ov=\{overviewOf\(jobs, runs, steps, more\?\.allow, \{ now: nowMs, tz, me \}, approver, waiting\)\}/.test(jobsView) && /href="\/\?view=feed"/.test(jobsView) && !/view=list/.test(jobsView), "Home draws the map and links the Feed");
assert.ok(/label: "Overview"/.test(read("app/(room)/layout.tsx")), "the menu says Overview");
const acts = read("dashboard/jobmapActions.ts");
assert.ok(/export async function overviewPulseOf\(\)[^{]*\{\s*const \{ no \} = await asRole\("viewer"\)/.test(acts), "the poll checks the member first");
assert.ok(/"dashboard\/jobmapActions\.ts:overviewPulseOf"/.test(read("scripts/check-speed.ts")), "the poll only reads");
const view = read("dashboard/components/overview.tsx");
assert.ok(/if \(!working\) return;/.test(view) && /s !== sig\) \{ dead = true; router\.refresh\(\); \} \/\/ refresh-ok/.test(view), "it polls only while a step works and redraws only on a change");
assert.ok(/document\.visibilityState !== "visible"/.test(view) && /PULSE_MS/.test(view), "no polling in a hidden tab");
assert.ok(/prefers-reduced-motion[\s\S]*\.jb \*/.test(read("app/globals.css")) && /\.ov-sq\.s-now \{ animation: ov-pulse/.test(read("app/globals.css")), "the pulse stops under reduced motion");
const core = read("core/jobmaps.ts");
assert.ok(/export const allowedOf[^\n]*x\.level !== "draft"/.test(core), "a step is AI does it only off Ask me, from its doer's level");
assert.ok(/snapHandoffDay\(now, tz\)\.catch/.test(read("app/api/dispatch/route.ts")), "the scheduler counts the day and never stops on it");
assert.ok(/"handoff_days"/.test(read("core/tenancy.ts")), "handoff_days is a tenant table");
const mig = read("supabase/migrations/20270304090000_handoff_days.sql");
assert.ok(/org_id uuid not null/.test(mig) && /create policy org_rows on handoff_days/.test(mig) && /unique \(org_id, day\)/.test(mig), "one row per business per day, org_rows policy");
assert.ok(/import \{ SplitBar \} from "@\/dashboard\/components\/charts"/.test(view), "the bars are visx (shared SplitBar), not hand-made");
assert.ok(/owner \? <StepOffer/.test(view) && /export async function answerStepOffer[^{]*\{\s*const \{ me, no \} = await asRole\("owner"\)/.test(acts), "only the owner hands a step off");
// phone header (decided 2026-12-14, the floating pill): the pill names the page, so the title goes; New job is the round +
// at the end of the Map / List row (on the list, at the end of the Map / List row); the step sheet only after a tap
const css = read("app/globals.css");
assert.ok(/newJob=\{owner \? <NewJobPlus \/> : null\}/.test(jobsView) && /viewSwitch=\{<ViewSwitch view="map" where="bar" need=\{need\} \/>\}/.test(jobsView), "New job is the round +; Map / Feed share its row");
assert.ok(/\{viewSwitch\}[\s\S]{0,200}\{newJob\}\s*<\/div>/.test(view), "the + closes the tools row, after Map / List");
// one square says both (decided 2026-12-21): colour = who, state on top; the lens and its saved pick are gone
assert.ok(/const sqCls = \(s: OvStep\) => `ov-sq w-\$\{s\.who\} s-\$\{s\.now\}`/.test(view), "every square carries who and where it stands");
assert.ok(!/lens|Lens|ov-lens|Right now<\/button>/.test(view) && !/LENS_KEY|readLens|FIRST_LENS/.test(read("core/overview-rules.ts")), "no lens left to flip");
assert.ok(/s\.now === "you" && <span className="ov-mark you"/.test(view) && /s\.now === "block" && <span className="ov-mark block" aria-hidden="true">!<\/span>/.test(view), "needs you and blocked get their marks, top right");
for (const r of [/\.ov-sq\.s-todo \{ opacity: \.4; \}/, /\.ov-sq\.s-you \{ box-shadow: [^}]*#F26B4E/, /\.ov-sq\.s-block \{ box-shadow: [^}]*#E5484D/, /\.ov-mark \{ position: absolute; top: -5px; right: -5px;/, /\.ov-badge \{ position: absolute; right: -6px; bottom: -6px;/])
  assert.ok(r.test(read("app/globals.css")), `state style: ${r}`);
assert.ok(!/\.n-(done|now|you|block|todo)\b/.test(read("app/globals.css")), "the old state colours are gone");
assert.ok(/const bar = \(v: "map" \| "feed"\) => <><ViewSwitch view=\{v\} where="bar" need=\{need\} \/>\{owner \? <NewJobPlus \/> : null\}<\/>;/.test(jobsView) && /bar=\{bar\("feed"\)\}/.test(jobsView), "the feed has the same Map / Feed row and +");
assert.ok(/\.ov-page \.jb-title, \.ov-page \.ov-new, \.ov-page\.map \.jb-head, \.ov-page\.feed \.jb-head \{ display: none; \}/.test(css), "on a phone the title, the word button and the head go");
assert.ok(/\.ov-step \{ display: none; \}\s*\.ov-step\.picked \{ display: flex; position: fixed;/.test(css) && /ov-step\$\{sel \? " picked" : ""\}/.test(view) && /onClick=\{\(\) => setSel\(null\)\}/.test(view), "the step sheet shows only after a tap and closes");
assert.ok(!/^\.ov-bar \{ display: flex; flex-direction: column/m.test(css), "the day bars have their own class, not the toolbar's");
// wide screens (decided 2026-12-15): the departments fill the width up to the side panel (auto-fit leaves no empty tracks) and
// their squares grow with them, never on a phone; the loading screen's squares take the same size
assert.ok(/\.ov-grid \{[^}]*repeat\(auto-fit, minmax\(400px, 1fr\)\)/.test(css), "the departments stretch to fill the row, no empty columns");
assert.ok(/\.ov-dept \{[^}]*container-type: inline-size/.test(css) && /@media \(min-width: 721px\) \{\s*@container/.test(css), "a wide department grows its squares, only above phone width");
assert.ok(/\.ov-sq \{[^}]*width: var\(--ov-sq, 44px\)/.test(css) && /w="var\(--ov-sq, 44px\)"/.test(read("dashboard/components/pageSkels.tsx")), "the loading screen's squares match the page's");
assert.ok(existsSync("docs/overview.md"), "docs/overview.md says how the map works");

// ---- the line under a job's name and Run (decided 2026-12-19)
const tz = "America/Denver";
const sat = Date.parse("2026-12-19T18:32:00Z"); // Saturday 11:32 AM in Denver
const at = (iso: string) => Date.parse(iso);
const c = { now: sat, tz };
assert.equal(whenWords(at("2026-12-19T15:01:00Z"), c), "today 8:01 AM", "today, in the business's zone");
assert.equal(whenWords(at("2026-12-19T06:30:00Z"), c), "yesterday 11:30 PM", "UTC's today can be the zone's yesterday");
assert.equal(whenWords(at("2026-12-17T22:40:00Z"), c), "Thu 3:40 PM", "within six days: the weekday");
assert.equal(whenWords(at("2026-12-01T16:00:00Z"), c), "Dec 1", "older: the date");
assert.equal(whenWords(at("2025-11-30T16:00:00Z"), c), "Nov 30, 2025", "another year: with the year");
assert.equal(whenWords(at("2026-12-20T16:00:00Z"), c, true), "tomorrow 9 AM", "short drops :00");
assert.equal(whenWords(at("2026-12-22T16:00:00Z"), c, true), "Tue 9 AM");

// the next scheduled start
const tue9: JobStart = { type: "schedule", days: "on:2", time: "09:00" };
assert.equal(nextStart({ type: "button" }, sat, tz), null, "by hand: no next");
assert.equal(nextStart(undefined, sat, tz), null);
assert.equal(new Date(nextStart(tue9, sat, tz)!).toISOString(), "2026-12-22T16:00:00.000Z", "next Tuesday 9 AM in Denver");
assert.equal(new Date(nextStart({ type: "schedule", days: "daily", time: "12:00" }, sat, tz)!).toISOString(), "2026-12-19T19:00:00.000Z", "later today counts");
assert.equal(new Date(nextStart({ type: "schedule", days: "daily", time: "11:00" }, sat, tz)!).toISOString(), "2026-12-20T18:00:00.000Z", "a time already gone today is tomorrow's");
assert.equal(new Date(nextStart({ type: "schedule", days: "on:6", time: "11:00" }, sat, tz)!).toISOString(), "2026-12-26T18:00:00.000Z", "today's weekday already gone: next week");

// the line and Run
const hand = { id: "h", start: { type: "button" } as JobStart };
const done = { id: "r", practice: false, state: "done", started_at: "2026-12-17T22:40:00Z" };
let l = jobLine(hand, done, c, true);
assert.deepEqual(l.ran, { words: "Last ran Thu 3:40 PM", href: "/jobs/h?run=r" }, "last ran links to that run");
assert.equal(l.canRun, true, "by hand, nothing open, an approver: Run");
assert.equal(lineWords(l), "By hand · Last ran Thu 3:40 PM");
assert.equal(jobLine(hand, done, c, false).canRun, false, "below approver: no Run");
l = jobLine(hand, null, c, true);
assert.equal(lineWords(l), "By hand · Never run"); assert.equal(l.canRun, true, "never run: Run");
l = jobLine(hand, { ...done, state: "running", started_at: "2026-12-19T15:01:00Z" }, c, true);
assert.equal(l.ran?.words, "Started today 8:01 AM"); assert.equal(l.open, true); assert.equal(l.canRun, false, "a run is open: no Run");
assert.equal(jobLine(hand, { ...done, practice: true, started_at: "2026-12-01T16:00:00Z" }, c, true).ran?.words, "Practice run Dec 1", "a practice run says so");
assert.equal(jobLine(hand, { ...done, practice: true, state: "running" }, c, true).canRun, false, "an open practice run hides Run too, as on the job page");
l = jobLine({ id: "s", start: tue9 }, done, c, true);
assert.equal(l.kind, "schedule"); assert.equal(l.canRun, false, "a scheduled job has no Run on the Overview");
assert.equal(lineWords(l), "Tuesdays at 9:00 AM · Last ran Thu 3:40 PM · Next Tue 9 AM");
assert.equal(jobLine({ id: "s", start: tue9 }, { ...done, started_at: "nope" }, c, true).ran, null, "a time it can't read: no last ran");
const withRun = overviewOf([{ id: "h", title: "H", steps: [model("a")] }], new Map(), new Map(), new Set(), c, true);
assert.equal(withRun.depts[0].jobs[0].line.canRun, true, "the map hands the member's right to run through");
assert.equal(overviewOf([{ id: "h", title: "H", steps: [model("a")] }], new Map(), new Map()).depts[0].jobs[0].line.canRun, false, "no member given: no Run");

// other starts (decided 2026-12-19): the first start with its icon kind, "+N more", what started the last run, starts in line
const order = { event: "shopify.order_created", min: null } as const;
assert.deepEqual(startsOf(undefined), [{ kind: "hand", words: "By hand" }]);
assert.deepEqual(startsOf({ type: "button", on: order, link: true }).map((x) => x.kind), ["event", "app"], "event first, then the start link");
assert.deepEqual(startsOf({ ...tue9, on: order }).map((x) => x.kind), ["schedule", "event"], "a schedule goes first");
const ev = { id: "e", start: { type: "button", on: order } as JobStart };
l = jobLine(ev, { ...done, start_label: "Shopify: new order #1042 · $186.00", started_at: "2026-12-19T21:14:00Z" }, c, true);
assert.equal(l.kind, "event"); assert.equal(l.start, "When Shopify sends a new order"); assert.equal(l.canRun, false, "a job that starts on an event has no Run");
assert.equal(l.ran?.words, "Last ran today 2:14 PM, order #1042", "last ran says which event started it");
const both = { id: "e", start: { type: "button", on: order, link: true } as JobStart };
l = jobLine(both, { ...done, start_label: "From another app · test", started_at: "2026-12-19T21:14:00Z" }, c, true);
assert.equal(l.start, "When Shopify sends a new order +1 more"); assert.equal(l.ran?.words, "Last ran today 2:14 PM, from another app");
const app = jobLine({ id: "a", start: { type: "button", link: true } }, null, c, true);
assert.equal(app.kind, "app"); assert.equal(lineWords(app), "From another app · Never run"); assert.equal(app.canRun, false);
const meC = { ...c, me: "Owner@Example.com" };
assert.equal(jobLine(ev, { ...done, started_by: "owner@example.com" }, meC, true).ran?.words, "Last ran Thu 3:40 PM, by you", "started by hand by the member looking");
assert.equal(jobLine(ev, { ...done, started_by: "someone@example.com" }, meC, true).ran?.words, "Last ran Thu 3:40 PM, by hand");
assert.equal(ranBy({ started_by: "schedule" }, startsOf({ ...tue9, on: order }), ""), "on its schedule");
assert.equal(ranBy({ start_label: "Shopify: new order #9" }, startsOf(undefined), ""), null, "a job only started by hand says nothing more");
assert.equal(ranBy({ start_label: "Stripe: invoice paid INV-7 · $40.00" }, startsOf({ type: "button", on: { event: "stripe.invoice_paid", min: null } }), ""), "invoice paid INV-7");
l = jobLine(ev, { ...done, state: "running", start_label: "Shopify: new order #1042", started_at: "2026-12-19T21:14:00Z" }, c, true, 2);
assert.equal(lineWords(l), "When Shopify sends a new order · Started today 2:14 PM, order #1042 · 2 waiting", "starts waiting in line");
const lined = overviewOf([{ id: "e", title: "E", steps: [model("a")], start: ev.start }], new Map(), new Map(), new Set(), c, true, new Map([["e", 3]]));
assert.equal(lined.depts[0].jobs[0].line.waiting, 3, "the map hands each job's line count through");
assert.match(read("core/jobmaps.ts"), /from\("job_start_queue"\)\.select\("job_id"\)/, "listJobs counts the starts in line in the same round");

// wiring: Run on the Overview is the job page's own action, and the page passes the member's role
const mapSrc = read("dashboard/components/overview.tsx"), homeSrc = read("dashboard/components/jobs.tsx"), pageSrc = read("app/(room)/page.tsx"), clientSrc = read("dashboard/components/jobsClient.tsx");
assert.match(mapSrc, /<StartRun jobId=\{j\.id\} practice=\{false\} stay=/, "the map's Run is StartRun, a real run");
assert.match(pageSrc, /approver = atLeast\(me\.role, "approver"\)/, "Run shows to approvers");
assert.match(clientSrc, /startJobRun\(jobId, practice\)/, "StartRun calls startJobRun, which checks the role and runs preflight");
assert.match(read("dashboard/jobmapActions.ts"), /export async function startJobRun[\s\S]{0,200}asRole\("approver"\)/, "the action checks the role again");
assert.doesNotMatch(mapSrc + homeSrc, /\.when\b/, "the old 'title · when' line is gone");
console.log("check:overview ok");
