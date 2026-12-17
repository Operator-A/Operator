// The Apollo connector (docs/apollo.md, decided 2026-12-17): `npm run check:apollo`. No network: Apollo's API is a
// fake `fetch` that records every request. Checks the profile (two free searches, no writes), that a master key is
// refused, inputs checked again on our server, replies cleaned to named fields with no email address or phone, the
// catalog tools hand picks instead of ids, and that the server has no enrichment, write, sequence or email call.
// Run: npm run check:apollo
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MCP_SERVERS, checkedTools, mayCall, mayWrite, usesConnect, isHosted } from "../core/mcp-rules";
import * as Ap from "../core/apollo-rules";
import { apolloServer, checkApolloKey } from "../integrations/apollo-server";
import { TOOL_LIST as CATALOG } from "../core/tools/catalog";
import { NEED_SIGNIN } from "../core/tool-gap-rules";
import { NEED_SERVER } from "../core/tool-server-rules";
import { LIBRARY, libraryTools } from "../core/job-library";

// ---- profile: one key, two free reads, nothing else
assert.equal(MCP_SERVERS.apollo.auth, "token");
assert.ok(!usesConnect("apollo") && !isHosted("apollo"));
assert.deepEqual(checkedTools("apollo"), [...Ap.APOLLO_TOOLS], "the key serves the two searches only");
assert.deepEqual([...MCP_SERVERS.apollo.writeTools], [], "no write tools");
assert.deepEqual([...MCP_SERVERS.apollo.reportTools], [], "no report tools");
assert.ok(mayCall("apollo", "apollo_people") && mayCall("apollo", "apollo_saved_contacts") && !mayCall("apollo", "apollo_people_match") && !mayWrite("apollo", "apollo_people"));
assert.match(MCP_SERVERS.apollo.scopes[0], /master key is refused/);
assert.equal(Ap.APOLLO_API, "https://api.apollo.io");
assert.deepEqual(Object.values(Ap.APOLLO_PATHS), ["/api/v1/mixed_people/api_search", "/api/v1/contacts/search"], "the two free endpoints, nothing that spends credits");
assert.equal(NEED_SIGNIN.APOLLO_CONNECTED, "apollo");
assert.equal(NEED_SERVER.APOLLO_CONNECTED, "apollo");

