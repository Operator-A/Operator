// Jobs preflight (docs/job-maps.md, fix 2026-12-13): a tool counts as connected exactly when its sign-ins are set up.
// The Browser's key (need `browser`) once read as never connected, so every job step with Look at web pages or Fill and
// send a form was stopped although Web showed Connected. Checks: every need in the catalog maps to a sign-in or a known
// app setting; an action also needs the gateway's write sign-in that applies it; preflight folds tools behind one missing
// sign-in into one row whose button opens that connection's Sign-ins tab and comes back to the job; a form step needs a
// site marked Can send forms.
// Run: npm run check:preflight-tools
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NEED_SIGNIN, toolGaps, writeSignIns } from "../core/tool-gap-rules";
import { EDIT_MAP_HREF, FORM_SITES_HREF, RELOAD_HREF, preflight, readMap, withBack, type Catalog } from "../core/jobmap-rules";
import { TOOL_LIST } from "../core/tools/catalog";
import { BROWSER_SUBMIT_GRANT } from "../core/browser-form-rules";
import { MCP_SERVERS } from "../core/mcp-rules";
import { customToolId } from "../core/custom-mcp-rules";
import { hostedToolId, isAddedToolId } from "../core/hosted-tool-rules";

// a saved map: the owner's save gives each step its doer (preflight stops a map with none)
const saved = <M extends { steps: readonly object[] }>(m: M): M => ({ ...m, steps: m.steps.map((s, i) => ({ ...s, doer: `s_t${i}`, doerB: `s_tb${i}` })) });


const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const APP_SETTINGS = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "RESEND_API_KEY", "BRIEF_FROM"];
const SIGN_INS = [...Object.keys(MCP_SERVERS), "email", "claude", "web", "supabase", "vault"];
const all = Object.fromEntries(SIGN_INS.map((k) => [k, true])) as Record<string, boolean>;
const none = Object.fromEntries(SIGN_INS.map((k) => [k, false])) as Record<string, boolean>;
const settings = Object.fromEntries(APP_SETTINGS.map((k) => [k, "x"]));

// every need is a sign-in or an app setting: nothing in the catalog can be "never connected"
for (const t of TOOL_LIST) for (const n of t.needs) {
  assert.ok(NEED_SIGNIN[n] || n in MCP_SERVERS || APP_SETTINGS.includes(n), `${t.id} needs ${n}, which no sign-in or setting answers`);
}
for (const t of TOOL_LIST) {
  assert.deepEqual(toolGaps(t, all as never, settings), [], `${t.id} is ready when everything is set up`);
  if (t.needs.length) assert.ok(toolGaps(t, none as never, {}).length > 0, `${t.id} isn't ready with nothing set up`);
}
// every action any agent may be given has a write sign-in that applies it
for (const t of TOOL_LIST.filter((x) => x.kind === "action" && x.becomes)) assert.ok(writeSignIns(t.becomes).length > 0, `${t.id} has a write sign-in`);

const tool = (id: string) => TOOL_LIST.find((t) => t.id === id)!;
// the Browser: its own sign-in, not Web's Claude check
assert.deepEqual(toolGaps(tool("browser_look"), { ...none, browser: true } as never, settings), []);
assert.deepEqual(toolGaps(tool(BROWSER_SUBMIT_GRANT), { ...none, browser: true } as never, settings), []);
assert.equal(toolGaps(tool("browser_look"), { ...all, browser: false } as never, settings)[0].signIn, "browser");
// an action needs the gateway's own write sign-in: Klaviyo reads alone can't make a campaign draft
assert.equal(toolGaps(tool("klaviyo_campaign_draft"), { ...all, klaviyo_drafts: false } as never, settings)[0]?.signIn, "klaviyo_drafts");
assert.deepEqual(toolGaps(tool("mercury_propose_annotation"), { ...all, mercury_files: false } as never, settings), [], "either Mercury write sign-in applies an annotation");

