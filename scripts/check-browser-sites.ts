// Sites and sign-ins (docs/browser.md, agents browse the web slice 2): the reach rule, a signed-in site opened signed in
// by every job step (decided 2026-12-18), a signed-in browser staying on its site, the switch cap, the Sites tab words, and the
// wiring (table, tenancy, owner-only actions, the sealed sign-in opened only in integrations/mcp.ts, Browserbase
// reached only from integrations/browser-server.ts). No database, no network: a run's browser is driven with a fake
// server.
// Run: npm run check:browser-sites
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import {
  LEFT_SITE, OFF_REACH, SIGNED_IN_USES, SITE_CAPS, allowedHosts, navAllowed, onSite, planOpen, reachAllows, reachLine,
  readReach, readSiteRow, roomForSite, signInFor, siteHost, siteOf, siteView, type SiteRow,
} from "../core/browser-site-rules";
import { TENANT_TABLES } from "../core/tenancy";
import { runBrowser } from "../core/tools/browser";
import { browserCost } from "../core/browser-rules";
import { CONNECTIONS } from "../dashboard/connections";
import { tabOf } from "../core/connection-tools-rules";

const read = (f: string) => readFileSync(f, "utf8");
let n = 0;
const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
const eq = <T>(a: T, b: T, m: string) => { assert.deepEqual(a, b, m); n++; };

// ---- A site the owner typed
eq(siteHost("https://www.Shop.Example.com/login?x=1"), { host: "shop.example.com" }, "address cut to its host, www. dropped");
eq(siteHost("wholesale.example-supplier.com"), { host: "wholesale.example-supplier.com" }, "bare host");
for (const bad of ["", "localhost", "10.0.0.1", "http://192.168.1.1", "https://user:pw@site.com", "site.com:8443", "ftp://site.com", "intranet.local", "nodot", "javascript:alert(1)"]) {
  ok("problem" in siteHost(bad), `refused: ${bad || "(empty)"}`);
}

// ---- On a site, the most specific site, and who opens it signed in
const sites: SiteRow[] = [
  { host: "supplier.com", status: "signed_in", signedInAt: "2026-12-09T10:00:00Z", canSend: true },
  { host: "orders.supplier.com", status: "signed_in", signedInAt: null, canSend: false },
  { host: "market.example.org", status: "expired", signedInAt: null, canSend: false },
  { host: "directory.org", status: "none", signedInAt: null, canSend: false },
];
ok(onSite("supplier.com", "supplier.com") && onSite("www.supplier.com", "supplier.com") && onSite("a.b.supplier.com", "supplier.com"), "a site and names under it");
ok(!onSite("evilsupplier.com", "supplier.com") && !onSite("supplier.com.evil.io", "supplier.com"), "a look-alike isn't on the site");
eq(siteOf("orders.supplier.com", sites)?.host, "orders.supplier.com", "the most specific site wins");
eq(siteOf("shop.supplier.com", sites)?.host, "supplier.com", "a name under a site");
eq(siteOf("other.com", sites), null, "not listed");
eq(signInFor("supplier.com", sites), "supplier.com", "a signed-in site opens signed in, for every job step (decided 2026-12-18)");
eq(signInFor("www.supplier.com", sites), "supplier.com", "a name under it too");
eq(signInFor("orders.supplier.com", sites), "orders.supplier.com", "the more specific site's own sign-in");
eq(signInFor("market.example.org", sites), null, "an expired sign-in isn't used");
eq(signInFor("directory.org", sites), null, "not signed in");
eq(signInFor("other.com", sites), null, "not listed");
{ const r = read("core/browser-site-rules.ts"), at = r.indexOf("export function signInFor"); ok(at > 0 && !/agent/i.test(r.slice(at, r.indexOf("\n}\n", at))), "no per-step pick decides the sign-in"); }

// ---- Reach
ok(reachAllows("anything.com", "any", sites), "any public site");
ok(reachAllows("www.directory.org", "only", sites) && !reachAllows("anything.com", "only", sites), "only the listed sites");
eq(readReach("only"), "only", "reach setting"); eq(readReach(undefined), "any", "reach starts at any"); eq(readReach("all"), "any", "unknown reach reads as any");
eq(allowedHosts("supplier.com", "any", sites), ["supplier.com"], "a signed-in browser stays on its site");
eq(allowedHosts(null, "only", sites), sites.map((s) => s.host), "only these sites: the list");
eq(allowedHosts(null, "any", sites), null, "any public site: no list");
ok(navAllowed("x.com", null) && navAllowed("www.supplier.com", ["supplier.com"]) && !navAllowed("x.com", ["supplier.com"]), "page changes held to the list");

