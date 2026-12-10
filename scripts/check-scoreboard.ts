// Checks the Scoreboard per agent (docs/scoreboard.md, slice 1): what the owner may pick as an agent's number (never a
// bookkeeping key, only numbers its runs counted or its own department's goals), the light against a target, the cost
// this calendar month in the business's time zone, approvals and results in code, the trust ladder's words, and that
// the page is wired as the spec says: owner-only pick, one read round, the old tiles gone. No database, no network.
// Slice 2: the Scoreboard card's rows on the Company and department Overviews (the same words as the tiles, behind
// first, a row per agent on duty on Company, every agent on a department, each with its stage chip since hire, train and retire slice 3), the `spend` widget gone, and the
// card streamed with one read round for every agent.
// Run: npm run check:scoreboard
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BOOKKEEPING, numberRed30, approvalsView, costView, dayWord, goalLight, goalNumberView, keyLabel, light, countedKeys, monthStart, numberChoices, planScore, readScore, workRun,
  resultsView, runNumberView, trustLine, unitOfKey, type RunRow,
  boardCounts, boardRow, companyRows, lowerFirst, sortRows, type BoardInput, type ScoreRow,
  SCORE_NOTE, packNumber, scoreLine, toPackNumber,
} from "../core/scoreboard-rules";

const read = (f: string) => readFileSync(f, "utf8");
const tz = "America/Chicago";
const now = Date.parse("2026-12-07T15:00:00Z"); // 9 AM on Dec 7 in Chicago
const day = (n: number, h = 13) => new Date(Date.parse("2026-12-07T00:00:00Z") - n * 864e5 + h * 36e5).toISOString();
const run = (at: string, metrics: Record<string, number> | null, o: Partial<RunRow> = {}): RunRow => ({ at, trigger: "schedule", status: "ok", costUsd: 0.08, metrics, ...o });

// ---- the stored number holds its shape
assert.equal(readScore(null), null);
assert.equal(readScore({ source: "run", key: "finished", label: "Finished" }), null, "a bookkeeping key is never a number");
assert.equal(readScore({ source: "run", key: "Bad Key", label: "x" }), null);
assert.equal(readScore({ source: "run", key: "open_orders", label: "See https://x.co" }), null, "no links in a label");
assert.equal(readScore({ source: "run", key: "open_orders", label: "x".repeat(41) }), null);
assert.deepEqual(readScore({ source: "run", key: "open_orders", label: " Orders  waiting ", unit: "count", better: "down", target: 5 }),
  { source: "run", key: "open_orders", label: "Orders waiting", unit: "count", better: "down", target: 5 });
assert.equal((readScore({ source: "run", key: "open_orders", label: "A", unit: "weird", target: "nope" }) as { unit: string; target: unknown }).unit, "count");
assert.equal(readScore({ source: "goal", goalId: "not-a-uuid", label: "G" }), null);
const gid = "11111111-2222-4333-8444-555555555555";
assert.deepEqual(readScore({ source: "goal", goalId: gid, label: "Orders" }), { source: "goal", goalId: gid, label: "Orders" });
for (const k of ["finished", "tool_calls", "playbook", "fell_back", "actions_staged", "actions_queued", "reports_sent", "spec_version"]) assert.ok(BOOKKEEPING.has(k), k);

// ---- words for a key
assert.equal(keyLabel("open_orders"), "Open orders");
assert.equal(keyLabel("revenue_usd"), "Revenue");
assert.equal(unitOfKey("revenue_usd"), "usd");
// a _pct key is already a percent (43.48), so it reads as a plain number; a share or repeat rate is a fraction
assert.equal(unitOfKey("open_rate_pct", 43.48), "rate");
assert.equal(unitOfKey("analytics_share_pct", 81.5), "rate");
assert.equal(unitOfKey("now_repeat_rate", 0.24), "pct");
assert.equal(unitOfKey("repeat_share"), "pct");
assert.equal(unitOfKey("margin", 0.41), "pct");
assert.equal(unitOfKey("open_orders", 9), "count");
assert.equal(unitOfKey("avg_score", 4.5), "rate");

// ---- the owner's pick
const ctx = { keys: [{ key: "open_orders", sample: 9 }, { key: "click_share", sample: 0.4 }], goals: [{ id: gid, title: "Orders this month" }] };
assert.deepEqual(planScore({ source: "run", key: "open_orders", better: "down", target: "5" }, ctx),
  { score: { source: "run", key: "open_orders", label: "Open orders", unit: "count", better: "down", target: 5 } });
