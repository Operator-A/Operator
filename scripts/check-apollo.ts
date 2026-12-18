// The Apollo connector (docs/apollo.md, decided 2026-12-17): `npm run check:apollo`. No network: Apollo's API is a
// fake `fetch` that records every request. Checks the profile (two free searches, one work email lookup only code
// calls, no writes), that a master key is refused, inputs checked again on our server, search replies cleaned to named
// fields with no email address or phone, the lookup keeping only a verified work email at the lead's own website, the
// credit caps (owner may lower, never raise), that the model never types an Apollo address, and that the server has
// no personal email, phone, write, sequence or email call.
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
import { CAPS, capChange, effectiveCap } from "../core/gateway/policy";
import { mayReport } from "../core/mcp-rules";

// ---- profile: one key, two free reads, nothing else
assert.equal(MCP_SERVERS.apollo.auth, "token");
assert.ok(!usesConnect("apollo") && !isHosted("apollo"));
assert.deepEqual(checkedTools("apollo"), [...Ap.APOLLO_TOOLS], "the key serves the two searches only");
assert.deepEqual([...MCP_SERVERS.apollo.writeTools], [], "no write tools");
assert.deepEqual([...MCP_SERVERS.apollo.reportTools], [Ap.EMAIL_TOOL], "one report tool: the work email lookup code calls after a run");
assert.ok(mayCall("apollo", "apollo_people") && mayCall("apollo", "apollo_saved_contacts") && !mayCall("apollo", "apollo_people_match") && !mayWrite("apollo", "apollo_people"));
assert.ok(mayReport("apollo", Ap.EMAIL_TOOL) && !mayCall("apollo", Ap.EMAIL_TOOL), "the lookup is never a read tool a model is offered");
assert.ok(!CATALOG.some((t) => t.id === Ap.EMAIL_TOOL), "no catalog tool lets a model spend a credit");
assert.match(MCP_SERVERS.apollo.scopes[0], /master key is refused/);
assert.equal(Ap.APOLLO_API, "https://api.apollo.io");
assert.deepEqual(Object.values(Ap.APOLLO_PATHS), ["/api/v1/mixed_people/api_search", "/api/v1/contacts/search", "/api/v1/people/match"], "the two free searches and the one lookup");
assert.ok(Ap.KEY_ENDPOINTS.every((e) => MCP_SERVERS.apollo.scopes[0].includes(e) && MCP_SERVERS.apollo.signInHint!.includes(e)), "the key's three endpoints are named where the owner makes it");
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
const q = new URLSearchParams(Ap.apolloQuery({ tool: "apollo_people", domains: ["a.com", "b.com"], titles: ["buyer"], seniorities: ["owner"], locations: ["Dayton, Ohio"], page: 3 }));
assert.deepEqual(q.getAll("q_organization_domains_list[]"), ["a.com", "b.com"]);
assert.deepEqual([q.get("person_titles[]"), q.get("person_seniorities[]"), q.get("person_locations[]"), q.get("page"), q.get("per_page")], ["buyer", "owner", "Dayton, Ohio", "3", "25"]);
assert.ok(![...q.keys()].some((k) => /reveal|email|phone|waterfall|webhook/.test(k)), "no reveal, email or phone switch is ever sent");

// ---- replies cleaned: named fields only, never an address or phone
const ID = (n: number) => n.toString(16).padStart(24, "0");
const people = Ap.readPeople({ total_entries: 60, people: [
  { id: ID(1), first_name: "Ana", last_name_obfuscated: "Lo***z", title: "Office\nmanager", has_email: true, has_direct_phone: false, email: "ana@x.example", phone: "555", organization: { name: "Acme" } },
  { id: "bad", first_name: "No id" },
] }, 1);
assert.deepEqual(people, { rows: [{ id: ID(1), name: "Ana Lo***z", title: "Office manager", company: "Acme", has_email: true, has_direct_phone: false, place: "" }], total: 60, page: 1, pages: 3 });
assert.ok(!JSON.stringify(people).includes("@") && !JSON.stringify(people).includes("555"), "no address or phone survives");
const contacts = Ap.readContacts({ pagination: { total_entries: 1 }, contacts: [{ id: ID(2), name: "Bo Chen", title: "Buyer", organization_name: "Shop", email: "bo@shop.example", email_status: "verified", city: "Dayton", state: "Ohio" }] }, 1);
assert.deepEqual(contacts.rows, [{ id: ID(2), name: "Bo Chen", title: "Buyer", company: "Shop", has_email: true, email_verified: true, place: "Dayton, Ohio" }]);
assert.ok(!JSON.stringify(contacts).includes("@"), "a saved contact's address never reaches the model");
assert.equal(Ap.readPeople(null, 1).rows.length, 0);
assert.equal(Ap.readPeople({ total_entries: 99999, people: [] }, 1).pages, 20, "pages stop at the page cap");

