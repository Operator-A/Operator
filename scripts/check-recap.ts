// Run recaps (docs/run-recaps.md, slice 1): the recap a finished job run opens on, made in code from the job's own steps.
// Checks the words (one line of a model's words, a list step's rows), the numbers (only tool numbers code copied into a
// step's run, never the run's own bookkeeping keys, and every runner key listed), card fields as before and after, a block
// for each step kind (gallery with picks, compare with the pick, changes waiting first, practice previews, list rows with
// "more", choices, folded words), the tiles cap, the headline and its fallback, a running run getting none, and the wiring:
// the job page reads the recap in its one round, the phone opens on the Recap tab, desktop shows it above the steps, and
// the gateway and integrations never read a recap.
// Run: npm run check:recap
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RECAP_CAPS, RUN_KEYS, changeFields, changeStatus, durationWords, firstLine, hasRecap, listRows, numberWords, recapOf, toolNumbers, type RecapInput } from "../core/recap-rules";
import type { JobStep } from "../core/jobmap-rules";

const read = (p: string) => readFileSync(p, "utf8");

// ---- words
assert.equal(firstLine("**Found 3 pages** that need work.\nMore here."), "Found 3 pages that need work.");
assert.equal(firstLine("\n\n- First bullet\n- second"), "First bullet");
assert.equal(firstLine("DONE\nThe real line"), "The real line", "a bare DONE line is skipped");
assert.equal(firstLine("DONE: wrote two drafts"), "wrote two drafts");
assert.equal(firstLine(null), "");
assert.ok(firstLine("x".repeat(500)).length <= RECAP_CAPS.headline);
assert.ok(firstLine("x".repeat(500)).endsWith("…"));
assert.deepEqual(listRows("Here are the pages:\n- One\n* Two\n3. Three\n\nNot a row"), ["One", "Two", "Three"]);
assert.deepEqual(listRows(""), []);

// ---- numbers
assert.equal(numberWords(9.39, "usd"), "$9.39");
assert.equal(numberWords(-1250.4, "usd"), "−$1,250");
assert.equal(numberWords(0.24, "months"), "0.2 mo");
assert.equal(numberWords(12, "days"), "12 days");
assert.equal(numberWords(NaN, "count"), "—");
assert.equal(numberWords(3.14159, "count"), "3.14");
assert.deepEqual(toolNumbers({ cash_usd: 9.39, finished: 1, tool_calls: 4, spec_version: 3, hops: 2, note: "x", bad: Infinity }), [{ key: "cash_usd", value: 9.39 }]);
assert.deepEqual(toolNumbers(null), []);
assert.deepEqual(toolNumbers([1, 2]), []);
assert.equal(durationWords("2026-12-17T10:00:00Z", "2026-12-17T10:00:20Z"), "20 s");
assert.equal(durationWords("2026-12-17T10:00:00Z", "2026-12-17T10:12:00Z"), "12 min");
assert.equal(durationWords("2026-12-17T10:00:00Z", "2026-12-17T13:00:00Z"), "3 h");
assert.equal(durationWords("2026-12-17T10:00:00Z", null), "");

// every key the runner and built runs keep about themselves is a run key, so it never shows as a tool number
const runner = read("core/runner.ts");
const metricsLine = runner.split("\n").find((l) => /^\s*metrics: \{ \.\.\.numbers/.test(l));
assert.ok(metricsLine, "core/runner.ts still writes metrics: { ...numbers, ... }");
const keys = [...metricsLine!.matchAll(/\b([a-z_]+):/g)].map((m) => m[1]).filter((k) => k !== "metrics");
assert.ok(keys.length >= 8, "found the runner's keys");
for (const k of keys) assert.ok(RUN_KEYS.has(k), `runner metric "${k}" is listed in RUN_KEYS`);
assert.match(read("core/built.ts"), /spec_version/);
assert.ok(RUN_KEYS.has("spec_version"));

// ---- cards
assert.equal(changeStatus("applied"), "applied");
assert.equal(changeStatus("partial"), "applied");
assert.equal(changeStatus("proposed"), "waiting");
assert.equal(changeStatus("sent_back"), "rejected");
assert.equal(changeStatus("refused"), "failed");
assert.equal(changeStatus("something_new"), "other");
// every agent_actions status in the migrations reads as something on a recap
const statusSql = read("supabase/migrations/20261225090000_trust_levels.sql");
const inList = statusSql.match(/status in \(([^)]*)\)/i)?.[1] ?? "";
for (const s of inList.matchAll(/'([a-z_]+)'/g)) assert.notEqual(changeStatus(s[1]), "other", `status ${s[1]} is mapped`);
assert.deepEqual(changeFields({ copy: [{ field: "Description", before: "Old words", after: "New words" }], why: "skip me" }), [{ label: "Description", before: "Old words", after: "New words" }]);
assert.deepEqual(changeFields({ category: "Software", memo: "", amount: 12 }), [{ label: "Category", before: null, after: "Software" }, { label: "Amount", before: null, after: "12" }]);
assert.deepEqual(changeFields(null), []);
assert.deepEqual(changeFields("text"), []);
assert.equal(changeFields({ a: "1", b: "2", c: "3", d: "4", e: "5", f: "6" }).length, RECAP_CAPS.fields);
assert.ok(changeFields({ body: "y".repeat(2000) })[0].after.length <= RECAP_CAPS.text);

