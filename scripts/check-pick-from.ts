// Pick steps with real options (decided 2026-12-15, mockup "pick steps with real options"): a "You decide" pick may take its
// choices from an earlier step that writes words (`from`), worked out in code from that step's saved output when the run
// gets there (choicesOf, pickChoices), never from a request; the answer is checked against those; nothing to pick from
// blocks the step in plain words; the model step it reads is told to write one choice a line; drafts (job chat, draft_job)
// turn stand-in choices like "Idea 1" into `from`; the library job uses it; the screens draw one row per choice, then
// Use this one; Telegram lists the choices as cleaned words.
// Run: npm run check:pick-from
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PICK_FROM, PICK_NONE, blockOf, choicesOf, givesWords, outWords, pickChoices, readAnswer, readMap, stepPrompt, type Catalog, type JobStep, type ModelStep, type YouStep } from "../core/jobmap-rules";
import { PLACEHOLDER, cleanDraft } from "../core/job-draft-rules";
import { cardText } from "../core/channel-rules";
import { LIBRARY } from "../core/job-library";
import { TOOL_LIST } from "../core/tools/catalog";
import { MODEL_LIST } from "../integrations/models";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const SONNET = "claude-sonnet-5-5";
const cat: Catalog = { tools: Object.fromEntries(TOOL_LIST.filter((t) => t.group !== "desk").map((t) => [t.id, { kind: t.kind === "action" && t.agents !== "granted" ? "action_fixed" : t.kind, label: t.label }])), models: new Set(MODEL_LIST.map((m) => m.id)) };

// choicesOf: bullets or numbers first (a heading line isn't a choice), else every line; marks off, repeats out, capped
assert.deepEqual(choicesOf("Three ideas:\n- Guji: berry notes\n- Decaf: people asked\n2. Brew guide\n"), ["Guji: berry notes", "Decaf: people asked", "Brew guide"]);
assert.deepEqual(choicesOf("1) One\n2) Two\n3) Two"), ["One", "Two"]);
assert.deepEqual(choicesOf("Alpha\n\nBeta\n  Gamma  "), ["Alpha", "Beta", "Gamma"]);
assert.deepEqual(choicesOf("- **Bold** idea"), ["Bold idea"]);
assert.deepEqual(choicesOf(null), []);
assert.deepEqual(choicesOf("DONE\n- a\n- b"), ["a", "b"]);
assert.equal(choicesOf(Array.from({ length: 20 }, (_, i) => `- ${i}`).join("\n")).length, PICK_FROM.choices);
assert.equal(choicesOf(`- ${"x".repeat(900)}`)[0].length, PICK_FROM.chars);

// readMap: a pick with from needs no typed choices, waits on the step, and only names an earlier step that writes words
const steps = [
  { key: "ideas", title: "Suggest what to feature", kind: "model", model: SONNET, instructions: "Three ideas.", tools: [], shape: "list", doneWhen: "Three ideas" },
  { key: "pick", title: "Pick one", kind: "you", ask: "pick", from: "ideas", options: ["Idea 1"] },
  { key: "write", title: "Write it", kind: "model", model: SONNET, instructions: "Write.", tools: [], waitsOn: ["pick"], doneWhen: "Written" },
];
const ok = readMap({ title: "Weekly email", budgetUsd: 2, steps }, cat);
assert.deepEqual(ok.problems, []);
const pick = ok.map.steps[1] as YouStep;
assert.equal(pick.from, "ideas");
assert.deepEqual(pick.options, [], "typed choices are dropped once the pick reads an earlier step");
assert.ok(pick.waitsOn.includes("ideas"), "the pick waits on the step it picks from");
assert.equal(outWords(pick, {}), "The choice you pick, in full");
assert.match(readMap({ title: "x", budgetUsd: 2, steps: [steps[1]] }, cat).problems.join(" "), /earlier step whose lines/);
assert.match(readMap({ title: "x", budgetUsd: 2, steps: [{ key: "n", title: "A number", kind: "you", ask: "number" }, { ...steps[1], from: "n" }] }, cat).problems.join(" "), /earlier step whose lines/, "a number isn't words to pick from");
assert.match(readMap({ title: "x", budgetUsd: 2, steps: [{ key: "p", title: "Pick", kind: "you", ask: "pick", options: ["Yes"] }] }, cat).problems.join(" "), /at least 2 choices/, "typed choices still need 2");
assert.ok(givesWords({ kind: "you", ask: "text" } as JobStep) && !givesWords({ kind: "code" } as JobStep));

// pickChoices + readAnswer: choices come only from the run's own saved rows; an answer outside them is refused
const rows = [{ key: "ideas", state: "done", output: "- Guji\n- Decaf\n- Brew guide" }];
assert.deepEqual(pickChoices(pick, rows), ["Guji", "Decaf", "Brew guide"]);
assert.deepEqual(pickChoices(pick, [{ key: "ideas", state: "doing", output: "- a\n- b" }]), [], "only a done step offers choices");
assert.deepEqual(readAnswer(pick, "Decaf", pickChoices(pick, rows)), { output: "Decaf", value: null });
assert.equal(readAnswer(pick, "Idea 1", pickChoices(pick, rows)), "Pick one of the choices.");
assert.equal(readAnswer(pick, "Something I made up", pickChoices(pick, rows)), "Pick one of the choices.");
const typed: YouStep = { key: "d", title: "Decide", kind: "you", ask: "pick", options: ["Yes", "No"], unit: "", goesIn: "", comesOut: "", doneWhen: "", waitsOn: [] };
assert.deepEqual(pickChoices(typed, []), ["Yes", "No"]);
assert.deepEqual(readAnswer(typed, "Yes"), { output: "Yes", value: null });