// ---- the work email lookup (slice 2): verified only, at the lead's own website, inside the caps
assert.deepEqual(Ap.checkEmailArgs({ id: ID(5) }), { id: ID(5) });
assert.ok("problem" in Ap.checkEmailArgs({ id: "x" }) && "problem" in Ap.checkEmailArgs({ id: ID(5), reveal_personal_emails: true }) && "problem" in Ap.checkEmailArgs(null));
const eq = new URLSearchParams(Ap.emailQuery(ID(5)));
assert.deepEqual([eq.get("id"), eq.get("reveal_personal_emails"), eq.get("reveal_phone_number")], [ID(5), "false", "false"], "personal emails and phones switched off by name");
assert.ok(![...eq.keys()].some((k) => /webhook|waterfall/.test(k)));
const person = (p: Record<string, unknown>) => ({ person: { id: ID(5), first_name: "Ana", last_name: "Lopez", title: "Office manager", personal_emails: ["ana@gmail.example"], phone_numbers: [{ raw_number: "555" }], ...p } });
assert.deepEqual(Ap.readWorkEmail(person({ email: "Ana@Acme.example", email_status: "verified" })), { email: "ana@acme.example", name: "Ana Lopez", title: "Office manager" });
assert.equal(Ap.readWorkEmail(person({ email: "ana@acme.example", email_status: "guessed" })), null, "a guessed address is never kept");
assert.equal(Ap.readWorkEmail(person({ email: "email_not_unlocked@domain.com", email_status: "unavailable" })), null);
assert.equal(Ap.readWorkEmail(person({ email: null, email_status: "verified" })), null, "a personal email never stands in");
assert.equal(Ap.readWorkEmail(null), null);
assert.ok(!JSON.stringify(Ap.readWorkEmail(person({ email: "ana@acme.example", email_status: "verified" }))).includes("555"), "no phone survives");
assert.ok(Ap.emailFitsLead("ana@acme.example", "acme.example") && Ap.emailFitsLead("ana@mail.acme.example", "acme.example"));
assert.ok(!Ap.emailFitsLead("ana@gmail.example", "acme.example") && !Ap.emailFitsLead("ana@notacme.example", "acme.example"), "another company's or a free mail address never lands on a lead");
assert.ok(!Ap.emailFitsLead("x@instagram.com", "instagram.com/acme"), "a lead kept by a shared profile has no domain of its own");
assert.deepEqual(Ap.APOLLO_CAPS, { perRun: 25, perDay: 100 });
assert.equal(Ap.lookupsLeft({ perRun: 25, perDay: 100, usedToday: 0, usedThisRun: 0 }), 25);
assert.equal(Ap.lookupsLeft({ perRun: 25, perDay: 100, usedToday: 90, usedThisRun: 4 }), 6, "the day's cap counts this run too");
assert.equal(Ap.lookupsLeft({ perRun: 25, perDay: 100, usedToday: 120, usedThisRun: 0 }), 0, "never below 0");
assert.equal(Ap.lookupsLeft({ perRun: 0, perDay: 100, usedToday: 0, usedThisRun: 0 }), 0, "the owner may switch lookups off");
for (const [k, n] of [["max_apollo_emails_per_run", 25], ["max_apollo_emails_per_day", 100]] as const) {
  assert.ok(CAPS[k].start === n && CAPS[k].limit === n && CAPS[k].looser === "up" && CAPS[k].safest === 0, k);
  assert.ok("refuse" in capChange(k, n, n + 1) && "looser" in capChange(k, n, 3), `${k}: the owner may lower it, never raise it past ${n}`);
  assert.equal(effectiveCap(k, 9999), n, "a bad row is held at the ceiling");
}