// ---- Planning a page open
const plan = (host: string, current: string | null | undefined, switches = 0, reach: "any" | "only" = "any") => planOpen({ host, reach, sites, current, switches });
eq(plan("supplier.com", undefined), { site: "supplier.com", reopen: false }, "first page on a signed-in site opens signed in");
eq(plan("news.com", undefined), { site: null, reopen: false }, "first page elsewhere opens signed out");
eq(plan("www.supplier.com", "supplier.com"), { site: "supplier.com", reopen: false }, "same site, same browser");
eq(plan("news.com", "supplier.com"), { site: null, reopen: true }, "leaving a signed-in site opens a fresh signed-out browser");
eq(plan("supplier.com", null), { site: "supplier.com", reopen: true }, "coming to a signed-in site from signed out switches browsers");
eq(plan("market.example.org", null), { site: null, reopen: false }, "an expired site stays signed out");
eq(plan("news.com", "supplier.com", SITE_CAPS.switches), { refuse: `At most ${SITE_CAPS.switches} switches between signed-in and signed-out sites a run.` }, "switch cap");
eq(plan("news.com", null, 0, "only"), { refuse: OFF_REACH }, "only these sites refuses others");

// ---- Caps
ok(roomForSite(SITE_CAPS.sites - 1) && !roomForSite(SITE_CAPS.sites), "sites cap");

