// The thinking model (docs/thinking-model.md, decided 2026-12-21): the setting read as data (start, bad rows, efforts); the
// order OPERATOR's own thinking tries ready models in (the pick first only when its maker has a key, else OPERATOR's order);
// a use over its cap falls back to the cheapest of the same maker that fits and names the pick; cost per reply worked out in
// code; labels and the save check; and the wiring: the job chat, Ask about this run, the coordinator, the Handbook
// interview and new model steps all start from it, the rules file pure, the row in policies through db().
// Run: npm run check:thinking
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  EFFORTS, THINKING_KEY, THINKING_START, answeredBy, capPick, centsWords, effortOf, isEffort, readThinking, replyCents, shortLabel, thinkingModel,
  thinkingOrder, thinkingProblem,
} from "../core/thinking-rules";
import { thinkingPill } from "../dashboard/thinking-view";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const M = 1e-6;
const LIST = [
  { id: "opus", provider: "anthropic", in: 4 * M, out: 20 * M },
  { id: "sonnet", provider: "anthropic", in: 2 * M, out: 10 * M },
  { id: "haiku", provider: "anthropic", in: 0.1 * M, out: 0.5 * M },
  { id: "gpt", provider: "openai", in: 2 * M, out: 10 * M },
  { id: "lite", provider: "google", in: 0.25 * M, out: 1.5 * M },
];
const ORDER = ["sonnet", "haiku"];

// reading the row
assert.deepEqual(readThinking(null), THINKING_START);
assert.deepEqual(readThinking("x"), THINKING_START);
assert.equal(THINKING_START.model, null);
assert.equal(THINKING_START.effort, "balanced");
assert.deepEqual(readThinking({ model: "gpt", effort: "deep", at: "2026-12-21T00:00:00Z", by: "o@x" }), { model: "gpt", effort: "deep", at: "2026-12-21T00:00:00Z", by: "o@x" });
assert.equal(readThinking({ model: 4, effort: "warp" }).model, null);
assert.equal(readThinking({ model: "", effort: "warp" }).effort, "balanced");
assert.equal(readThinking({ model: "x".repeat(81) }).model, null);
assert.equal(THINKING_KEY, "thinking");

// efforts
assert.deepEqual(EFFORTS.map((e) => [e.id, e.label, e.wire]), [["quick", "Quick", "low"], ["balanced", "Balanced", "medium"], ["deep", "Deep", "high"]]);
assert.ok(isEffort("deep") && !isEffort("max") && !isEffort(undefined));
assert.equal(effortOf("quick").wire, "low");

// the order: the pick first only while its maker has a key; else OPERATOR's order, then the rest as listed
const ready = ["opus", "sonnet", "haiku", "gpt"];
assert.deepEqual(thinkingOrder(THINKING_START, ready, ORDER), ["sonnet", "haiku", "opus", "gpt"]);
assert.deepEqual(thinkingOrder({ model: "gpt", effort: "quick" }, ready, ORDER), ["gpt", "sonnet", "haiku", "opus"]);
assert.deepEqual(thinkingOrder({ model: "lite", effort: "quick" }, ready, ORDER), ["sonnet", "haiku", "opus", "gpt"], "a pick with no key falls back");
assert.equal(thinkingModel({ model: "haiku", effort: "quick" }, ready, ORDER), "haiku");
assert.equal(thinkingModel(THINKING_START, [], ORDER), null);
assert.equal(thinkingModel(THINKING_START, ["gpt"], ORDER), "gpt", "only another maker's key: that model");

// a use's cap: the pick when it fits, else the cheapest of its maker that fits, else the cheapest that fits
const under = (max: number) => (id: string) => { const m = LIST.find((x) => x.id === id)!; return m.in * 4 + m.out <= max; };
assert.deepEqual(capPick("opus", ready, LIST, () => true), { model: "opus", fell: null });
assert.deepEqual(capPick("opus", ready, LIST, under(20 * M)), { model: "haiku", fell: "opus" }, "same maker, cheapest that fits");
assert.deepEqual(capPick("gpt", ready, LIST, under(5 * M)), { model: "haiku", fell: "gpt" }, "no model of its maker fits: cheapest that does");
assert.equal(capPick("opus", ready, LIST, () => false), null);
assert.deepEqual(capPick("lite", ready, LIST, () => true), { model: "haiku", fell: "lite" }, "a pick that isn't ready never runs");
assert.deepEqual(capPick(null, ready, LIST, () => true), { model: "haiku", fell: null });

// cost per reply, in code
assert.equal(Math.round(replyCents(LIST[1], "balanced") * 10) / 10, 2.7);
assert.ok(replyCents(LIST[1], "deep") > replyCents(LIST[1], "balanced") && replyCents(LIST[1], "balanced") > replyCents(LIST[1], "quick"));
assert.equal(centsWords(0.4), "under 1¢");
assert.equal(centsWords(2.7), "about 3¢");

