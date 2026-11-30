// The tool tiles, the parts of a business and the store snapshot (docs/setup.md): what Connections, the Company page's
// follow-ups and setup's snapshot read. No database. Run: npm run check:tools-step
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MCP_SERVERS } from "../core/mcp-rules";
import { DEPT_PACKS } from "../core/packs";
import { TOOLS } from "../core/tools/catalog";
import { readSetupState, FACT_TOPICS } from "../core/setup-rules";
import { SNAPSHOT_MAX, SNAPSHOT_TILES, bankFacts, capSnapshot, emailFacts, hasSnapshot, siteFacts, storeFacts } from "../core/snapshot-rules";
import { CATEGORY_IDS, NEED_TILE, SCOPE_WORDS, TOOL_CATEGORIES, TOOL_TILES, MAX_LISTED, partWords, backTarget, followUps, readPlans, readSkipped, type Plans, neededBy, permissionsOf, tilesFor, type TemplateTools } from "../core/tools-step-rules";

const read = (f: string) => readFileSync(f, "utf8");
const needsOf = (id: string): readonly string[] => (TOOLS as Record<string, { needs?: readonly string[] }>)[id]?.needs ?? [];
const tpl = (id: string): TemplateTools => {
  const t = DEPT_PACKS.find((x) => x.id === id)!;
  return { id, name: t.name, tools: Object.values((t.specs ?? {}) as Record<string, { tools?: string[] }>).flatMap((s) => s.tools ?? []) };
};

// every tile that connects has a profile, steps, and words for every permission it asks for
for (const t of TOOL_TILES) {
  if (!t.mcp) { assert.equal(t.steps.length, 0, `${t.id}: a tile that isn't built has no steps yet`); continue; }
  assert.ok(MCP_SERVERS[t.mcp], `${t.id}: its sign-in is a profile in core/mcp-rules.ts`);
  assert.ok(MCP_SERVERS[t.mcp].readTools.length > 0, `${t.id}: the tile connects a sign-in agents read with, not a gateway-only one`);
  assert.ok(t.steps.length >= 3, `${t.id}: click-by-click steps`);
  for (const p of permissionsOf(t)) assert.notEqual(p.words, p.scope, `${t.id}: "${p.scope}" has words in SCOPE_WORDS`);
  if (t.also) assert.ok(MCP_SERVERS[t.also.mcp], `${t.id}: its second sign-in is a profile`);
}
assert.equal(TOOL_TILES.find((t) => t.id === "analytics")?.mcp, "ga4", "Google Analytics connects our own read-only server (card 152b)");
assert.ok(Object.keys(SCOPE_WORDS).length >= 9);

// every *_CONNECTED a tool needs is a tile, so no department's need is missed
const needs = new Set(Object.values(TOOLS as Record<string, { needs?: readonly string[] }>).flatMap((t) => t.needs ?? []).filter((n) => n.endsWith("_CONNECTED")));
for (const n of needs) if (n !== "NOTION_CONNECTED") assert.ok(NEED_TILE[n], `${n} maps to a tile`);
assert.ok(needs.has("ANALYTICS_CONNECTED"), "the Analytics tools need the Analytics sign-in");

// which tiles each department needs comes from its tools
assert.deepEqual(tilesFor(tpl("finance"), needsOf), ["shopify", "mercury"]);
assert.deepEqual(tilesFor(tpl("email-marketing"), needsOf), ["shopify", "klaviyo"], "the Campaign writer reads Product facts");
assert.deepEqual(tilesFor(tpl("store-analytics"), needsOf), ["analytics"], "Week over week reads saved numbers; the visits need Google Analytics");
assert.deepEqual(tilesFor(tpl("prospecting"), needsOf), ["shopify", "gmail"]);
assert.deepEqual(neededBy([tpl("finance"), tpl("email-marketing")], needsOf), { shopify: ["Finance", "Email marketing"], mercury: ["Finance"], klaviyo: ["Email marketing"] });

// Connect from setup comes back to setup; nothing else is a place
for (const id of ["mercury", "gmail_read", "ga4", "notion"]) assert.equal(backTarget("start", id), "/start", "a sign-in from setup comes back to its saved step");
assert.equal(backTarget("https://evil.example", "mercury"), "/connections?c=mercury");
assert.equal(backTarget("//evil.example", "klaviyo"), "/connections?c=klaviyo");
assert.equal(backTarget(null, "klaviyo"), "/connections?c=klaviyo");
const connect = read("app/(room)/connections/[id]/connect/route.ts");
assert.match(connect, /searchParams\.get\("from"\) === "start"/, "the connect route takes from=start only");
assert.match(read("app/(room)/connections/[id]/callback/route.ts"), /req\.cookies\.get\(BACK_COOKIE\)\?\.value === "start"/, "the callback trusts only its own cookie");