assert.equal((planScore({ source: "run", key: "click_share", better: "up", target: "40%" }, ctx) as { score: { target: number } }).score.target, 0.4, "a share is typed as a percent");
assert.equal((planScore({ source: "run", key: "open_orders", better: "up", target: "" }, ctx) as { score: { target: unknown } }).score.target, null, "the target is optional");
assert.match((planScore({ source: "run", key: "finished", better: "up" }, ctx) as { error: string }).error, /bookkeeping/);
assert.match((planScore({ source: "run", key: "other_key", better: "up" }, ctx) as { error: string }).error, /last 30 days/, "only a key its runs counted");
assert.match((planScore({ source: "run", key: "open_orders", better: "sideways" }, ctx) as { error: string }).error, /higher or lower/);
assert.match((planScore({ source: "run", key: "open_orders", better: "up", target: "lots" }, ctx) as { error: string }).error, /number/);
assert.match((planScore({ source: "run", key: "open_orders", better: "up", label: "www.evil.com" }, ctx) as { error: string }).error, /no links/);
assert.deepEqual(planScore({ source: "goal", goalId: gid }, ctx), { score: { source: "goal", goalId: gid, label: "Orders this month" } });
assert.match((planScore({ source: "goal", goalId: "22222222-2222-4333-8444-555555555555" }, ctx) as { error: string }).error, /department/, "only its own department's goals");
assert.match((planScore({ source: "nope" }, ctx) as { error: string }).error, /Pick a number/);

// ---- days in the business's time zone
assert.equal(dayWord(Date.parse("2026-12-07T13:02:00Z"), tz, now), "today");
assert.equal(dayWord(Date.parse("2026-12-07T05:00:00Z"), tz, now), "yesterday", "11 PM the day before in Chicago");
assert.equal(dayWord(Date.parse("2026-12-03T15:00:00Z"), tz, now), "on Dec 3");
assert.equal(monthStart(Date.parse("2026-12-01T03:00:00Z"), tz), "2026-11-01", "still November in Chicago");

// ---- choices: numbers its runs counted, never bookkeeping, latest value first; then its goals
const runs = [
  run(day(0), { open_orders: 9, finished: 1, tool_calls: 4 }),
  run(day(2), { open_orders: 7, on_hold: 2 }),
  run(day(7, 12), { open_orders: 5 }),
  run(day(20), { open_orders: 4 }),
  run(day(40), { old_key: 1 }),
];
const ch = numberChoices(runs, [{ id: gid, title: "Orders this month", latest: "212 so far" }], tz, now);
assert.deepEqual(ch.map((c) => c.id), ["run:open_orders", "run:on_hold", `goal:${gid}`], "no bookkeeping, nothing older than 30 days, most recently counted first");
assert.equal(ch.find((c) => c.key === "open_orders")?.now, "9 today", "the latest value");
assert.equal(ch.at(-1)?.label, "Goal: Orders this month");

// ---- the light
assert.equal(light(9, 5, "down"), "red");
assert.equal(light(6, 5, "down"), "amber", "within 20% over");
assert.equal(light(5, 5, "down"), "green");
assert.equal(light(40, 40, "up"), "green");
assert.equal(light(33, 40, "up"), "amber", "within 20% under");
assert.equal(light(31, 40, "up"), "red");
assert.equal(goalLight("on_track"), "green"); assert.equal(goalLight("reached"), "green");
assert.equal(goalLight("behind"), "amber"); assert.equal(goalLight("missed"), "red");
assert.equal(goalLight("no_measure"), null);

// ---- its number from runs
const n = runNumberView({ source: "run", key: "open_orders", label: "Orders waiting to ship", unit: "count", better: "down", target: 5 }, runs, tz, now);
assert.equal(n.value, "9");
assert.equal(n.light, "red");
assert.equal(n.word, "Behind · target 5 or fewer");
assert.match(n.about, /^Lower is better · target 5 or fewer · last counted today /);
assert.equal(n.change, "Up from 5 a week ago.");
assert.equal(n.chart?.pts.length, 4, "30 days of it");
assert.ok(n.chart!.pts.every((p) => p.t >= n.chart!.xFrom && p.t <= n.chart!.xTo && p.v >= n.chart!.lo && p.v <= n.chart!.hi), "inside the chart's range");
assert.ok(n.chart!.target === 5 && n.chart!.targetOff === null && n.chart!.lo <= 5 && n.chart!.hi > 9, "a near target is drawn, with room over today's 9");
assert.equal(n.head.gap?.text, "4 over the target of 5", "the gap to the target, in words");
assert.equal(n.head.gap?.met, false);
assert.equal(n.chart!.lastTone, "bad", "the latest point shows it's off target");
const noT = runNumberView({ source: "run", key: "open_orders", label: "Open", unit: "count", better: "down", target: null }, runs, tz, now);
assert.equal(noT.light, null, "no target, no light");
assert.equal(noT.word, "Up 4 since last week · no target");
const none = runNumberView({ source: "run", key: "gone", label: "Gone", unit: "count", better: "up", target: 3 }, runs, tz, now);
assert.ok(none.value === null && none.word === "Not counted in 30 days" && none.chart === null);