// nothing to pick from: a plain block that points at the map
const b = blockOf(`${PICK_NONE} 1`, "you");
assert.equal(b.fix, "edit");
assert.match(b.what, /Step 1 handed on no lines/);

// the step it picks from is told to write one choice a line; others aren't
const model = ok.map.steps[0] as ModelStep;
const base = { job: "Weekly email", step: model, n: 1, of: 3, today: "Monday", inputs: [], practice: false };
assert.match(stepPrompt({ ...base, feedsPick: true }), /owner picks one of what you hand on/);
assert.doesNotMatch(stepPrompt(base), /owner picks one/);

// the run: advance blocks with PICK_NONE, the answer and the Inbox use pickChoices, the model prompt knows it feeds a pick
const jm = read("core/jobmaps.ts");
assert.match(jm, /PICK_NONE/);
assert.match(jm, /readAnswer\(s, raw, pickChoices\(s, got\.rows\)\)/, "the answer is checked against the run's own choices");
assert.match(jm, /options: s\.kind === "you" \? pickChoices\(/, "the Inbox gets the real choices");
assert.match(jm, /feedsPick: run\.steps\.some\(/);

// drafts: from kept when it names an earlier model step; stand-ins become from; typed yes/no stays; never a later step
const draft = (you: Record<string, unknown>) => cleanDraft({ title: "Weekly email", steps: [steps[0], { key: "pick", title: "Pick one", kind: "you", waitsOn: ["ideas"], ...you }] }, cat, null, SONNET);
const named = draft({ ask: "pick", from: "ideas" });
assert.deepEqual(named.problems, []);
assert.equal((named.map.steps[1] as YouStep).from, "ideas");
const stand = draft({ ask: "pick", options: ["Idea 1", "Idea 2", "Idea 3"] });
assert.equal((stand.map.steps[1] as YouStep).from, "ideas", "stand-in choices become the step's real lines");
assert.deepEqual((stand.map.steps[1] as YouStep).options, []);
const yn = draft({ ask: "pick", options: ["Send it", "Hold it"] });
assert.equal((yn.map.steps[1] as YouStep).from, undefined);
assert.deepEqual((yn.map.steps[1] as YouStep).options, ["Send it", "Hold it"]);
assert.equal((draft({ ask: "pick", from: "nope", options: ["A", "B"] }).map.steps[1] as YouStep).from, undefined, "an unknown from is dropped");
for (const w of ["Idea 1", "Option B", "concept #2", "Draft 3"]) assert.ok(PLACEHOLDER.test(w), w);
for (const w of ["Yes", "Leave them as they are", "Ideas are good"]) assert.ok(!PLACEHOLDER.test(w), w);
assert.match(read("core/job-chat-rules.ts"), /"from": "short_key"/, "job chat is shown how to write a pick from a step");
assert.match(read("core/job-chat-rules.ts"), /Never write stand-ins like/);
assert.match(read("core/operator-mcp-rules.ts"), /\\"pick\\" with \\"from\\"/, "draft_job says how to write one");

// no library job offers stand-in choices
for (const j of LIBRARY) for (const s of j.steps as Record<string, unknown>[]) if (s.kind === "you" && s.ask === "pick" && !s.from) assert.ok(!(s.options as string[]).every((o) => PLACEHOLDER.test(o)), `${j.id}: ${String(s.key)} has stand-in choices`);
const weekly = LIBRARY.find((j) => j.id === "weekly_email")!;
assert.equal((weekly.steps.find((s) => s.key === "pick_idea") as { from?: string }).from, "ideas");
assert.deepEqual(readMap({ title: weekly.title, budgetUsd: weekly.budgetUsd, steps: weekly.steps }, cat).problems.filter((p) => /Step 2/.test(p)), []);

// screens: rows then Use this one; the editor's switch; the job page and Inbox pass the real choices
const client = read("dashboard/components/jobsClient.tsx");
assert.match(client, /className=\{`jb-choice\$\{picked === i/);
assert.match(client, /Use this one/);
assert.match(client, /From an earlier step/);
assert.match(client, /Typed here/);
assert.doesNotMatch(client, /onClick=\{\(\) => send\(o\)\}/, "a choice is never sent on the first tap");
assert.match(read("dashboard/components/jobs.tsx"), /options=\{pickChoices\(s, steps\)\}/);
assert.match(read("dashboard/components/inbox.tsx"), /from=\{st\.from/);
const css = read("app/globals.css");
assert.match(css, /\.jb-choice \{[^}]*min-height: 44px/, "a choice is at least 44px to tap");
assert.match(css, /\.jb-choice \{[^}]*overflow-wrap: anywhere/, "a long choice wraps on a phone");

// Telegram lists a pick's choices, cleaned like an agent's words
const t = cardText({ key: "step:1", kind: "step", who: "Weekly email", dept: null, title: "Pick one", options: ["Guji: see https://x.test", "Decaf"], createdAt: 0, expiresAt: null, open: "/jobs" }, 0);
assert.match(t, /Pick one:\n· Guji/);
assert.doesNotMatch(t, /https?:/);

console.log("check:pick-from ok");