// the parts of a business a tool runs (the shared brain's topics and the Company page's follow-ups read them)
{
  const built = TOOL_TILES.filter((t) => t.mcp).map((t) => t.id);
  for (const id of built) assert.equal(TOOL_CATEGORIES.filter((c) => c.tiles.includes(id)).length, 1, `${id} answers exactly one part`);
  assert.deepEqual(TOOL_CATEGORIES.map((c) => c.id), [...CATEGORY_IDS]);
  for (const c of TOOL_CATEGORIES) {
    assert.ok(c.area && c.covers.length > 8 && c.covers.length <= 100 && !/https?:/.test(c.covers), `${c.id}: an area and what it covers`);
    assert.ok((FACT_TOPICS as readonly string[]).includes(c.topic), `${c.id}: a fact topic`);
    assert.ok(c.tools.length >= 2 && c.tools.length <= MAX_LISTED, `${c.id}: two to ${MAX_LISTED} common tools`);
    assert.equal(new Set(c.tools.map((t) => t.name)).size, c.tools.length, `${c.id}: each tool once`);
    assert.deepEqual([...c.tiles], c.tools.flatMap((t) => (t.tile ? [t.tile] : [])), `${c.id}: tiles come from its own list`);
    for (const t of c.tiles) assert.ok(TOOL_TILES.some((x) => x.id === t && x.mcp), `${c.id}: ${t} is a built tile`);
  }
  assert.deepEqual(readSkipped(["inbox", "nope", "inbox", "store", 3]), ["store", "inbox"]);
  assert.deepEqual(readSkipped("store"), []);
  assert.deepEqual(readSetupState({ skipped: ["site", "x"] }).skipped, ["site"]);
  const pay = TOOL_CATEGORIES.find((c) => c.id === "payments")!;
  assert.equal(partWords(pay), `payments (${pay.covers})`);
  assert.match(readFileSync("core/brain-tools.ts", "utf8"), /TOOL_CATEGORIES\.map\(partWords\)/);
}

// the snapshot once a tool connects (card 195 slice B): numbers in code, never the tool's own text
{
  const sh = storeFacts([{ total: 100, repeat: true }, { total: 50.5, repeat: false }, { total: 49.5, repeat: false }, { total: Number.NaN, repeat: true }], 3);
  assert.deepEqual(sh.map((f) => f.topic), ["sells", "customers", "other"]);
  assert.equal(sh[0].text, "From Shopify: 3 orders and $200 in the last 30 days, $67 on average", "a bad total is left out, sums in code");
  assert.equal(sh[1].text, "From Shopify: 33% of those orders came from repeat customers");
  assert.equal(sh[2].text, "From Shopify: 3 orders waiting to ship");
  assert.deepEqual(storeFacts([], 0), [{ topic: "sells", text: "From Shopify: no orders in the last 30 days" }]);
  assert.equal(storeFacts([{ total: 10, repeat: false }], 0).length, 2, "nothing to ship, no line");
  const bank = bankFacts({ cash_usd: 41250.4, spend_per_30d_usd: 12000, income_per_30d_usd: 9000, runway_months: 13.7 });
  assert.deepEqual(bank.map((f) => f.text), ["From Mercury: $41,250 cash across the business accounts", "From Mercury: about $12,000 goes out and $9,000 comes in a month", "From Mercury: about 13 months of runway at that rate"]);
  assert.equal(bankFacts({ cash_usd: 100, runway_months: 0.4 })[1].text, "From Mercury: less than a month of runway at that rate");
  assert.deepEqual(bankFacts({}), [], "no numbers, no facts");
  const mail = emailFacts(3, { messages: 4, open_rate_pct: 41.2, click_rate_pct: 2.8, orders: 12, revenue_usd: 980 });
  assert.deepEqual(mail.map((f) => f.text), ["From Klaviyo: 3 email lists", "From Klaviyo: 4 campaigns sent in the last 30 days, 41% opened, 3% clicked", "From Klaviyo: those campaigns brought in 12 orders and $980"]);
  assert.equal(emailFacts(1, { messages: 0 })[1].text, "From Klaviyo: no campaigns sent in the last 30 days");
  assert.equal(emailFacts(1, { messages: 0 })[0].text, "From Klaviyo: 1 email list", "one, not ones");
  const site = siteFacts({ sessions: 2100, users: 1500, key_events: 63, key_events_per_100_sessions: 3 });
  assert.deepEqual(site.map((f) => f.text), ["From Google Analytics: 2,100 visits from 1,500 people in the last 30 days", "From Google Analytics: 63 key events (sales, sign-ups and the like), 3 per 100 visits"]);
  assert.deepEqual(siteFacts({}), []);
  for (const f of [...sh, ...bank, ...mail, ...site]) assert.ok(f.text.length <= 160 && (FACT_TOPICS as readonly string[]).includes(f.topic), "each fits one fact");
  assert.equal(capSnapshot(Array.from({ length: 9 }, () => ({ topic: "other" as const, text: "x".repeat(300) }))).length, SNAPSHOT_MAX);
  assert.ok(capSnapshot([{ topic: "other", text: "x".repeat(300) }])[0].text.length === 160);
  assert.deepEqual([...SNAPSHOT_TILES], ["shopify", "mercury", "klaviyo", "analytics"], "every built tile but Gmail");
  assert.ok(!hasSnapshot("gmail") && hasSnapshot("mercury"));
  const rules = read("core/snapshot-rules.ts");
  assert.doesNotMatch(rules, /: string\b[^)]*\)\s*:\s*SnapshotFact/, "no formatter takes free text from a tool");
  const setup = read("core/setup.ts");
  const snap = setup.slice(setup.indexOf("export async function takeSnapshot"), setup.indexOf("export async function readSnapshot"));
  assert.match(snap, /withRun\(SETUP_AGENT, "setup"/, "a snapshot is a logged run");
  assert.doesNotMatch(snap, /runExplore|askSetup|anthropic/i, "no model call");
  assert.match(snap, /\.eq\("source", "owner"\)[\s\S]{0,200}String\(r\.text\)\.startsWith\(prefix\)/, "a new snapshot replaces the tool's last one");
  const acts = read("dashboard/setupActions.ts");
  assert.match(acts, /export async function setupSnapshot[\s\S]{0,140}asRole\("owner"\)[\s\S]{0,80}hasSnapshot\(tile\)[\s\S]{0,300}connectedTiles\(await getHealth\(\)\)\)\.has\(tile\)/, "only an owner, only a connected tile with a snapshot");
}