// ---- useful charts slice 1: a far target is named, a fraction keeps its decimal, a quiet stretch says why
const rw = [run(day(26), { runway_months: 0.9 }), run(day(17), { runway_months: 2.3 }), run(day(15), { runway_months: 1.3 }), run(day(12), { runway_months: 1 })];
const rv = runNumberView({ source: "run", key: "runway_months", label: "Runway months", unit: "count", better: "up", target: 12 }, rw, tz, now, { orgOn: true, onDuty: true, name: "Morgan" });
assert.equal(rv.value, "1.0", "a count with fractions shows them all the same way");
assert.equal(rv.chart?.pts[0].value, "0.9", "a count with fractions keeps its decimal instead of rounding to 1");
assert.equal(rv.chart?.pts.at(-1)?.value, "1.0", "every reading with the same decimals");
assert.equal(rv.chart?.targetOff, "above", "a target far above the readings is named, not drawn");
assert.ok(rv.chart!.hi < 5, "the line fills the chart instead of squashing under the target");
assert.equal(rv.head.gap?.text, "11 short of the target of 12");
assert.equal(rv.head.change?.text, "↓ 1.3 from " + rv.chart!.pts[1].day.split(",")[0], "the change on about a week before the latest, with that day");
assert.equal(rv.head.change?.tone, "bad", "down is bad when higher is better");
assert.match(rv.head.badge ?? "", /^No reading for 12 days$/, "the quiet badge");
assert.equal(rv.chart?.quiet?.sub, "Morgan hasn’t run since then", "why it went quiet: no run since");
const off = runNumberView({ source: "run", key: "runway_months", label: "R", unit: "count", better: "up", target: 12 }, rw, tz, now, { orgOn: false, onDuty: true, name: "Morgan" });
assert.equal(off.chart?.quiet?.sub, "Your business is switched off");

// ---- a goal number
const gv = goalNumberView({ source: "goal", goalId: gid, label: "Orders" }, { title: "Orders this month", target: 300, unit: "count" },
  [{ day: "2026-11-30", value: 150, status: "on_track" }, { day: "2026-12-07", value: 212, status: "behind" }], tz, now);
assert.ok(gv.value === "212" && gv.light === "amber" && gv.word === "Behind · target 300");
assert.equal(gv.change, "Up from 150 a week ago.");
assert.equal(gv.head.gap?.text, "88 short of the target of 300");
assert.equal(gv.head.badge, null, "read yesterday: not quiet");
assert.match(goalNumberView({ source: "goal", goalId: gid, label: "Orders" }, null, [], tz, now).word, /Pick another/, "a closed goal asks for another number");

// ---- cost this calendar month, in the business's time zone
const costRuns = [
  run(day(0), null, { costUsd: 0.105 }), run(day(0), null, { costUsd: 0.1 }), run(day(3), null, { costUsd: 0.05 }),
  run("2026-12-01T05:00:00Z", null, { costUsd: 9 }), // 11 PM Nov 30 in Chicago: last month
];
const c = costView(costRuns, { budget: 0.5, claude: false, tz, now });
assert.equal(c.value, "$0.26", "summed in cents, this month only");
assert.equal(c.sub, "$0.09 a run · budget $0.50 a day");
const cv = c.chart!.view;
assert.equal(cv.cols.length, 31, "one column a day for the month");
assert.equal(cv.cols[7].kind, "blank", "days still to come are stubs");
assert.ok(cv.cols[6].today && cv.cols[6].parts[0].v === 0.21 && cv.cols[6].parts[0].cls === "now", "today in dollars, brighter");
assert.equal(cv.cols[6].value, "$0.21");
assert.deepEqual(cv.refs.map((r) => r.word), ["$0.50 daily budget"], "the daily budget is a line when it fits");
assert.deepEqual(cv.xTicks.map((t) => t.label), ["Dec 1", "Today", "Dec 31"]);
assert.deepEqual([c.chart!.head.big, c.chart!.head.sub, c.chart!.head.extra], ["$0.26", "so far in December", "on pace for $1.15 · budget $0.50 a day"], "spent, pace to month end, budget");
assert.equal(c.line, "3 runs · $0.09 a run · priciest day $0.21");
const cc = costView(costRuns, { budget: 0.5, claude: true, tz, now });
assert.ok(cc.value === "Claude plan" && cc.sub === "3 runs this month" && cc.chart === null, "a Claude routine's runs bill to the Claude plan");
assert.equal(costView([], { budget: 1, claude: false, tz, now }).sub, "No runs yet · budget $1 a day");