// ---- recapOf
const base = { goesIn: "", comesOut: "", doneWhen: "", waitsOn: [] as string[] };
const map: JobStep[] = [
  { ...base, key: "find", kind: "model", title: "Find pages", model: "m1", instructions: "", tools: [], shape: "list" },
  { ...base, key: "pic", kind: "picture", title: "Make pictures", model: "img", instructions: "", size: "1024x1024", count: 2 } as JobStep,
  { ...base, key: "pick", kind: "you", title: "Pick a picture", ask: "choose", options: [], unit: "", from: "pic" },
  { ...base, key: "cmp", kind: "compare", title: "Write captions", model: "m1", modelB: "m2", instructions: "" },
  { ...base, key: "act", kind: "action", title: "Propose copy", model: "m1", instructions: "", tools: [], action: "shopify_copy" },
  { ...base, key: "num", kind: "you", title: "How many sold", ask: "number", options: [], unit: "bags" },
  { ...base, key: "write", kind: "model", title: "Write the summary", model: "m1", instructions: "", tools: [], shape: "text" },
  { ...base, key: "later", kind: "you", title: "Last check", ask: "done", options: [], unit: "" },
];
const row = (key: string, idx: number, extra: Partial<RecapInput["rows"][number]> = {}): RecapInput["rows"][number] => ({ key, idx, state: "done", output: null, value: null, previews: null, action_ids: [], agent_run_id: null, cost_usd: 0, started_at: "2026-12-17T10:00:00Z", ended_at: "2026-12-17T10:01:00Z", ...extra });
const rows = [
  row("find", 0, { output: "Found these:\n- Page one\n- Page two", agent_run_id: "r1", cost_usd: 0.02 }),
  row("pic", 1),
  row("pick", 2),
  row("cmp", 3, { value: 2, previews: [{ tool: "compare:a", title: "m1", lines: ["Caption A"] }, { tool: "compare:b", title: "m2", lines: ["Caption B"] }] }),
  row("act", 4, { action_ids: ["c1", "c2", "c3"], agent_run_id: "r2" }),
  row("num", 5, { value: 42 }),
  row("write", 6, { output: "**Two pages rewritten**, one waits on you.\n\nLong write-up follows." }),
];
const input: RecapInput = {
  map, rows, practice: false, spentUsd: 0.31, startedAt: "2026-12-17T10:00:00Z", endedAt: "2026-12-17T10:09:00Z",
  metrics: { r1: { cash_usd: 9.39, finished: 1, tool_calls: 3 }, r2: { cash_usd: 1, runway_months: 0.2, actions_staged: 3 } },
  files: { pic: [{ id: "f1", name: "a.png", kind: "picture", url: "https://x/a" }, { id: "f2", name: "b.png", kind: "picture", url: null }], pick: [{ id: "f3", name: "b.png", kind: "picture", url: null }] },
  cards: {
    c1: { title: "Page one copy", preview: { copy: [{ field: "Description", before: "old", after: "new" }] }, status: "applied" },
    c2: { title: "Page two copy", preview: { copy: [{ field: "Description", before: "old2", after: "new2" }] }, status: "proposed" },
    c3: { title: "Page three copy", preview: {}, status: "rejected" },
  },
  models: { m1: "Model One", m2: "Model Two" },
};
const rc = recapOf(input);
assert.equal(rc.headline, "Two pages rewritten, one waits on you.", "headline from the last model step's first line");
assert.deepEqual(rc.from, { n: 7, title: "Write the summary" });
assert.ok(rc.tiles.length <= RECAP_CAPS.tiles);
assert.equal(rc.tiles[0].label !== "", true);
assert.equal(rc.tiles.filter((t) => t.value === "$9.39").length, 1, "a tool number shows once, from the first step that has it");
assert.ok(!rc.tiles.some((t) => /finished|tool calls|actions staged/i.test(t.label)), "run keys never show as tiles");
const kinds = rc.blocks.map((b) => b.kind);
assert.deepEqual(kinds, ["list", "gallery", "compare", "changes", "words", "choices"]);
const list = rc.blocks.find((b) => b.kind === "list");
assert.ok(list && list.kind === "list" && list.rows.join("|") === "Page one|Page two" && list.more === 0);
const gal = rc.blocks.find((b) => b.kind === "gallery");
assert.ok(gal && gal.kind === "gallery");
assert.equal(gal.files.length, 2);
assert.equal(gal.picked, 1, "the picture the owner chose is marked");
assert.equal(gal.files.find((f) => f.name === "b.png")?.picked, true);
assert.equal(gal.files.find((f) => f.name === "b.png")?.url, null, "an expired file keeps no link");
const cmp = rc.blocks.find((b) => b.kind === "compare");
assert.ok(cmp && cmp.kind === "compare");
assert.equal(cmp.picked, "b");
assert.equal(cmp.a.label, "Model One");
assert.equal(cmp.b.text, "Caption B");
const ch = rc.blocks.find((b) => b.kind === "changes");
assert.ok(ch && ch.kind === "changes");
assert.equal(ch.items[0].status, "waiting", "what waits on the owner comes first");
assert.equal(ch.counts.applied, 1);
assert.equal(ch.counts.rejected, 1);
assert.deepEqual(ch.items.find((x) => x.title === "Page one copy")?.fields, [{ label: "Description", before: "old", after: "new" }]);
const cardTile = rc.tiles.find((t) => t.label === "Cards");
assert.ok(!cardTile || (cardTile.value === "1" && cardTile.tone === "bad"), "cards tile counts what waits on you");
const choices = rc.blocks.find((b) => b.kind === "choices");
assert.ok(choices && choices.kind === "choices");
assert.deepEqual(choices.items.map((x) => x.answer), ["1 file", "42 bags"]);
assert.equal(rc.strip.length, map.length);
assert.equal(rc.strip[7].line, "not reached");
assert.match(rc.strip[0].line, /1 min/);

