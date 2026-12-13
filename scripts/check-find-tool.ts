// Checks Find a tool (docs/custom-servers.md, slice 3; core/connector-rules.ts): asks for a built-in connector are
// counted per service, known servers come only from code, and no link gets into an ask. Since proposals left with the
// agents (jobs slice 2 part 3f, decided 2026-12-13) an ask stands on its own. No database, no network.
// Run: npm run check:find-tool
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { KNOWN_SERVERS, MAX_ASKS_KEPT, REQUEST_CARD, checkServiceName, checkWhat, knownByAddress, knownServer, requestCard, requestCardName, serviceKey, withAsk, type Ask } from "../core/connector-rules";

// Find a tool (docs/custom-servers.md, slice 3): asks counted per service, known servers only from code
assert.equal(serviceKey("Post Hog"), "posthog");
assert.equal(serviceKey("Google Analytics 4"), "googleanalytics4");
assert.deepEqual(checkServiceName("  Square  "), { name: "Square", key: "square" });
assert.ok("problem" in checkServiceName(""));
assert.ok("problem" in checkServiceName("https://evil.example"), "no links in a name");
assert.ok("problem" in checkServiceName("!!!"));
assert.ok("problem" in checkServiceName("x".repeat(61)));
assert.ok("problem" in checkWhat("hi"));
assert.ok("problem" in checkWhat("read www.evil.example for this"), "no links in what");
assert.deepEqual(checkWhat("Weekly  sessions\nand drop-off"), { what: "Weekly sessions and drop-off" });
assert.equal(knownServer("Post Hog")?.url, "https://mcp.posthog.com/mcp");
assert.equal(knownServer("klaviyo")?.builtIn, "klaviyo");
assert.equal(knownServer("nope"), null);
assert.equal(knownServer(null), null);
assert.equal(knownByAddress("https://mcp.posthog.com/mcp?x=1")?.key, "posthog");
assert.equal(knownByAddress("https://evil.example/mcp"), null);
assert.equal(knownByAddress("not a url"), null);
for (const k of KNOWN_SERVERS) {
  assert.equal(k.key, serviceKey(k.name), `${k.name}'s key`);
  if (k.url) { assert.ok(k.url.startsWith("https://"), `${k.name} is https`); assert.ok(!k.builtIn); }
  else assert.ok(k.builtIn, `${k.name} without an address is built in`);
}
assert.equal(new Set(KNOWN_SERVERS.map((k) => k.key)).size, KNOWN_SERVERS.length, "one entry per service");
const asks = Array.from({ length: 25 }, (_, i) => ({ by: "Sam", what: `ask ${i}`, at: String(i) }));
const kept = asks.reduce<Ask[]>((a, x) => withAsk(a, x), []);
assert.equal(kept.length, MAX_ASKS_KEPT);
assert.equal(kept[0].what, "ask 24", "newest first");
assert.equal(requestCardName("PostHog", 1), "Connector: PostHog");
assert.equal(requestCardName("PostHog", 3), "Connector: PostHog (3 asks)");
const rc = requestCard({ name: "PostHog", ask: { by: "Avery", what: "Weekly sessions", at: "x" }, date: "November 17, 2026", link: "https://x.test/connections/find", known: knownServer("posthog") });
assert.equal(rc.name, "Connector: PostHog");
assert.deepEqual(rc.sections.map((s) => s.heading), ["Why", "Where things stand today", "What to build", "Rules that apply", "Done when", "Before you start"]);
assert.match(rc.sections[0].lines[0], /^Avery asked for PostHog on November 17, 2026: Weekly sessions$/);
assert.ok(rc.sections[1].lines[0].includes("https://mcp.posthog.com/mcp"));
assert.ok(rc.sections[1].lines.includes("Requests: https://x.test/connections/find"));
assert.ok(!requestCard({ name: "Square", ask: { by: "Sam", what: "Sales", at: "x" }, date: "d", link: null, known: null }).sections[1].lines.some((l) => l.startsWith("Requests:")));
assert.equal(REQUEST_CARD.status, "Backlog");


// proposals are gone (part 3f): no store, no page, no propose tool for agents or Claude, no Inbox card
for (const f of ["core/proposals.ts", "core/proposal-rules.ts", "dashboard/proposalActions.ts", "app/(room)/proposals/page.tsx", "core/departments.ts", "core/department-rules.ts"]) assert.ok(!existsSync(f), `${f} is gone`);
assert.doesNotMatch(readFileSync("core/tools/catalog.ts", "utf8"), /id: "propose"/, "agents have no propose tool");
assert.doesNotMatch(readFileSync("core/operator-mcp-rules.ts", "utf8"), /name: "(propose|list_agents|get_agent|get_company)"/, "Claude's connection has no propose or agent reads");
assert.doesNotMatch(readFileSync("dashboard/inbox.ts", "utf8"), /listProposals|source: "proposal"/, "the Inbox has no proposal cards");
const ask = readFileSync("dashboard/connectionActions.ts", "utf8");
assert.match(ask, /export async function connectorAsk\(name: string, what: string\): Promise<ActionResult>/, "an ask is the owner's words only");

console.log("check:find-tool ok");