// ---- approvals over 30 days
const ap = approvalsView([...Array(14)].map(() => ({ status: "approved", at: day(1) })).concat([{ status: "edited", at: day(2) }, { status: "rejected", at: day(45) }]), now, true);
assert.ok(ap.value === "14 of 15" && ap.sub === "went through as-is · 1 edited", "older than 30 days doesn't count");
assert.equal(approvalsView([], now, false).sub, "It only reads for now");
assert.equal(approvalsView([], now, true).value, "No approvals yet");

// ---- the trust ladder's words
assert.equal(trustLine("draft", { kind: "progress", clean: 26, decided: 30, blocked: false }), "26 of its last 30 clean. OPERATOR can suggest Allow at 28 of 30.");
assert.equal(trustLine("draft", { kind: "progress", clean: 4, decided: 5, blocked: true }), "4 of 5 clean so far. OPERATOR can suggest Allow at 28 of 30. A wrong or against-policy turn-down holds it back.");
assert.equal(trustLine("draft", { kind: "offer", to: "act_undo", clean: 29 }), "29 of its last 30 clean. OPERATOR suggests Allow.");
assert.equal(trustLine("draft", { kind: "owner" }), "Only you move this one up.");
assert.match(trustLine("act", { kind: "top" }), /^Allow: /);

// ---- results this month
const r = resultsView({
  runs: [run(day(0), { reports_sent: 1 }), run(day(1), null, { status: "failed" }), run(day(1), null, { trigger: "chat" }), run(day(2), null, { trigger: "preview" }), run("2026-11-20T15:00:00Z", null)],
  applied: [{ label: "Mark shipped in Shopify", at: day(0) }, { label: "Mark shipped in Shopify", at: day(1) }, { label: "Old", at: "2026-11-02T15:00:00Z" }],
  ratings: [{ verdict: "good", at: day(0) }, { verdict: "not", at: day(1) }], tz, now,
});
assert.ok(r.value === "1 run" && r.sub === "2 done · 1 failed", "chats and tries aren't runs; last month doesn't count");
assert.deepEqual(r.rows, [
  { label: "Runs done", value: "1" }, { label: "Failed", value: "1" }, { label: "Mark shipped in Shopify", value: "2" },
  { label: "Reports sent", value: "1" }, { label: "Your ratings", value: "1 useful · 1 not this" },
]);
assert.equal(resultsView({ runs: [run(day(0), { reports_sent: 3 })], applied: [], ratings: [], tz, now }).sub, "3 reports sent · 0 failed");

// ---- review fixes: tries, chats and interviews never move its number or count as its work
const withTry = [...runs, run(day(0, 14), { open_orders: 0 }, { trigger: "preview" }), run(day(0, 14), { chat_key: 3 }, { trigger: "chat" }), run(day(0, 14), { bad_run: 1 }, { status: "failed" })];
assert.equal(runNumberView({ source: "run", key: "open_orders", label: "Open", unit: "count", better: "down", target: 5 }, withTry, tz, now).value, "9", "a try's 0 doesn't become today's number");
assert.ok(!numberChoices(withTry, [], tz, now).some((c) => ["chat_key", "bad_run"].includes(c.key ?? "")), "a chat's or a failed run's numbers aren't offered");
assert.deepEqual(countedKeys(withTry, now).map((k) => k.key).sort(), ["on_hold", "open_orders"], "the server accepts the same keys the picker offers");
assert.ok(!workRun({ trigger: "interview", status: "ok" }) && !workRun({ trigger: "setup", status: "ok" }) && workRun({ trigger: "manual", status: "ok" }));
assert.equal(resultsView({ runs: [run(day(0), null, { trigger: "interview" }), run(day(0), null, { trigger: "setup" }), run(day(0), null)], applied: [], ratings: [], tz, now }).value, "1 run", "handbook interview messages aren't runs");
assert.match((planScore({ source: "run", key: "Open-Orders", better: "up" }, { keys: [{ key: "Open-Orders", sample: 1 }], goals: [] }) as { error: string }).error, /30 days/, "a key the page can't read back is refused");
// the current pick stays on the list even past the first 12
const many = [run(day(1), Object.fromEntries([...Array(14)].map((_, i) => [`k${String(i).padStart(2, "0")}`, i])))];
assert.ok(numberChoices(many, [], tz, now, "k13").some((c) => c.key === "k13"));
assert.equal(numberChoices(many, [], tz, now).length, 12);
// a week ago means 5 to 9 days back, and only when the latest is from this week
const old = runNumberView({ source: "run", key: "x", label: "X", unit: "count", better: "up", target: null }, [run(day(25), { x: 2 }), run(day(10), { x: 3 })], tz, now);
assert.equal(old.change, null, "no 'a week ago' from readings weeks old");
assert.equal(old.word, "no target");
// the 20% band on a negative target, and its edges
assert.equal(light(-110, -100, "up"), "amber"); assert.equal(light(-130, -100, "up"), "red");
assert.equal(light(32, 40, "up"), "amber"); assert.equal(light(6, 5, "down"), "amber"); assert.equal(light(7, 5, "down"), "red");
// a paused goal still shows, without a light
const pg = goalNumberView({ source: "goal", goalId: gid, label: "Orders" }, { title: "Orders", target: 300, unit: "count", paused: true }, [{ day: "2026-12-07", value: 212, status: "paused" }], tz, now);
assert.ok(pg.value === "212" && pg.light === null && pg.word === "Paused · target 300");
// a busier agent's cost says it is counted from its newest runs
assert.match(costView(costRuns, { budget: 0.5, claude: false, tz, now, capped: true }).line, /newest runs only/);
// the 1st of the month: one bar so far, nothing from last month
const first = Date.parse("2026-12-01T15:00:00Z");
const c1 = costView([run("2026-12-01T14:00:00Z", null, { costUsd: 0.2 }), run("2026-11-30T20:00:00Z", null, { costUsd: 5 })], { budget: 1, claude: false, tz, now: first });
assert.ok(c1.value === "$0.20" && c1.chart!.view.cols[0].parts[0].v === 0.2 && c1.chart!.view.cols[1].kind === "blank");
assert.equal((readScore({ source: "run", key: "open_orders", label: "A", target: "nope" }) as { target: unknown }).target, null, "a target that isn't a number reads as none");