// words
assert.equal(shortLabel("Claude Sonnet 5.5"), "Sonnet 5.5");
assert.equal(shortLabel("Gemini 3.1 Pro (preview)"), "Gemini 3.1 Pro");
assert.equal(shortLabel("GPT-6.2 Sol"), "GPT-6.2 Sol");
assert.equal(answeredBy("Claude Haiku 5.5", "quick", null, 2), "Answered by Claude Haiku 5.5 · Quick");
assert.equal(answeredBy("Claude Haiku 5.5", "deep", "Claude Opus 5.5", 2), "Answered by Claude Haiku 5.5 · Deep (Claude Opus 5.5 is over the 2¢ cap here)");

// the save: a listed model whose maker has a key, and a known effort
const listed = LIST.map((m) => m.id);
assert.equal(thinkingProblem("gpt", "quick", listed, ready), null);
assert.match(thinkingProblem("gpt", "warp", listed, ready) ?? "", /choices/);
assert.match(thinkingProblem("made-up", "quick", listed, ready) ?? "", /list/);
assert.match(thinkingProblem("lite", "quick", listed, ready) ?? "", /key/);

// wiring
const rules = read("core/thinking-rules.ts");
assert.ok(!/from "@\/(integrations|core\/db)/.test(rules) && !rules.includes("server-only"), "the rules stay pure");
const store = read("core/thinking.ts");
assert.ok(store.includes('db().from("policies")') && store.includes("THINKING_KEY"), "the setting is a policies row through db()");
const inputs = read("dashboard/jobmaps.ts");
assert.ok(/thinkingNow\(/.test(inputs) && inputs.includes("const models = now.order") && inputs.includes("effort: now.wire"), "draftInputs puts the thinking model first, with its effort");
assert.ok(inputs.includes("thinking: thinkingModel("), "the editor menu names the thinking model");
assert.ok(read("dashboard/components/jobsClient.tsx").includes("const firstModel = menu.thinking ??"), "a new model step starts on the thinking model");
const chat = read("core/job-chat.ts");
assert.ok(chat.includes("capPick(pick, p.models, MODEL_LIST, fitsCap)") && chat.includes('effort: p.effort ?? "low"'), "the job chat runs on the thinking model inside its cap, at its effort");
assert.ok(chat.includes("cleanDraft(reply.map, cat, allowed, pick,"), "steps the chat writes start on the thinking model");
const ask = read("core/run-ask.ts");
assert.ok(ask.includes("capPick(ready[0], ready, MODEL_LIST, fits)") && ask.includes("fell: chosen.fell"), "Ask about this run takes the thinking model inside 2¢ and keeps what it fell back from");
const coord = read("core/coordinator.ts");
assert.ok(coord.includes("!setting.model && thinking && fits(thinking)"), "the coordinator takes the thinking model when the job names none and it fits");
const interview = read("core/brand-interview.ts");
assert.ok(interview.includes("interviewModel(picked ?? base.model"), "the Handbook interview takes the picked model, floor kept");
for (const f of ["core/gateway/index.ts", "integrations/mcp.ts"]) {
  try { assert.ok(!read(f).includes("thinking-rules") && !read(f).includes("core/thinking"), `${f} never reads the thinking model`); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
}

// the switcher (slice 2): owner only, checked first, logged; on the pill of the Overview and job pages only
const act = read("dashboard/thinkingActions.ts");
assert.ok(act.startsWith('"use server"') && /thinkingSet[^]*?asRole\("owner"\)/.test(act) && act.indexOf('asRole("owner")') < act.indexOf("saveThinking("), "only an owner saves, checked first");
assert.ok(act.includes('audit(me, "thinking_model"') && !act.includes("router.refresh"), "a save is on Audit");
for (const [p, on] of [["/", true], ["/jobs", true], ["/jobs/new", true], ["/jobs/abc", true], ["/jobs/abc?run=1#rf-s2", true], ["/jobs/library", false], ["/jobs/abc/edit", false], ["/inbox", false], ["/settings", false]] as const) {
  assert.equal(thinkingPill(p), on, `pill on ${p}`);
}
const layout = read("app/(room)/layout.tsx");
assert.ok(layout.includes("<ThinkingRoot view={thinking}>") && /thinkingView\(atLeast\(m\.role, "owner"\)\)/.test(layout), "the frame reads the switcher in its one round; only owners may edit");
const pill = read("dashboard/components/phoneTitle.tsx");
assert.ok(pill.includes("thinkingPill(path") && pill.includes("<ThinkingLine />") && pill.includes("think.open()"), "the pill shows the model and opens the switcher");
assert.ok(read("dashboard/components/jobs.tsx").includes('<ThinkingChip where="head" />'), "the Overview has the chip");
assert.ok(read("dashboard/components/jobChat.tsx").includes('<ThinkingChip where="box" />'), "the job chat box has the chip");
const feed = read("dashboard/components/runFeed.tsx");
assert.ok(feed.includes("answeredBy(") && feed.includes("<ThinkingChange />"), "an answer says which model answered, with change");
const sheet = read("dashboard/components/thinking.tsx");
assert.ok(sheet.includes("useSwipeDown") && sheet.includes("useOptimistic") && !sheet.includes("router.refresh"), "the sheet swipes down on a phone and shows a pick at once");

console.log("check:thinking ok");
