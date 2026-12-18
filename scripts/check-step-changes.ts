// What each job step changed (changes list, decided 2026-12-17): cards as they stand, the safety check's refusals kept as
// Not made, the run header's line, and the wiring (refusals recorded with labels, kept beside the cards but never counted
// as cards, read on the job page, left out of recaps). No database, no network.
// Run: npm run check:step-changes
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CHANGE_CAPS, CHANGE_STATUS, NOT_MADE, NOT_STAGED, changeCounts, changesLine, changesOf, notMadeOf, type CardFacts } from "../core/step-changes-rules";

const read = (p: string) => readFileSync(p, "utf8");
const card = (id: string, status: string, title = `Card ${id}`, extra: Partial<CardFacts> = {}): CardFacts => ({ id, status, title, fields: [{ label: "Description", before: "Old.", after: "New." }], decidedAt: "2026-12-17T21:11:00Z", executedAt: status === "applied" ? "2026-12-17T21:11:20Z" : null, ...extra });

// every status the table allows has words (20261225090000_trust_levels.sql)
for (const st of ["proposed", "approved", "executing", "applied", "partial", "failed", "rejected", "expired", "refused", "sent_back", "scheduled", "cancelled"]) assert.ok(CHANGE_STATUS[st], `${st} has words`);

// the Dec 17 SEO run: 5 live, 1 rejected, 2 refused by the safety check before a card was made
const rows = changesOf(
  [card("a", "rejected", "Dayglow: new description"), ...["b", "c", "d", "e", "f"].map((id) => card(id, "applied"))],
  [{ title: "Chilled Espresso Pump", why: "3.95 isn't in the product's data" }, { title: "Iced Coffee Cups", why: "6.50 isn't in the product's data" }, { title: "Chilled Espresso Pump", why: "again" }],
);
assert.equal(rows.length, 8, "a repeated Not made shows once");
assert.deepEqual(rows.map((r) => r.tone), ["notmade", "notmade", "live", "live", "live", "live", "live", "no"], "trouble first, then live, then not used");
assert.equal(rows[0].words, NOT_MADE); assert.match(rows[0].what, /^Refused: 3\.95/);
assert.equal(rows[2].at, "2026-12-17T21:11:20Z", "live shows when it went out");
assert.equal(rows[2].what, "Description", "a card's row names the fields it changes");
assert.equal(rows[7].words, "Rejected"); assert.equal(rows[7].id, undefined, "only a waiting card links to itself");
const c = changeCounts(rows);
assert.deepEqual(c, { live: 5, waiting: 0, no: 1, bad: 0, notmade: 2 });
const sum = changesLine(c)!;
assert.equal(sum.line, "This run made 5 changes that are live");
assert.deepEqual(sum.chips.map((x) => x.label), ["5 live", "1 not used", "2 not made"]);
assert.equal(changesLine(changeCounts([])), null, "no cards, no line");
assert.match(changesLine({ live: 0, waiting: 2, no: 0, bad: 0, notmade: 0 })!.line, /Nothing is live yet: 2 cards wait on you/);
const waiting = changesOf([card("w", "proposed")], []);
assert.equal(waiting[0].id, "w"); assert.equal(waiting[0].at, null);
const failed = changesOf([card("x", "failed", "X", { reason: "Shopify said the product changed since" })], []);
assert.equal(failed[0].what, "Shopify said the product changed since", "a card that didn't go through says why");
assert.ok(changesOf([card("l", "applied", "t".repeat(500))], [])[0].title.length <= CHANGE_CAPS.title, "titles are cut in code");

// Not made: the runner's "Not staged" refusals of action tools, with the pick's label, never the per-run limits
const calls = [
  { tool: "shopify_copy", input: { product: "Chilled Espresso Pump", description: "…" }, output: `${NOT_STAGED}the number 3.95 isn't in the product's data`, ok: false },
  { tool: "shopify_copy", input: { product: "{\"step\":1,\"pick\":\"pc4\"}" }, output: `${NOT_STAGED}product: step 1 has no row pc4`, ok: false },
  { tool: "shopify_copy", input: { product: "Brazil" }, output: `${NOT_STAGED}this run already staged 10 proposals, the most one run may`, ok: false },
  { tool: "shopify_copy", input: { product: "Brazil" }, output: `${NOT_STAGED}an earlier batch of this step already staged a card for this (Brazil); stage only the ones still left`, ok: false },
  { tool: "shopify_copy", input: { product: "Guji" }, output: "Staged for approval: Guji", ok: true },
  { tool: "product_facts", input: {}, output: `${NOT_STAGED}x`, ok: false },
];
const nm = notMadeOf(calls, (t) => t === "shopify_copy", () => "Rewrite product copy");
assert.deepEqual(nm.map((n) => n.title), ["Chilled Espresso Pump", "Rewrite product copy"], "a pick code never shows as a title; limits and other tools are left out");

// wiring
const runner = read("core/runner.ts");
assert.match(runner, /refuse\(staged\.problem, shown\)/, "a stage refusal keeps the pick's label");
const jm = read("core/jobmaps.ts");
assert.match(jm, /\.filter\(\(p\) => !p\.refused\)/, "refused proposals never count as earlier batches' cards");
assert.match(jm, /notMadeOf\(r\.steps/, "the step keeps what the safety check refused");
assert.match(read("core/recap-rules.ts"), /filter\(\(pv\) => !pv\.refused\)/, "a recap leaves them out");
const page = read("app/(room)/jobs/[id]/page.tsx");
assert.match(page, /stepChanges\(/, "the job page reads them in its one round");
assert.match(page, /changes=\{changes\}/);
const ui = read("dashboard/components/jobs.tsx");
assert.match(ui, /<StepChanges rows=/); assert.match(ui, /jb-changed/);
assert.match(read("core/step-changes.ts"), /^import "server-only";/);
assert.ok(!read("core/step-changes-rules.ts").includes("import "), "the rules import nothing");
for (const p of ["core/gateway/index.ts", "integrations/mcp.ts"]) {
  try { assert.ok(!/step-changes/.test(read(p)), `${p} never reads the changes list`); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
}

console.log("check:step-changes ok");