// ---- wiring
const acts = read("dashboard/actions.ts"), fn = acts.slice(acts.indexOf("export async function setAgentNumber"));
assert.match(fn, /^export async function setAgentNumber\(agentId: string, input: ScoreInput \| null\): Promise<ActionResult> \{\n  const \{ me, no \} = await asRole\("owner"\); if \(no\) return no;/, "only the owner picks its number, role checked first");
assert.match(fn.slice(0, 2500), /planScore\(/, "the pick is checked in code on the server");
assert.match(fn.slice(0, 2500), /audit\(me, "set_agent_number"/, "logged on Audit");
const fnBody = fn.slice(0, fn.indexOf("\n}\n"));
assert.ok(!/gateway|trust_levels|agent_defs|setLevel|update\(\{(?! score \})/.test(fnBody), "picking a number writes only agents.score: never what it may do");
assert.match(fnBody, /countedKeys\(rows/, "the server checks the pick against the same keys the picker offers");
const page = read("app/(room)/agents/[id]/page.tsx"), ui = read("dashboard/components/agentPage.tsx"), loader = read("dashboard/agentPage.ts");
assert.match(page, /number: me\.role === "owner" \? setAgentNumber\.bind\(null, id\) : null/, "the picker is the owner's");
assert.match(page, /tab=\{readTab\(sp\.tab\)\}/, "?tab=score opens the Scoreboard");
assert.match(loader, /score: scoreboard\(\{/, "worked out on the server from the one read round");
assert.ok(!/spentToday|weekCounts|\btiles\(/.test(loader + ui + read("dashboard/agent-page-rules.ts")), "the old tiles went with slice 1");
const sbUi = read("dashboard/components/agentScoreboard.tsx");
assert.ok(!/router\.refresh\(|db\(\)/.test(ui + sbUi), "no refresh after the pick, no database from the page");
assert.match(ui, /role="tablist"[^\n]*\n\s*<button[^\n]*>How it works<\/button>\n\s*<button[^\n]*>Desk<\/button>\n\s*<button[^\n]*>Skills<\/button>\n\s*<button[^\n]*>Scoreboard<\/button>/, "four tabs: How it works, Desk (agent desk slice 1), Skills (skills library slice 1), then Scoreboard");
assert.match(read("app/globals.css"), /\.apg-cols\[hidden\] \{ display: none; \}/, "How it works really hides on the Scoreboard tab (its display rule beats the hidden attribute)");
assert.match(sbUi, /useState<Better \| null>\(cur\?\.source === "run" \? cur\.better : null\)/, "which way is better is asked, never guessed");
assert.match(loader, /standingsOf\(types\.map/, "the trust ladder line comes from core/trust.ts itself");
assert.match(loader, /filter\(\(r\) => Date\.parse\(String\(r\.started_at\)\) >= from30\)/, "the budget's last 30 days stay 30 days");
assert.match(read("supabase/migrations/20270128090000_agent_score.sql"), /add column if not exists score jsonb/);
assert.ok(read("package.json").includes('"check:scoreboard"'));

// ---- slice 2: the Scoreboard card
const base: BoardInput = {
  id: "sam", name: "Sam", role: "Orders clerk", hue: "#E0752F", dept: "Orders and stock", onDuty: true, claude: false, budget: 1, holdsWrites: true,
  picked: { source: "run", key: "open_orders", label: "Orders waiting to ship", unit: "count", better: "down", target: 5 },
  runs: [run(day(0, 13), { open_orders: 9 }), run(day(1), { open_orders: 6 }, { costUsd: 0.1 }), run(day(2), null, { status: "failed", costUsd: 0.02 })],
  goal: null, readings: [], decided: [{ status: "approved", at: day(1) }, { status: "approved", at: day(2) }, { status: "edited", at: day(3) }],
  applied: [{ label: "Mark shipped", at: day(1) }], ratings: [], tz, now,
};
const sam = boardRow(base);
assert.equal(sam.initial, "S");
assert.equal(sam.job, "Orders clerk · Orders and stock");
assert.equal(sam.light, "red");
assert.equal(sam.value, "9");
assert.equal(sam.what, "orders waiting to ship", "the label reads on after the value");
assert.equal(sam.sub, runNumberView(base.picked as Extract<BoardInput["picked"], { source: "run" }>, base.runs, tz, now).word, "the same words as the agent page's tile");
assert.equal(sam.cost, "$0.20");
assert.equal(sam.costSub, "$0.07 a run", "per run, without the tile's budget part");
assert.equal(sam.appr, "2 of 3 as-is");
assert.equal(sam.apprSub, "1 edited");
assert.equal(sam.res, "2 runs");
assert.equal(sam.resSub, "1 done · 1 failed");
const ivy = boardRow({ ...base, id: "ivy", name: "ivy", claude: true, holdsWrites: false, decided: [], applied: [] });
assert.equal(ivy.initial, "I");
assert.equal(ivy.job, "Orders clerk · runs in Claude");
assert.equal(ivy.cost, "Claude plan");
assert.equal(ivy.costSub, "3 runs this month");
assert.deepEqual([ivy.appr, ivy.apprSub], ["No approvals", "Reads only"]);
assert.equal(boardRow({ ...base, decided: [] }).apprSub, "Nothing decided in 30 days", "it holds writes but nothing was decided");
assert.equal(boardRow({ ...base, decided: [{ status: "approved", at: day(1) }] }).apprSub, "None edited");
assert.equal(boardRow({ ...base, decided: [{ status: "rejected", at: day(1) }, { status: "edited", at: day(2) }] }).apprSub, "1 edited, 1 turned down");
assert.equal(boardRow({ ...base, runs: [] }).costSub, "No runs yet");
const unpicked = boardRow({ ...base, picked: null });
assert.deepEqual([unpicked.value, unpicked.what, unpicked.sub, unpicked.light], [null, "No number yet", "Not picked yet", null], "no number picked yet");
const quiet = boardRow({ ...base, runs: [run(day(40), { open_orders: 3 })] });
assert.equal(quiet.value, null, "nothing counted in 30 days shows no value");
const noTarget = boardRow({ ...base, picked: { ...base.picked, target: null } as BoardInput["picked"] });
assert.equal(noTarget.light, null);
const goal = boardRow({ ...base, picked: { source: "goal", goalId: gid, label: "Months of runway" }, goal: { title: "Runway", target: 6, unit: "count", paused: false }, readings: [{ day: "2026-12-06", value: 7, status: "on_track" }] });
assert.equal(goal.light, "green");
assert.equal(boardRow({ ...base, picked: { source: "goal", goalId: gid, label: "Runway" }, goal: { title: "Runway", target: 6, unit: "count", paused: true }, readings: [{ day: "2026-12-06", value: 7, status: "behind" }] }).light, null, "a paused goal has no light");
assert.equal(boardRow({ ...base, capped: true }).costSub, "$0.07 a run · newest runs only", "past the read cap, cost says so");
assert.equal(boardRow({ ...base, capped: true, claude: true }).costSub, "3 runs this month");
const unread = boardRow({ ...base, picked: { source: "goal", goalId: gid, label: "Runway" }, goal: null, goalUnread: true });
assert.deepEqual([unread.value, unread.sub, unread.light], [null, "Its goal can’t be read right now", null], "goals that can't be read never read as a closed goal");
assert.equal(boardRow({ ...base, picked: { source: "goal", goalId: gid, label: "Runway" }, goal: null }).sub, "Its goal was closed. Pick another number.");
assert.equal(lowerFirst("Orders waiting"), "orders waiting");
assert.equal(lowerFirst("SEO pages"), "SEO pages", "capitals that mean something stay");
assert.equal(lowerFirst("A"), "A");

// order: behind, close, no target, on track; a value before none; then by name; off duty last
const row = (id: string, light: ScoreRow["light"], o: Partial<ScoreRow> = {}): ScoreRow => ({ ...sam, id, name: id, light, value: "1", ...o });
const order = sortRows([row("g", "green"), row("n", null), row("a2", "amber"), row("r", "red"), row("a1", "amber"), row("x", null, { value: null }), row("off", "red", { onDuty: false })]).map((r) => r.id);
assert.deepEqual(order, ["r", "a1", "a2", "n", "x", "g", "off"]);
const co = companyRows([row("g", "green"), row("off", "red", { onDuty: false }), row("r", "red")]);
assert.deepEqual(co.map((r) => r.id), ["r", "g"], "Company shows a row per agent on duty, and only those");
assert.deepEqual(boardCounts([row("r", "red"), row("a", "amber"), row("g", "green"), row("g2", "green"), row("n", null)]), { behind: 1, close: 1, onTrack: 2 });
assert.deepEqual(boardCounts([]), { behind: 0, close: 0, onTrack: 0 });

// wiring: one round for every agent, streamed, rows open the Scoreboard tab, the old Overview parts gone
const sbLoad = read("core/scoreboard.ts"), card = read("dashboard/components/scoreboardCard.tsx"), home = read("app/(room)/page.tsx"), deptPage = read("app/(room)/dept/[id]/page.tsx");
assert.match(sbLoad, /^import "server-only";/);
assert.match(sbLoad, /from\("agent_runs"\)[^\n]*\.in\("agent_id", \[\.\.\.list\]\)/, "one runs query for every agent, never one per agent");
assert.match(sbLoad, /return \{ rows, capped: true \}/, "past the cap, it says so");
assert.match(sbLoad, /if \(decided\.error \|\| reacted\.error \|\| applied\.error\) throw/, "a failed count read says can't be read, never none");
for (const t of ["decided_at", "created_at", "executed_at"]) assert.match(sbLoad, new RegExp(`order\\("${t}", \\{ ascending: false \\}\\)\\.limit\\(BOARD_PAGE\\)`), `${t}: the newest rows when capped, not any`);
assert.ok(!/callMcpTool|integrations\/|fetch\(/.test(sbLoad), "saved rows only");
assert.match(card, /href=\{scoreHref\(r\.id\)\}/, "a row opens the agent's Scoreboard tab");
assert.match(read("dashboard/agent-page-rules.ts"), /scoreHref = \(agentId: string\): string => `\/agents\/\$\{encodeURIComponent\(agentId\)\}\?tab=score`/);
assert.ok(!/"use client"|useState|db\(\)/.test(card), "the card only draws, on the server");
assert.match(home, /companyRows\(rows\)/, "Company: on-duty agents, behind first");
assert.match(home, /f\.crew\.filter\(\(a\) => f\.agents\[a\.id\]\?\.enabled\)/);
assert.match(deptPage, /<ScoreboardCard rows=\{sortRows\(rows\)\} empty=/, "a department: all of its agents, each with its stage chip (hire, train and retire slice 3)");
assert.match(card, /r\.chip && <span className=\{`lf-chip \$\{r\.chip\.tone\}`\}>/, "the stage chip replaced the off-duty chip");
const co2 = read("dashboard/components/companyOverview.tsx");
assert.ok(co2.indexOf("{inbox}") > 0 && co2.indexOf("{inbox}") < co2.indexOf("{board}") && co2.indexOf("{board}") < co2.indexOf("ov-top"), "the card sits right under the Inbox strip (inbox slice 1), before the report");
assert.ok(!/Runs per day by department|co-ov-depts|CoDept|CoStack/.test(co2 + home), "runs per day by department and the department cards are gone");
assert.ok(!/SpendChart|spendRows|OvSpend/.test(read("dashboard/components/overview.tsx") + deptPage + read("dashboard/components/widgetGrid.tsx") + read("dashboard/overview-rules.ts")), "AI spend by agent is gone");
assert.ok(!/\.co-ov-dcard|\.co-stack|\.ov-spend|\.ov-track/.test(read("app/globals.css")), "its styles went with it");
const ov = read("dashboard/components/overview.tsx");
assert.ok(ov.indexOf("<Needs d={d} />") < ov.indexOf("{board}") && ov.indexOf("{board}") < ov.indexOf('className="ov-top"'), "the department card sits under What needs you too");

// ---- slice 3: a pack's number, an export's number, and OPERATOR's MCP line
{
  const line = scoreLine({ id: "a", name: "Ada", initial: "A", hue: "#000", job: "Orders clerk", onDuty: true, claude: false, light: "red", value: "9", what: "orders waiting to ship", sub: "Behind · target 5 or fewer", cost: "$0.42", costSub: "$0.03 a run", appr: "4 of 5 as-is", apprSub: "1 edited", res: "12 runs", resSub: "All finished", chip: null, ask: null, ready: false, hint: null });
  assert.deepEqual(line, { number: "9 orders waiting to ship", light: "behind", how: "Behind · target 5 or fewer", counted_from: "its runs' tool results, counted in code", cost_this_month: "$0.42 ($0.03 a run)", approvals: "4 of 5 as-is (1 edited)", results: "12 runs (All finished)" });
  assert.equal(scoreLine({ ...({} as ScoreRow), value: null, what: "No number yet", light: null, sub: "Not picked yet", cost: "$0", costSub: "No runs yet", appr: "No approvals", apprSub: "Reads only", res: "0", resSub: "" }).number, "No number yet");
  assert.match(SCORE_NOTE, /Only a person picks or changes an agent's number/);
  // an agent that runs in Claude: its number is the session's own report, and the line says so
  assert.equal(scoreLine({ ...({} as ScoreRow), claude: true, value: "0", what: "orders waiting", light: "green" }).counted_from, "what its Claude session reported");
  // saved under slice 1's old reading (a _pct key as a share): read back as the percent it is
  assert.deepEqual(readScore({ source: "run", key: "open_rate_pct", label: "Open rate", unit: "pct", better: "up", target: 0.4 }), { source: "run", key: "open_rate_pct", label: "Open rate", unit: "rate", better: "up", target: 40 });
  // labels hold no link of any kind
  for (const bad of ["see //evil.example", "[Open](x)", "<b>x</b>", "www.x.example"]) assert.ok(packNumber({ key: "to_ship", label: bad, better: "down" }).problems.length, `refused: ${bad}`);
  assert.match(SCORE_NOTE, /never changes what an agent may do/);
  assert.equal(toPackNumber({ source: "run", key: "to_ship", label: "Orders waiting", unit: "count", better: "down", target: null })?.target, undefined, "no target, none written");
  assert.equal(toPackNumber({ source: "run", key: "finished", label: "Done", unit: "count", better: "up", target: null }), undefined, "a bookkeeping key never leaves");
  // what a pack installs reads back as the same number the page shows
  const p = packNumber({ key: "open_rate_pct", label: "Open rate (%)", unit: "rate", better: "up", target: 30 });
  assert.deepEqual(readScore(p.score), p.score);
  assert.deepEqual(packNumber({ key: "to_ship", label: "x".repeat(41), better: "down" }).problems, ["number.label must be a name of at most 40 characters, with no links"]);
}

// ---- hire, train and retire slice 3: "its number has been red for 30 days", worked out in code
{
  const D = 864e5, now = Date.parse("2026-12-31T12:00:00Z");
  const pick = { source: "run" as const, key: "to_ship", label: "Orders waiting", unit: "count" as const, better: "down" as const, target: 5 };
  const r = (daysAgo: number, v: number, trigger = "schedule"): RunRow => ({ at: new Date(now - daysAgo * D).toISOString(), trigger, status: "ok", costUsd: 0, metrics: { to_ship: v } });
  assert.ok(numberRed30(pick, [r(28, 9), r(10, 12), r(1, 20)], null, [], now), "red at every point for 30 days");
  assert.ok(!numberRed30(pick, [r(28, 9), r(10, 5), r(1, 20)], null, [], now), "one green point breaks it");
  assert.ok(!numberRed30(pick, [r(28, 9), r(10, 6), r(1, 20)], null, [], now), "an amber point breaks it");
  assert.ok(!numberRed30(pick, [r(10, 9), r(1, 20)], null, [], now), "needs a point from about 30 days ago");
  assert.ok(!numberRed30(pick, [r(28, 9, "preview"), r(10, 12), r(1, 20)], null, [], now), "previews aren't counted");
  assert.ok(!numberRed30({ ...pick, target: null }, [r(28, 9), r(1, 20)], null, [], now), "no target, no light");
  assert.ok(!numberRed30(null, [r(28, 9)], null, [], now), "no number picked");
  const g = { source: "goal" as const, goalId: "g1", label: "Revenue" };
  const day = (daysAgo: number) => new Date(now - daysAgo * D).toISOString().slice(0, 10);
  assert.ok(numberRed30(g, [], { target: 100 }, [{ day: day(27), status: "missed" }, { day: day(2), status: "missed" }], now));
  assert.ok(!numberRed30(g, [], { target: 100 }, [{ day: day(27), status: "missed" }, { day: day(2), status: "behind" }], now));
  assert.ok(!numberRed30(g, [], { target: 100, paused: true }, [{ day: day(27), status: "missed" }], now), "a paused goal");
  assert.ok(!numberRed30(g, [], null, [{ day: day(27), status: "missed" }], now));
}

console.log("check:scoreboard ok");