// plans left from the old interview, and the Company page's follow-ups (card 183)
{
  const starters = TOOL_CATEGORIES.filter((c) => c.starter);
  assert.deepEqual(starters.map((c) => c.id), ["list", "site"], "a starter where we have a default tool");
  for (const c of starters) {
    assert.ok(c.tiles.includes(c.starter!.tile), `${c.id}: the starter is one of the part's own tools`);
    assert.ok(c.starter!.steps.length >= 4 && c.starter!.steps.at(-1)!.includes(`Connect ${c.starter!.name}`), `${c.id}: steps end at the normal connect`);
    assert.match(c.starter!.steps.join(" "), /accept them yourself/, `${c.id}: the founder accepts the service's terms, no agent does`);
  }
  assert.deepEqual(readPlans({ list: { kind: "guide" }, money: { kind: "guide" }, nope: { kind: "guide" }, inbox: { kind: "export", tool: "  Outlook " }, store: { kind: "export", tool: "https://evil.example" }, site: { kind: "other" } }),
    { list: { kind: "guide" }, inbox: { kind: "export", tool: "Outlook" } });
  assert.deepEqual(readPlans({ bookings: { kind: "uses", tool: "Calendly" }, ads: { kind: "none" }, store: { kind: "uses", tool: "Shopify" }, books: { kind: "uses", tool: "  Made Up " }, leads: { kind: "uses", tool: "https://evil.example" } }),
    { bookings: { kind: "uses", tool: "Calendly" }, ads: { kind: "none" }, books: { kind: "uses", tool: "Made Up" } }, "uses names a tool that doesn't connect here, checked");
  assert.deepEqual(readPlans(["list"]), {});
  assert.deepEqual(readPlans(null), {});
  assert.deepEqual(readSetupState({ plans: { list: { kind: "guide" }, x: 1 } }).plans, { list: { kind: "guide" } }, "the saved state keeps its plans");
  const plans: Plans = { list: { kind: "guide" }, money: { kind: "export", tool: "Chase" } };
  assert.deepEqual(followUps({ money: { kind: "uses", tool: "Chase" }, bookings: { kind: "uses", tool: "Calendly" }, list: { kind: "none" } }, new Set(), new Set()).map((f) => [f.cat, f.kind]), [["money", "export"]], "a Desk follow-up only where a tool would connect");
  assert.deepEqual(followUps(plans, new Set(), new Set()).map((f) => [f.cat, f.kind]), [["money", "export"], ["list", "guide"]]);
  assert.deepEqual(followUps(plans, new Set(["klaviyo"] as const), new Set()).map((f) => f.cat), ["money"]);
  assert.deepEqual(followUps(plans, new Set(), new Set(["chase"])).map((f) => f.cat), ["list"]);
  assert.deepEqual(followUps({}, new Set(), new Set()), []);
  const acts = read("dashboard/setupActions.ts");
  assert.match(acts, /export async function setupPlanClear[\s\S]{0,140}asRole\("approver"\)[\s\S]{0,80}isCategory\(cat\)/, "taking a plan back checks the role, then the category");
  assert.match(read("app/(room)/page.tsx"), /<FollowUpsCard items=\{finish\} owner=\{owner\} \/>/, "the Company page shows what setup left to finish");
}

console.log("check:tools-step ok");