// a list's rows past the cap show as "more"
const many = recapOf({ ...input, map: [map[0]], rows: [row("find", 0, { output: Array.from({ length: 20 }, (_, i) => `- Row ${i}`).join("\n") })] });
const ml = many.blocks[0];
assert.ok(ml.kind === "list" && ml.rows.length === RECAP_CAPS.rows && ml.more === 20 - RECAP_CAPS.rows);

// a practice run shows its previews, never cards
const practice = recapOf({ ...input, practice: true, map: [map[4]], rows: [row("act", 0, { action_ids: ["c1"], previews: [{ tool: "shopify_copy", title: "Would change page one", lines: ["description: new words"] }] })] });
const pb = practice.blocks[0];
assert.ok(pb.kind === "changes" && pb.practice && pb.counts.preview === 1 && pb.counts.applied === 0);
assert.deepEqual(pb.items[0].fields, [{ label: "Description", before: null, after: "new words" }]);

// no model words: code writes the headline
const bare = recapOf({ ...input, map: [map[5], map[7]], rows: [row("num", 0, { value: 3 })] });
assert.equal(bare.headline, "1 of 2 steps done.");
assert.equal(bare.from, null);
assert.ok(bare.tiles.some((t) => t.label === "Spent"));

// a running run has no recap; a stopped or done one does
assert.equal(hasRecap({ state: "running" }), false);
assert.equal(hasRecap({ state: "done" }), true);
assert.equal(hasRecap({ state: "stopped" }), true);
assert.equal(hasRecap(null), false);

// ---- wiring
const page = read("app/(room)/jobs/[id]/page.tsx");
assert.match(page, /recapReads\(got\.steps\)/, "the page reads the recap's numbers and cards");
assert.match(page, /await Promise\.all\(\[[^\n]*recapReads/, "in the page's one parallel round");
assert.match(page, /recap=\{recap\}/);
const loader = read("core/recaps.ts");
assert.match(loader, /^import "server-only";/m);
assert.match(loader, /Promise\.all/);
assert.match(loader, /db\(\)/, "reads go through db()");
const jobs = read("dashboard/components/jobs.tsx");
assert.match(jobs, /<RunRecap /);
assert.match(jobs, /JobTabs[^>]*recap=\{!!recap\}/);
assert.match(jobs, /id="steps"/, "Open the map jumps to the steps");
const tabs = read("dashboard/components/jobDesk.tsx");
assert.match(tabs, /recap \? "recap" : "run"/, "a finished run opens on its recap on phone");
const css = read("app/globals.css");
assert.match(css, /\.jb-split\[data-tab="recap"\]/);
assert.match(css, /\.rc-/);
const view = read("dashboard/components/recap.tsx");
assert.ok(!/router\.refresh\(/.test(view));
assert.ok(!/"use client"/.test(view), "the recap is a server component");

// the gateway and integrations never read a recap (lint)
const lint = read("eslint.config.mjs");
for (const p of ["**/core/recaps", "**/core/recap-rules"]) assert.ok(lint.includes(`"${p}"`), `lint keeps ${p} from the gateway and integrations`);

console.log("check:recap ok");