// ---- keys
const KEY = ["Ab3dE", "fGh1jK", "Lm2NoPq", "R4sT"].join(""); // made up, built here so it never reads as one
assert.ok(Ap.looksLikeApolloKey(KEY) && Ap.looksLikeApolloKey(` ${KEY}\n`) && !Ap.looksLikeApolloKey("short") && !Ap.looksLikeApolloKey(`${KEY}@evil.example`) && !Ap.looksLikeApolloKey(`${KEY} x`));
assert.equal(Ap.keyProblem(200, 200, 403), null, "both searches answer, the probe is refused: a narrow key");
assert.equal(Ap.keyProblem(200, 200, 401), null);
assert.match(Ap.keyProblem(200, 200, 200) ?? "", /reaches more of Apollo/, "a master key is refused");
assert.match(Ap.keyProblem(403, 200, 403) ?? "", /can't use People API Search/);
assert.match(Ap.keyProblem(200, 403, 403) ?? "", /can't use Search for Contacts/);
assert.match(Ap.keyProblem(401, 401, 401) ?? "", /refused this key/);
assert.equal(Ap.keyProblem(429, 200, 403), null, "a rate limit is Apollo answering");
assert.match(Ap.keyProblem(500, 200, 403) ?? "", /answered 500/);

// ---- inputs, checked again on our server
assert.deepEqual(Ap.checkApolloArgs("apollo_people", { domains: ["https://www.Example.com/about", "example.com"], titles: ["Office manager", " office manager "], page: 2 }),
  { tool: "apollo_people", domains: ["example.com"], titles: ["Office manager", "office manager"], seniorities: [], locations: [], page: 2 });
assert.deepEqual(Ap.checkApolloArgs("apollo_saved_contacts", {}), { tool: "apollo_saved_contacts", keywords: "", page: 1 });
for (const [tool, args, why] of [
  ["apollo_people", {}, /at least one/],
  ["apollo_people", { domains: ["not a site"] }, /plain address/],
  ["apollo_people", { domains: Array.from({ length: 11 }, (_, i) => `s${i}.com`) }, /at most 10 company/],
  ["apollo_people", { titles: ["owner"], seniorities: ["boss"] }, /seniority is one of/],
  ["apollo_people", { titles: ["owner"], page: 21 }, /page is 1 to 20/],
  ["apollo_people", { titles: ["owner"], reveal_personal_emails: true }, /unknown input/],
  ["apollo_saved_contacts", { label_ids: ["x"] }, /unknown input/],
  ["apollo_people_match", {}, /isn't an Apollo read tool/],
] as const) { const r = Ap.checkApolloArgs(tool, args); assert.ok("problem" in r && why.test(r.problem), `${tool} ${JSON.stringify(args)}`); }
const q = new URLSearchParams(Ap.apolloQuery({ tool: "apollo_people", domains: ["a.com", "b.com"], titles: ["buyer"], seniorities: ["owner"], locations: ["Austin, Texas"], page: 3 }));
assert.deepEqual(q.getAll("q_organization_domains_list[]"), ["a.com", "b.com"]);
assert.deepEqual([q.get("person_titles[]"), q.get("person_seniorities[]"), q.get("person_locations[]"), q.get("page"), q.get("per_page")], ["buyer", "owner", "Austin, Texas", "3", "25"]);
assert.ok(![...q.keys()].some((k) => /reveal|email|phone|waterfall|webhook/.test(k)), "no reveal, email or phone switch is ever sent");

// ---- replies cleaned: named fields only, never an address or phone
const ID = (n: number) => n.toString(16).padStart(24, "0");
const people = Ap.readPeople({ total_entries: 60, people: [
  { id: ID(1), first_name: "Ana", last_name_obfuscated: "Lo***z", title: "Office\nmanager", has_email: true, has_direct_phone: false, email: "ana@x.example", phone: "555", organization: { name: "Acme" } },
  { id: "bad", first_name: "No id" },
] }, 1);
assert.deepEqual(people, { rows: [{ id: ID(1), name: "Ana Lo***z", title: "Office manager", company: "Acme", has_email: true, has_direct_phone: false, place: "" }], total: 60, page: 1, pages: 3 });
assert.ok(!JSON.stringify(people).includes("@") && !JSON.stringify(people).includes("555"), "no address or phone survives");
const contacts = Ap.readContacts({ pagination: { total_entries: 1 }, contacts: [{ id: ID(2), name: "Bo Chen", title: "Buyer", organization_name: "Shop", email: "bo@shop.example", email_status: "verified", city: "Austin", state: "Texas" }] }, 1);
assert.deepEqual(contacts.rows, [{ id: ID(2), name: "Bo Chen", title: "Buyer", company: "Shop", has_email: true, email_verified: true, place: "Austin, Texas" }]);
assert.ok(!JSON.stringify(contacts).includes("@"), "a saved contact's address never reaches the model");
assert.equal(Ap.readPeople(null, 1).rows.length, 0);
assert.equal(Ap.readPeople({ total_entries: 99999, people: [] }, 1).pages, 20, "pages stop at the page cap");

// ---- the catalog: free reads on the Apollo connection, picks instead of ids
for (const id of Ap.APOLLO_TOOLS) {
  const t = CATALOG.find((x) => x.id === id);
  assert.ok(t && t.kind === "read" && t.group === "apollo" && t.trusted === false && t.costUsd === 0 && t.needs.join() === "APOLLO_CONNECTED", id);
}
const lib = LIBRARY.find((j) => j.id === "find_contacts");
assert.ok(lib && libraryTools(lib).includes("apollo_people") && !/apollo\.io|https?:/.test(JSON.stringify(lib)), "the library job names the tool and holds no link");

// ---- the server, with Apollo as a fake fetch
const calls: { url: string; method: string; key: string | null; redirect: string }[] = [];
let answer = (url: string): { status: number; body: unknown } => url.includes("/labels") ? { status: 403, body: { error: "no access" } }
  : url.includes("/contacts/search") ? { status: 200, body: { pagination: { total_entries: 4 }, contacts: [{ id: ID(3), name: "Cy", email: "cy@x.example", email_status: "verified" }] } }
  : { status: 200, body: { total_entries: 1, people: [{ id: ID(4), first_name: "Di", title: "Owner", has_email: true, organization: { name: "Cafe" } }] } };
globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
  const url = String(input);
  calls.push({ url, method: String(init?.method), key: new Headers(init?.headers).get("x-api-key"), redirect: String(init?.redirect) });
  const a = answer(url);
  return new Response(JSON.stringify(a.body), { status: a.status });
}) as typeof fetch;

(async () => {
  assert.deepEqual(await checkApolloKey(KEY), { name: "Apollo", workspace: "searches only · 4 saved contacts" });
  assert.ok(calls.every((c) => c.key === KEY && c.redirect === "error" && c.url.startsWith(Ap.APOLLO_API)), "the key goes only to Apollo's fixed host, in the header, never following a redirect");
  assert.ok(calls.every((c) => !c.url.includes(KEY)), "the key is never in a URL");
  const wide = answer;
  answer = (url) => url.includes("/labels") ? { status: 200, body: { labels: [] } } : wide(url);
  await assert.rejects(checkApolloKey(KEY), /reaches more of Apollo/);
  answer = wide;

  const srv = apolloServer(KEY);
  const list = await srv({ jsonrpc: "2.0", id: 1, method: "tools/list" }) as { result: { tools: { name: string; annotations: { readOnlyHint: boolean } }[] } };
  assert.deepEqual(list.result.tools.map((t) => t.name), [...Ap.APOLLO_TOOLS]);
  assert.ok(list.result.tools.every((t) => t.annotations.readOnlyHint));
  calls.length = 0;
  const r = await srv({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "apollo_people", arguments: { domains: ["cafe.example"], page: 1 } } }) as { result: { structuredContent: { result: Ap.Paged<Ap.PersonRow> } } };
  assert.equal(r.result.structuredContent.result.rows[0].name, "Di");
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.startsWith(`${Ap.APOLLO_API}/api/v1/mixed_people/api_search?`) && calls[0].method === "POST");
  const c = await srv({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "apollo_saved_contacts", arguments: {} } }) as { result: { structuredContent: { result: Ap.Paged<Ap.ContactRow> } } };
  assert.ok(!JSON.stringify(c).includes("@"), "no address on the wire back to the model");
  const refused = await srv({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "apollo_people", arguments: { titles: ["x"], reveal_phone_number: true } } }) as { result: { isError: boolean; content: { text: string }[] } };
  assert.ok(refused.result.isError && /unknown input/.test(refused.result.content[0].text));
  const other = await srv({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "apollo_people_match", arguments: {} } }) as { result: { isError: boolean } };
  assert.ok(other.result.isError);
  answer = () => ({ status: 401, body: { error: "Invalid access credentials." } });
  const bad = await srv({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "apollo_saved_contacts", arguments: {} } }) as { result: { isError: boolean; content: { text: string }[] } };
  assert.ok(bad.result.isError && /^Apollo 401\b/.test(bad.result.content[0].text), "a 401 reads as Apollo 401, so integrations/mcp.ts pauses the connection");

  // the server's text: no enrichment, write, sequence or email call, and only the client reaches it
  const src = readFileSync("integrations/apollo-server.ts", "utf8").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assert.ok(!/people\/match|bulk_match|enrich|emailer|sequences|\/contacts"|\/contacts\/\$|"DELETE"|"PUT"|"PATCH"|reveal_|webhook/.test(src), "no enrichment, write, sequence or email call");
  assert.match(src, /redirect: "error"/);
  assert.match(readFileSync("integrations/mcp.ts", "utf8"), /HubSpot\|Apollo\|Browserbase\) 401/, "a refused key pauses the connection");
  console.log("apollo: ok");
})().catch((e) => { console.error(e); process.exit(1); });
