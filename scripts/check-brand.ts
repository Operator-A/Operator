// The Brand book (docs/brand-book.md, slice 1): shapes and caps refuse bad drafts, drafts never reach the
// card, the card stays under its cap, opens with the facts line and is empty with nothing kept, sections open
// in order, and the wiring is as the docs say (tenant table, runner, brand_book tool, get_brand, fire note, lint).
// Slice 2: the Brand tab's cards and states, what changed between versions, Copy a prompt uses kept sections
// only, the buttons check roles (any approver drafts, only an owner keeps or discards), draft_brand only drafts.
// Pure: no database, no network. Run: npm run check:brand
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CARD_MAX, FACTS_LINE, FIRE_LINE, SECTIONS, SECTION_IDS, brandCard, brandCards, brandEditHref, brandHref, cardLinesFor, changedFields, checkSection, copyPrompt,
  draftsOf, keptOf, keptRowsOf, nextUp, nextVersion, opensFor, preview, sectionText, shapeFor, waitsOn,
  type BrandRow, type SectionId,
} from "../core/brand-rules";
import { fireNote } from "../core/routine-rules";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ---- the six sections, in StoryOS order, each with questions and a shape
assert.deepEqual(SECTIONS.map((s) => s.id), [...SECTION_IDS]);
assert.deepEqual(SECTIONS.map((s) => s.n), [1, 2, 3, 4, 5, 6]);
for (const s of SECTIONS) {
  assert.ok(s.questions.length >= 4, `${s.id} has its questions`);
  assert.ok(s.fields.length >= 1, `${s.id} has a shape`);
  for (const b of s.buildsOn) assert.ok(SECTIONS.findIndex((x) => x.id === b) < SECTIONS.findIndex((x) => x.id === s.id), `${s.id} builds only on earlier sections`);
}
assert.equal(SECTIONS.find((s) => s.id === "look")!.interview, false, "How you look is a plain form");

// ---- shapes and caps
const why = { mission: "We do X for Y so they can Z.", vision: "A world where Z is easy.", values: ["Simple wins: plain words.", "Quality without fuss."] };
const ok = checkSection("why", { ...why, extra: "dropped" });
assert.ok("fields" in ok);
if ("fields" in ok) { assert.equal(ok.fields.extra, undefined, "unknown keys are dropped"); assert.deepEqual(ok.fields.values, why.values); }
assert.match(JSON.stringify(checkSection("why", { vision: "v", values: ["a"] })), /Mission is missing/);
assert.match(JSON.stringify(checkSection("why", { ...why, mission: "m".repeat(301) })), /at most 300/);
assert.match(JSON.stringify(checkSection("why", { ...why, values: ["a", "b", "c", "d", "e", "f"] })), /at most 5/);
assert.match(JSON.stringify(checkSection("why", { ...why, values: [] })), /at least 1/);
assert.match(JSON.stringify(checkSection("why", { ...why, mission: "See https://example.com" })), /links/i, "no links in the book");
assert.match(JSON.stringify(checkSection("why", { ...why, values: ["visit www.example.com"] })), /links/i);
assert.ok("fields" in checkSection("why", { ...why, mission: "  lots   of\n spaces " }));
const squeezed = checkSection("why", { ...why, mission: "  lots   of\n spaces " });
if ("fields" in squeezed) assert.equal(squeezed.fields.mission, "lots of spaces");
// a list may come as lines of text (the Edit form)
const lines = checkSection("why", { ...why, values: "One\n\nTwo\n" });
assert.ok("fields" in lines && JSON.stringify(lines.fields.values) === JSON.stringify(["One", "Two"]));

const profile = (name: string) => ({ name, line: `${name} wants calm evenings.`, wants: "One calm hour", frustrations: "Fussy products", tone: "Warm and unhurried" });
assert.ok("fields" in checkSection("who", { profiles: [profile("A"), profile("B")] }));
assert.match(JSON.stringify(checkSection("who", { profiles: [] })), /at least 1/);
assert.match(JSON.stringify(checkSection("who", { profiles: [profile("A"), profile("B"), profile("C"), profile("D")] })), /at most 3/);
assert.match(JSON.stringify(checkSection("who", { profiles: [{ ...profile("A"), tone: "" }] })), /Profiles 1: Tone to use is missing/);
assert.match(JSON.stringify(checkSection("who", { profiles: "not a list" })), /at least 1/);