// ---- report_leads: the model hands a pick, code finds the address
const leads = CATALOG.find((t) => t.id === "report_leads")!;
const ap = leads.params.find((p) => p.name === "apollo_person");
assert.ok(ap && ap.type === "pick" && ap.kind === "apollo_person" && ap.optional, "a lead names an Apollo person by pick, never by id or address");
const row = (x: Record<string, string | number>) => leads.collect!({ business: "Acme", city: "X", type: "office", website: "https://acme.example", fit_score: 3, fit_reason: "r", subject: "s", body: "b", ...x }, []);
assert.ok("row" in row({ apollo_person: ID(5), apollo_person_label: "Ana L." }));
assert.match(("problem" in (row({ website: "https://instagram.com/acme", apollo_person: ID(5) }) as object) ? (row({ website: "https://instagram.com/acme", apollo_person: ID(5) }) as { problem: string }).problem : ""), /own website/);
assert.ok("problem" in leads.collect!({ business: "B", city: "X", type: "office", website: "https://b.example", fit_score: 3, fit_reason: "r", subject: "s", body: "b", apollo_person: ID(5) }, [{ domain: "acme.example", apollo_person: ID(5) }]), "one person on one lead");
const cat = readFileSync("core/tools/catalog.ts", "utf8");
const deliver = cat.slice(cat.indexOf('id: "report_leads"'), cat.indexOf("// ---- Actions (slice 5)"));
assert.ok(deliver.indexOf("addApolloEmails(") > 0 && deliver.indexOf("addApolloEmails(") < deliver.indexOf("propose({"), "Apollo addresses are saved on the lead before any draft card, which reads the recipient from the lead row");
assert.match(deliver, /!x\.row\.email && x\.row\.apollo_person/, "a lead with an address from its own pages spends no credit");
const runner = readFileSync("core/runner.ts", "utf8");
assert.match(runner.slice(runner.indexOf('if (t.kind === "report" && t.collect)'), runner.indexOf('if (t.kind === "action")')), /row\.kind !== prm\.kind/, "a handed-in pick must be a row of that kind from this run");
const al = readFileSync("core/apollo-leads.ts", "utf8");
assert.ok(/lookupsLeft\(/.test(al) && /max_apollo_emails_per_run/.test(al) && /max_apollo_emails_per_day/.test(al), "caps checked in code before each lookup");
assert.ok(/emailFitsLead\(/.test(al) && /\.is\("email", null\)/.test(al) && /email_source: "apollo"/.test(al), "only a fitting verified address, only onto a lead with none, labelled from Apollo");
assert.ok(!/propose\(|callWriteTool|gmail/i.test(al), "a lookup never sends or drafts");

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
  assert.deepEqual(list.result.tools.map((t) => t.name), [...Ap.APOLLO_TOOLS, Ap.EMAIL_TOOL]);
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
  // the lookup: one POST to people/match with personal emails and phones off, a verified work email back
  calls.length = 0;
  answer = (url) => url.includes("/people/match") ? { status: 200, body: { person: { id: ID(4), name: "Di Ray", title: "Owner", email: "di@cafe.example", email_status: "verified", personal_emails: ["di@home.example"] } } } : wide(url);
  const m = await srv({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: Ap.EMAIL_TOOL, arguments: { id: ID(4) } } }) as { result: { structuredContent: { result: Ap.WorkEmail | null } } };
  assert.deepEqual(m.result.structuredContent.result, { email: "di@cafe.example", name: "Di Ray", title: "Owner" });
  assert.ok(calls.length === 1 && calls[0].method === "POST" && calls[0].url.startsWith(`${Ap.APOLLO_API}/api/v1/people/match?`) && /reveal_personal_emails=false/.test(calls[0].url) && /reveal_phone_number=false/.test(calls[0].url));
  const mBad = await srv({ jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: Ap.EMAIL_TOOL, arguments: { email: "x@y.example" } } }) as { result: { isError: boolean } };
  assert.ok(mBad.result.isError, "the lookup takes an Apollo id only, never an address");
  answer = (url) => url.includes("/people/match") ? { status: 403, body: { error: "forbidden" } } : wide(url);
  const m403 = await srv({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: Ap.EMAIL_TOOL, arguments: { id: ID(4) } } }) as { result: { isError: boolean; content: { text: string }[] } };
  assert.ok(m403.result.isError && /api\/v1\/people\/match ticked/.test(m403.result.content[0].text), "a slice 1 key is told which endpoint to tick");
  answer = () => ({ status: 401, body: { error: "Invalid access credentials." } });
  const bad = await srv({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "apollo_saved_contacts", arguments: {} } }) as { result: { isError: boolean; content: { text: string }[] } };
  assert.ok(bad.result.isError && /^Apollo 401\b/.test(bad.result.content[0].text), "a 401 reads as Apollo 401, so integrations/mcp.ts pauses the connection");

  // the server's text: no enrichment, write, sequence or email call, and only the client reaches it
  const src = readFileSync("integrations/apollo-server.ts", "utf8").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assert.ok(!/bulk_match|organizations\/enrich|emailer|sequences|\/contacts"|\/contacts\/\$|"DELETE"|"PUT"|"PATCH"|reveal_|webhook|waterfall/.test(src), "no bulk or org enrichment, write, sequence, email call or reveal switch (the lookup's are fixed in core/apollo-rules.ts)");
  assert.match(src, /redirect: "error"/);
  assert.match(readFileSync("integrations/mcp.ts", "utf8"), /HubSpot\|Apollo\|Browserbase\) 401/, "a refused key pauses the connection");
  console.log("apollo: ok");
})().catch((e) => { console.error(e); process.exit(1); });