// preflight: one row per fix, its button names the connection, a form step needs a site that can send
const cat: Catalog = { tools: { browser_look: { kind: "read", label: "Look at web pages" }, browser_submit: { kind: "action", label: "Fill and send a form" } }, models: new Set(["claude-opus-5-5"]) };
const { map, problems } = readMap({ title: "Web", steps: [{ title: "Look", kind: "action", model: "claude-opus-5-5", instructions: "Look.", tools: ["browser_look"], action: "browser_submit" }] }, cat);
assert.deepEqual(problems, []);
const fix = { conn: "Web", what: "the Browser sign-in on Web", href: "/connections/web?tab=signins" };
const facts = { modelsReady: new Set(["claude-opus-5-5"]), realRunsOn: true, formTools: new Set([BROWSER_SUBMIT_GRANT]) };
const off = preflight(saved(map), { ...facts, connected: new Set<string>(), fixes: { browser_look: fix, browser_submit: fix }, formSites: 1 }, false, cat);
assert.equal(off.length, 1, "two tools behind one sign-in are one row");
assert.equal(off[0].step, 1);
assert.match(off[0].why, /Look at web pages and Fill and send a form need the Browser sign-in on Web/);
assert.deepEqual(off[0].fix, { label: "Connect Web", href: "/connections/web?tab=signins" });
assert.deepEqual(preflight(saved(map), { ...facts, connected: new Set(["browser_look", "browser_submit"]), formSites: 1 }, false, cat), [], "connected and a site that can send: it starts");
const noSite = preflight(saved(map), { ...facts, connected: new Set(["browser_look", "browser_submit"]), formSites: 0 }, false, cat);
assert.equal(noSite.length, 1);
assert.equal(noSite[0].fix.href, FORM_SITES_HREF, "no site marked Can send forms: opens Web's Sites tab");
// a tool this version has no name for (an open page answered by the version before an update): reload, not "isn't connected"
{
  const lost = (id: string) => preflight({ ...saved(map), steps: saved(map).steps.map((s) => ({ ...s, kind: "model", tools: [id] })) } as never, { ...facts, connected: new Set<string>(), formSites: 1 }, true, cat);
  const old = lost("calc_new_thing");
  assert.equal(old.length, 1);
  assert.match(old[0].why, /may be out of date/);
  assert.doesNotMatch(old[0].why, /calc_new_thing|isn't connected/, "no raw id, and no connection to blame");
  assert.deepEqual(old[0].fix, { label: "Reload the page", href: RELOAD_HREF });
  // a server's tool that was turned off or removed: the map, not a reload
  for (const id of [customToolId("c_ab12cd34", "list_things"), hostedToolId("mercury", "getAccounts")!]) {
    assert.ok(isAddedToolId(id), id);
    const [p, ...rest] = lost(id);
    assert.equal(rest.length, 0);
    assert.match(p.why, /turned off or removed/);
    assert.ok(!p.why.includes(id));
    assert.equal(p.fix.href, EDIT_MAP_HREF);
  }
  for (const t of TOOL_LIST) assert.ok(!/^[ch]_[a-z0-9_]+?__/.test(t.id), `${t.id} never reads as a server's tool`);
}
// back to the job after the fix
const id = "9f928e0b-b793-415c-9fde-3f1c0e07bb78";
assert.equal(withBack("/connections/web?tab=signins", id), `/connections/web?tab=signins&back=${encodeURIComponent(`/jobs/${id}`)}`);
assert.equal(withBack("?practice=1", id), "?practice=1");
assert.equal(withBack("/connections", "not-an-id"), "/connections");

// wiring: the menus and preflight use the same answer, and the dialog's buttons come back to the job
assert.match(read("dashboard/builder.ts"), /connected: toolGaps\(t, h, SETTINGS\)\.length === 0/);
assert.match(read("dashboard/jobmaps.ts"), /fixes: \{ \.\.\.toolFixes\(h\), \.\.\.addedFixes\(custom\) \}/);
assert.doesNotMatch(read("dashboard/jobmaps.ts"), /href: [^\n]*"\/connections"/, "a tool's button opens one connection, never the whole list");
assert.match(read("dashboard/components/jobsClient.tsx"), /p\.fix\.href === RELOAD_HREF \? <button[^\n]*window\.location\.assign/, "Reload the page loads it in full, not a client navigation");
assert.match(read("dashboard/jobmaps.ts"), /formTools: new Set\(\[BROWSER_SUBMIT_GRANT\]\)/, "preflight knows the form tool from the catalog");
assert.match(read("dashboard/components/jobsClient.tsx"), /withBack\(p\.fix\.href, jobId\)/);
console.log("check:preflight-tools ok");