assert.ok("fields" in checkSection("story", { line: "Make the evening yours", why: "It matches their words.", options: ["Light it when you're done"] }));
assert.match(JSON.stringify(checkSection("story", { line: "x".repeat(61), why: "w" })), /at most 60/);
assert.match(JSON.stringify(checkSection("story", { line: "l", why: "w", options: Array(10).fill("o") })), /at most 9/);

const voice = { summary: "Warm, plain and a little dry.", ingredients: ["Plain words"], do: ["Short lines"], dont: ["Hype"] };
assert.ok("fields" in checkSection("voice", voice));
assert.match(JSON.stringify(checkSection("voice", { ...voice, dont: [] })), /at least 1/);

assert.ok("fields" in checkSection("topics", { lanes: [{ name: "Behind the scenes", purpose: "Show the real process." }] }));
assert.match(JSON.stringify(checkSection("topics", { lanes: [{ name: "a", purpose: "p" }, { name: "b", purpose: "p" }, { name: "c", purpose: "p" }, { name: "d", purpose: "p" }] })), /at most 3/);

const look = checkSection("look", { primary: "#b4531c", secondary: "#f2f2f4, #14141a", fonts: "Plus Jakarta Sans", assets: "Shared drive: https://drive.example.com/brand" });
assert.ok("fields" in look, "the assets line may hold a link; only the owner reads it");
if ("fields" in look) { assert.equal(look.fields.primary, "#B4531C"); assert.deepEqual(look.fields.secondary, ["#F2F2F4", "#14141A"]); }
assert.match(JSON.stringify(checkSection("look", { primary: "orange" })), /hex color/);
assert.match(JSON.stringify(checkSection("look", { fonts: "Sans", primary: "" , secondary: "#123456 #12345G" })), /hex colors/);
assert.match(JSON.stringify(checkSection("look", {})), /empty/);
assert.match(JSON.stringify(checkSection("look", { fonts: "Visit https://fonts.example.com" })), /links/i, "only the assets line may hold a link");

// ---- order: a section opens when what it builds on is kept; How you look is open any time
const none = new Set<SectionId>();
assert.equal(opensFor("why", none), true);
assert.equal(opensFor("who", none), false);
assert.equal(opensFor("look", none), true);
assert.equal(opensFor("story", new Set<SectionId>(["why", "who"])), true);
assert.deepEqual(waitsOn("voice", new Set<SectionId>(["why"])), ["Who you serve", "Your story in a line"]);

// ---- rows: only kept versions count; the newest kept wins; drafts newer than kept wait
let at = 0;
const row = (section: string, version: number, state: string, fields: unknown): BrandRow => ({ id: `r${++at}`, section, version, state, fields, source: "edit", made_by: "m", kept_at: null, created_at: `2026-12-0${at}` });
const W1 = { ...why, mission: "Old mission." };
const rows = [
  row("why", 1, "replaced", W1), row("why", 2, "kept", why), row("why", 3, "draft", { ...why, mission: "Draft mission." }),
  row("who", 1, "draft", { profiles: [profile("Drafted")] }),
  row("voice", 1, "kept", { summary: "bad: no lists" }),
  row("nope", 1, "kept", why),
];
const kept = keptOf(rows);
assert.deepEqual(Object.keys(kept), ["why"], "drafts, replaced rows, bad shapes and unknown sections never count");
assert.equal(kept.why!.mission, why.mission);
const drafts = draftsOf(rows);
assert.equal(drafts.why!.version, 3);
assert.equal(drafts.who!.version, 1);
assert.equal(draftsOf([row("why", 2, "kept", why), row("why", 1, "draft", W1)]).why, undefined, "a draft older than what's kept isn't waiting");
assert.equal(nextVersion(rows, "why"), 4);
assert.equal(nextVersion(rows, "story"), 1);