// ---- The Sites tab's words
eq(siteView(sites[0]), { host: "supplier.com", signed: "Signed in Dec 9", tone: "ok", uses: SIGNED_IN_USES, act: "Forget", forms: "Yes", canSend: true }, "signed-in row: every job step uses it");
eq(siteView(sites[2]).act, "Sign in again", "expired row asks to sign in again");
eq(siteView(sites[2]).signed, "Sign-in expired", "expired words");
eq(siteView(sites[2]).uses, "—", "an expired sign-in is used by no one");
eq(siteView(sites[3]), { host: "directory.org", signed: "Not signed in", tone: "plain", uses: "—", act: "Sign in", forms: "No", canSend: false }, "listed, not signed in");
ok(/Only the 4 sites below/.test(reachLine("only", 4)) && /Any public site/.test(reachLine("any", 4)), "reach lines");
eq(readSiteRow({ host: "supplier.com", status: "signed_in", signed_in_at: null }), { host: "supplier.com", status: "signed_in", signedInAt: null, canSend: false }, "row read");
eq(readSiteRow({ host: "Bad Host", status: "none" }), null, "a bad host row is skipped");
eq(readSiteRow({ host: "x.com", status: "weird" })?.status, "none", "unknown status reads as none");
// the Sites tab has no per-step picker any more; the old pick action is gone
const sitesPanel = read("dashboard/components/browserSitesPanel.tsx");
ok(!/sitePicks|wsb-picks|aria-pressed=\{picks/.test(sitesPanel) && !/export async function sitePicks/.test(read("dashboard/browserSiteActions.ts")), "no per-step picker on Sites");
ok(/Every job step that looks at web pages, in every job, opens/.test(sitesPanel), "the row says every job step opens it signed in");

async function runs() {
// ---- A run's browser: which browser opens, and when it switches (fake server)
async function drive(agentId: string, reach: "any" | "only", steps: { member: string; input: Record<string, unknown> }[], reply: (tool: string, a: Record<string, unknown>) => unknown = () => ({ text: "ok", tabs: [], ms: 1000 })) {
  const calls: { tool: string; a: Record<string, unknown> }[] = [];
  const b = runBrowser({
    runId: null, agentId, step: () => {}, org: async () => "org-1", sites: async () => ({ reach, sites }),
    call: (async (_id: string, tool: string, a: Record<string, unknown>) => { calls.push({ tool, a }); return tool === "browser_close" ? { ms: 2000 } : reply(tool, a); }) as never,
  });
  const out = [];
  for (const s of steps) out.push(await b.act(s.member, s.input));
  const cost = await b.close();
  return { calls, out, cost };
}
await (async () => {
  const r = await drive("kit", "any", [
    { member: "navigate", input: { url: "https://supplier.com/orders" } },
    { member: "get_page_text", input: {} },
    { member: "navigate", input: { url: "https://news.com/" } },
  ]);
  const opens = r.calls.filter((c) => c.tool === "browser_open");
  eq(opens.length, 2, "two browsers: signed in, then signed out");
  eq(opens[0].a.site, "supplier.com", "first open asks for the site's sign-in");
  ok(!("agent" in opens[0].a), "no agent rides along: the sign-in is the business's, checked again in integrations/mcp.ts");
  eq(opens[0].a.allow, ["supplier.com"], "signed in, it may only go to its site");
  ok(!("context" in opens[0].a), "the runner never passes a sign-in itself");
  eq(opens[1].a.site, null, "after leaving, signed out");
  eq(opens[1].a.allow, null, "signed out with any public site: no list");
  eq(r.calls.filter((c) => c.tool === "browser_close").length, 2, "the signed-in browser closed before the switch, the other at the end");
  eq(r.cost, browserCost(4000), "both browsers' time counted");
})();
await (async () => {
  const r = await drive("nova", "any", [{ member: "navigate", input: { url: "https://supplier.com/" } }]);
  eq(r.calls.find((c) => c.tool === "browser_open")?.a.site, "supplier.com", "any other step opens the signed-in site signed in too");
})();
await (async () => {
  const r = await drive("kit", "only", [{ member: "navigate", input: { url: "https://news.com/" } }, { member: "navigate", input: { url: "https://directory.org/" } }]);
  ok(!r.out[0].ok && JSON.stringify(r.out[0].content).includes("only at the sites listed"), "only these sites refuses before the browser opens");
  const open = r.calls.find((c) => c.tool === "browser_open");
  eq(open?.a.allow, sites.map((s) => s.host), "the browser's page changes held to the list too");
})();
await (async () => {
  // a sign-in that can't be opened: the run looks signed out instead of failing
  const r = await drive("kit", "any", [{ member: "navigate", input: { url: "https://supplier.com/" } }], (tool, a) => {
    if (tool === "browser_open" && a.site) throw new Error("The saved sign-in can't be opened");
    return { text: "ok", tabs: [], ms: 500 };
  });
  const opens = r.calls.filter((c) => c.tool === "browser_open");
  eq(opens.map((o) => o.a.site), ["supplier.com", null], "falls back to signed out");
  ok(r.out[0].ok, "the page still opens");
})();
await (async () => {
  // the site asks to sign in again: the model is told, and the sign-in is marked expired (best effort)
  const r = await drive("kit", "any", [{ member: "navigate", input: { url: "https://supplier.com/" } }], (tool) => (tool === "browser_act" ? { text: "Now on login", tabs: [], signedOut: true, ms: 100 } : {}));
  ok(JSON.stringify(r.out[0].content).includes("looks expired"), "the model hears the sign-in looks expired");
})();
await (async () => {
  const many = Array.from({ length: SITE_CAPS.switches + 2 }, (_, i) => ({ member: "navigate", input: { url: i % 2 ? "https://news.com/" : "https://supplier.com/" } }));
  const r = await drive("kit", "any", many);
  eq(r.calls.filter((c) => c.tool === "browser_open").length, SITE_CAPS.switches + 1, "switches stop at the cap");
  ok(!r.out[r.out.length - 1].ok, "the call past the cap is refused");
})();

}

// ---- The server: guard, sign-in only by args checked there, no recording, never saved back by agents
const server = read("integrations/browser-server.ts");
ok(/navAllowed\(host, s\.allow\)/.test(server), "the guard holds page changes to the allowed hosts");
const rules = read("core/browser-rules.ts");
ok(/sessionBody\(\{ seconds: SESSION_SECONDS, context: w\.context \}/.test(server) && /context: \{ id: o\.context, persist: false \}/.test(rules), "an agent's browser never saves back to the sign-in");
ok(/persist: true/.test(server.slice(server.indexOf("export async function startLiveSignIn"))), "the owner's live browser saves the sign-in");
{
  const live = server.slice(server.indexOf("export async function startLiveSignIn"));
  ok(/live: opened \? `\$\{live\}.*navbar=false` : live/.test(live) && /let opened = false;/.test(live) && /if \(keepAlive &&/.test(live), "without keepAlive (Free plan) the site isn't opened, so the live view keeps Browserbase's navbar to type the address");
  ok(read("dashboard/components/browserSitesPanel.tsx").includes("sheet.opened ? \"\" : `Type ${sheet.host} in the bar at the top"), "the sheet tells the owner to type the address when the page wasn't opened");
}
ok(/browserSettings: \{ recordSession: false/.test(server) && /recordSession: false, solveCaptchas: false/.test(rules), "no browser is recorded");
ok(/logSession: false/.test(server), "the owner's sign-in browser isn't logged");
ok(/allow: site \? \[site\] : list/.test(server), "a signed-in browser's list is its site alone");
ok(/const context = site && /.test(server), "a sign-in only with a site");
ok(server.includes("LEFT_SITE") && LEFT_SITE.length > 0, "leaving the site is said plainly");
const liveHost = /\^https:\\\/\\\/\(\?:\[a-z0-9-\]\+\\\.\)\*browserbase\\\.com\\\//;
ok(liveHost.test(server), "the live view must be Browserbase's own address, not a look-alike");

// ---- integrations/mcp.ts: the sealed sign-in, opened only there, only while the site is signed in
const mcp = read("integrations/mcp.ts");
ok(/const rest = \{ \.\.\.args \};\n  delete rest\.context;/.test(mcp), "a caller's own sign-in is dropped");
ok(/signInFor\(rest\.site, \[view\]\) !== rest\.site/.test(mcp), "the site's sign-in is checked again before it opens");
ok(/sealSecret\(\{ context: started\.context \}\)/.test(mcp), "the Context id is sealed in the vault");
const sealedUsers = execFileSync("git", ["grep", "--untracked", "-l", "context_sealed", "--", "*.ts", "*.tsx", ":!scripts/**"], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
eq(sealedUsers.sort(), ["core/browser-sites.ts", "integrations/mcp.ts"], "only integrations/mcp.ts reads the sealed sign-in (core/browser-sites.ts only checks it is gone)");
ok(!/select\([^)]*context_sealed/.test(read("core/browser-sites.ts")), "core/browser-sites.ts never selects the sealed sign-in");
const bbUsers = execFileSync("git", ["grep", "--untracked", "-l", "api.browserbase.com", "--", "*.ts", "*.tsx", ":!scripts/**", ":!core/mcp-rules.ts"], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
eq(bbUsers, ["integrations/browser-server.ts"], "only the server calls Browserbase");

// ---- Table, tenancy, owner-only actions, the tab
const mig = read("supabase/migrations/20270217090000_browser_sites.sql");
ok(/org_id uuid not null references orgs\(id\)/.test(mig) && /enable row level security/.test(mig) && /create policy org_rows on browser_sites/.test(mig), "browser_sites has org_id, RLS and org_rows");
ok(/unique \(org_id, host\)/.test(mig) && /cardinality\(agents\) <= 20/.test(mig), "one row per site (the agents column is left over from per-site picks, unused since 2026-12-18)");
ok((TENANT_TABLES as readonly string[]).includes("browser_sites"), "browser_sites in TENANT_TABLES");
const acts = read("dashboard/browserSiteActions.ts");
const exported = acts.split("export async function ").slice(1).map((body) => [body, body.slice(0, body.indexOf("(")), body.split("\n")[1] ?? ""] as const);
ok(exported.length === 7, "seven actions (slice 3 added Can send forms; the per-site picks went 2026-12-18)");
for (const m of exported) {
  ok(/await asRole\("owner"\)/.test(m[2]), `${m[1]} is owner only`);
  ok(new RegExp(`export async function ${m[1]}[\\s\\S]*?await audit\\(me,`).test(acts), `${m[1]} is logged on Audit`);
}
ok(!/callWriteTool|core\/gateway/.test(acts), "no action sends anything");
const web = CONNECTIONS.find((c) => c.id === "web");
ok(web?.sites === true, "Web has the Sites tab");
eq(tabOf("sites"), "sites", "the tab reads from ?tab=sites");
const panel = read("dashboard/components/browserSitesPanel.tsx");
ok(/sandbox="allow-same-origin allow-scripts"/.test(panel) && /referrerPolicy="no-referrer"/.test(panel), "the live view frame is sandboxed");
ok(!/router\.refresh/.test(panel), "no router.refresh after actions");
ok(!/browser-site-rules|custom-mcp-rules/.test(panel), "the client part imports no server-side rules");

runs().then(() => console.log(`check:browser-sites ok (${n} checks)`), (e) => { console.error(e); process.exit(1); });