// ---- the brand card
assert.equal(brandCard({}), "", "nothing kept: no card");
assert.equal(brandCard(keptOf([row("who", 1, "draft", { profiles: [profile("Only a draft")] })])), "", "a draft never reaches the card");
const full = {
  why: { ...why }, who: { profiles: [profile("The Weeknight Restorer"), profile("The Thoughtful Gifter")] },
  story: { line: "Make the evening yours", why: "w" }, voice, topics: { lanes: [{ name: "Behind the scenes", purpose: "p" }] },
};
const card = brandCard(full);
assert.ok(card.startsWith(FACTS_LINE), "the card opens with the facts line");
assert.match(FACTS_LINE, /never a source of facts about products, origins or certifications/);
for (const want of ["Story in a line: Make the evening yours", "Mission: We do X", "Customer: The Weeknight Restorer", "Customer: The Thoughtful Gifter", "Voice: Warm", "Do: Short lines", "Don't: Hype", "Values: Simple wins", "What we talk about: Behind the scenes"]) assert.ok(card.includes(want), `card has ${want}`);
assert.ok(card.indexOf("Story in a line") < card.indexOf("Mission") && card.indexOf("Mission") < card.indexOf("Customer"), "most important lines first");
// a book at every cap still makes a card under CARD_MAX, and keeps its first lines
const big = (n: number) => "w".repeat(n);
const huge = {
  why: { mission: big(300), vision: big(300), values: Array(5).fill(big(200)) },
  who: { profiles: Array(3).fill(0).map(() => ({ name: big(80), line: big(160), wants: "w", frustrations: "f", tone: big(200) })) },
  story: { line: big(60), why: "w" },
  voice: { summary: big(400), ingredients: ["i"], do: Array(6).fill(big(200)), dont: Array(6).fill(big(200)) },
  topics: { lanes: Array(3).fill({ name: big(80), purpose: "p" }) },
};
const hugeCard = brandCard(huge);
assert.ok(hugeCard.length <= CARD_MAX, `card under its cap (${hugeCard.length})`);
assert.ok(hugeCard.startsWith(FACTS_LINE) && hugeCard.includes("Story in a line:") && hugeCard.includes("Mission:"));

// ---- full text of a section, labelled by its shape
const txt = sectionText("who", full.who);
assert.match(txt, /Profiles:\n {2}1\.\n {4}Name: The Weeknight Restorer/);
assert.match(sectionText("why", why), /Values:\n {2}- Simple wins/);

// ---- the routine fire note: one line when something is kept, none otherwise
const base = { agentName: "Lee", agentId: "b_lee", runId: "11111111-1111-4111-8111-111111111111", start: "hand" as const, job: "Write things.", origin: "https://x.example" };
assert.ok(fireNote({ ...base, brand: true }).includes(FIRE_LINE));
assert.ok(!fireNote(base).includes(FIRE_LINE));
assert.match(FIRE_LINE, /get_brand/);

// ---- wiring
const tenancy = read("core/tenancy.ts");
assert.match(tenancy, /"brand_sections"/, "brand_sections is a tenant table");
const mig = read("supabase/migrations/20270120090000_brand_sections.sql");
assert.match(mig, /org_id uuid not null references orgs\(id\)/);
assert.match(mig, /enable row level security/);
assert.match(mig, /create policy org_rows on brand_sections/);
assert.match(mig, /where state = 'kept'/, "one kept version per section");
const runner = read("core/runner.ts");
assert.match(runner, /loadBrandCard\(\)\.catch\(\(\) => ""\)/, "a missing table or org never stops a run");
assert.ok(runner.indexOf("businessLines(biz)") < runner.indexOf("...(brand ?") && runner.indexOf("...(brand ?") < runner.indexOf("Your job, from"), "the card sits right after About the business");
const brandStore = read("core/brand.ts");
assert.match(brandStore, /\.eq\("state", "kept"\)/, "the card reads kept rows only");
assert.doesNotMatch(brandStore, /from "@\/integrations/, "the store calls no integration");
const catalog = read("core/tools/catalog.ts");
assert.match(catalog, /id: "brand_book", label: "Brand book"[\s\S]{0,400}kind: "read", group: "supabase", trusted: false/, "brand_book is a read tool, its text marked as data");
assert.match(catalog, /options: SECTION_IDS/, "brand_book takes one section from the fixed list");
const mcpRules = read("core/operator-mcp-rules.ts");
assert.match(mcpRules, /name: "get_brand", title: "Brand book", kind: "read", min: "viewer"/);
const mcp = read("core/operator-mcp.ts");
assert.match(mcp, /case "get_brand": return getBrand\(origin, args\);/);
assert.match(mcp, /Not kept: agents don't read it until the owner keeps it/, "get_brand marks drafts as not kept");
assert.match(read("core/claude-agents.ts"), /brand: !!brand/, "fires say when a brand book is kept");
const lint = read("eslint.config.mjs");
assert.match(lint, /"\*\*\/core\/brand", "\*\*\/core\/brand-rules"/, "the gateway and integrations can't import the brand book");
assert.match(read("docs/brand-book.md"), /brand card/);

// ---- slice 2: the Brand tab
{
  const whyFields = (checkSection("why", why) as { fields: Record<string, unknown> }).fields;
  const none = brandCards({}, {});
  assert.deepEqual(none.map((c) => c.state), ["new", "locked", "locked", "locked", "locked", "new"], "with nothing kept only Why and Look are open");
  assert.equal(nextUp(none)!.id, "why", "the header points at the first open section");
  const withDraft = brandCards({ why: whyFields }, { who: { version: 1, created_at: "2026-12-01T00:00:00Z" } });
  assert.equal(withDraft.find((c) => c.id === "why")!.state, "kept");
  assert.equal(withDraft.find((c) => c.id === "who")!.state, "draft");
  assert.equal(nextUp(withDraft)!.id, "who", "a waiting draft comes first");
  assert.ok(withDraft.find((c) => c.id === "story")!.waits.length > 0, "a locked card says what it waits on");
  assert.equal(brandHref("voice"), "/brand/voice");
  assert.equal(brandEditHref("voice"), "/brand/voice?edit=1");
  assert.ok(preview("why", whyFields).length > 0 && preview("why", undefined) === "", "a preview only for a kept section");
  assert.deepEqual(changedFields("why", null, whyFields).length > 0, true, "a first version changes every filled field");
  assert.deepEqual(changedFields("why", whyFields, whyFields), [], "the same fields change nothing");
  assert.ok(cardLinesFor("why", whyFields).join("\n").length > 0 && brandCard({ why: whyFields }).includes(cardLinesFor("why", whyFields)[0]), "What every agent reads matches the card");
  // Copy a prompt carries kept sections only, never a draft
  const p = copyPrompt("who", 0, { why: whyFields }, "Example Co");
  assert.match(p, /We do X for Y/, "the kept section it builds on is in the prompt");
  assert.doesNotMatch(copyPrompt("who", 0, {}, "Example Co"), /We do X for Y/, "nothing kept, nothing carried");
  const rows: BrandRow[] = [
    { id: "a", section: "why", version: 1, state: "kept", fields: whyFields, source: "edit", made_by: "x", kept_at: "2026-12-01T00:00:00Z", created_at: "2026-12-01T00:00:00Z" },
  ];
  assert.equal(keptRowsOf(rows).why!.id, "a");
  for (const id of SECTION_IDS) assert.ok(Object.keys(shapeFor(id)).length === SECTIONS.find((s) => s.id === id)!.fields.length, `${id}'s shape is described for draft_brand`);
}
{
  const actions = read("dashboard/brandActions.ts");
  assert.match(actions, /saveBrandForm[\s\S]{0,200}asRole\("approver"\)/, "any approver saves a draft");
  assert.match(actions, /keepBrand[\s\S]{0,200}asRole\("owner"\)/, "only an owner keeps");
  assert.match(actions, /discardBrand[\s\S]{0,200}asRole\("owner"\)/, "only an owner discards");
  assert.match(actions, /saveDraft\(section, raw, "edit"/, "the form saves a draft, never a kept version");
  assert.doesNotMatch(read("dashboard/components/brandClient.tsx"), /router\.refresh/, "no refresh after an action");
  assert.match(read("dashboard/company-rules.ts"), /"brand"/, "the Company page has a Brand tab");
  assert.match(read("app/(room)/brand/[section]/page.tsx"), /disabled=\{!owner\}/, "Keep and Discard are an owner's");
  assert.match(mcpRules, /name: "draft_brand", title: "Draft a brand book section", kind: "draft", min: "owner"/);
  assert.match(mcp, /saveDraft\(id, raw, "mcp", byOf\(caller\)\)/, "draft_brand saves a draft only");
  const fn = mcp.slice(mcp.indexOf("async function draftBrand"), mcp.indexOf("async function draftChain"));
  assert.doesNotMatch(fn, /keepDraft|discardDraft/, "draft_brand never keeps or discards");
}

console.log("check:brand ok");
