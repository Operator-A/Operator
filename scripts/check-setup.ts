// First-run setup (docs/setup.md, task-first onboarding slice 3, decided 2026-11-30; tools-first onboarding slice 1,
// decided 2026-12-06; slice 2 Your AI; ends on Your first job, decided 2026-12-13): Your tools, Your AI, Brand book, Your
// first job, then the job editor. Checks the setup row, the snapshot's run and the wiring.
// Pure: reads files, no database. Run: npm run check:setup
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import {
  FACT_TOPICS, NAME_MAX, NO_SETUP, SETUP_AGENT, SETUP_TEMPLATE, STAGES, STAGE_WORDS,
  cleanFact, cleanName, cleanSite, factsLine, needsSetup, readSetupState, readStage,
  brandStepOpen, readUses, setupRunBlock, stageOf, stageProgress,
} from "../core/setup-rules";
import { AI_APPS, aiNote, aiSteps, aiWho } from "../core/ai-connect-rules";
import { businessLines } from "../core/business-rules";
import { SETUP_PACK } from "../core/packs";
import { modelDef } from "../integrations/models";
import { CACHE_READ, CACHE_WRITE, costUsd } from "../integrations/anthropic";
import { TILE_BY_ID, TOOL_TILES, setupConnectHref } from "../core/tools-step-rules";

const read = (f: string) => readFileSync(f, "utf8");
const problem = (r: unknown) => (r && typeof r === "object" && "problem" in r ? (r as { problem: string }).problem : null);

// ---- facts: agents read known facts only, as background
assert.equal(cleanFact("  Sells   candles.\n "), "Sells candles");
assert.equal(cleanFact("a\u0000b"), "a b", "control characters go");
assert.equal(cleanFact(""), null);
const facts = [{ topic: "sells" as const, text: "Candles", state: "known" as const }, { topic: "channels" as const, text: "From a page", state: "suggested" as const }];
const line = factsLine(facts)!;
assert.match(line, /Sells: Candles/);
assert.doesNotMatch(line, /From a page/, "an old suggestion never counts");
assert.match(line, /never a claim about a product/);
assert.equal(factsLine([facts[1]]), null);
assert.match(businessLines({ name: "Acme", about: null, ownerName: null, facts: line }), /You work for Acme\. What the business has told us/);
assert.doesNotMatch(businessLines({ name: "Acme", about: null, ownerName: null }), /told us/);
{
  const mig = readdirSync("supabase/migrations").find((f) => f.endsWith("_business_facts.sql"))!;
  const topics = [...(/topic in \(([^)]*)\)/.exec(read(`supabase/migrations/${mig}`))?.[1] ?? "").matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual(topics, [...FACT_TOPICS], "business_facts.topic allows exactly FACT_TOPICS");
}

// ---- Your tools: a name and, if given, a website (kept as words, never fetched)
assert.equal(cleanName("  Acme\n Candles "), "Acme Candles");
assert.match(problem(cleanName("   "))!, /name/);
assert.match(problem(cleanName("x".repeat(NAME_MAX + 1)))!, /at most 80/);
assert.equal(cleanName("x".repeat(NAME_MAX)), "x".repeat(NAME_MAX));
assert.equal(cleanSite(""), null, "the website is optional");
assert.equal(cleanSite("https://Acme-Candles.com/"), "acme-candles.com");
assert.equal(cleanSite("http://shop.acme.co.uk/pages/about?ref=x#top"), "shop.acme.co.uk/pages/about", "query and fragment dropped");
for (const bad of ["not a site", "javascript:alert(1)", "acme", "https://", "a b.com", "x".repeat(201) + ".com", "acme.com/<script>"]) assert.ok(problem(cleanSite(bad)), `refused: ${bad.slice(0, 30)}`);

// ---- the steps: one on screen at a time, kept in the setup row
assert.deepEqual([...STAGES], ["key", "tools", "ai", "brand", "job"], "the AI key first (decided 2026-12-16), the tools, your AI app, the brand book, then your first job (decided 2026-12-13)");
assert.deepEqual(STAGES.map((s) => STAGE_WORDS[s]), ["Your AI key", "Your tools", "Your AI app", "Your handbook", "Your first job"], "the brand book step is Your handbook (handbook slice 1)");
assert.deepEqual(STAGES.map(stageProgress), [10, 30, 50, 70, 90]);
assert.equal(stageOf("brand"), "4 of 5", "the walk's top line in setup");
assert.equal(stageOf("key"), "1 of 5"); assert.equal(stageOf("tools"), "2 of 5"); assert.equal(stageOf("job"), "5 of 5");
assert.equal(readStage("key"), "key"); assert.equal(readStage("tools"), "tools", "a business already on Your tools stays there");
assert.equal(brandStepOpen({ done: false, stage: "key" }), false);
assert.equal(readStage("ai"), "ai"); assert.equal(readStage("job"), "job");
assert.equal(readStage("tasks"), "job", "a business left on the old Pick your tasks opens on Your first job");
assert.equal(readStage("first"), "job", "and one left on the old First run");
assert.equal(brandStepOpen({ done: false, stage: "ai" }), false, "Finish later never moves a founder on Your AI");

// ---- Your AI (tools-first onboarding slice 2): click by click for each app, naming the business
assert.deepEqual([...AI_APPS], ["claude", "chatgpt"]);
for (const app of AI_APPS) {
  const st = aiSteps(app, "Acme Candles");
  assert.equal(st.length, 4, `${app}: four steps`);
  assert.match(st.at(-1)!, /names Acme Candles and tap Allow/, `${app}: check the sign-in names the business, then Allow`);
  assert.ok(st.some((x) => /paste the address below/.test(x)), `${app}: paste the address`);
  assert.match(aiSteps(app, "  ").at(-1)!, /names your business/, `${app}: a business with no name yet`);
}
assert.match(aiSteps("claude", "x")[0], /Settings, then Connectors, and tap Add custom connector/);
assert.match(aiSteps("chatgpt", "x")[0], /Plugins, tap the plus button, then Add custom MCP server/);
assert.equal(aiNote("claude"), null);
assert.match(aiNote("chatgpt")!, /Business, Enterprise or Edu/, "ChatGPT's plan limit is said up front");
assert.equal(aiWho("Claude"), "Claude"); assert.equal(aiWho("claude.ai"), "Claude"); assert.equal(aiWho("ChatGPT"), "ChatGPT"); assert.equal(aiWho("OpenAI connector"), "ChatGPT");
assert.equal(aiWho("Cursor"), "Your AI", "another app is named plainly, never by its own words"); assert.equal(aiWho(null), null); assert.equal(aiWho(""), null);
assert.doesNotMatch(read("core/ai-connect-rules.ts"), /^import /m, "the rules stay pure: no imports");
for (const old of ["welcome", "business", "company", undefined, null, "", 2, { stage: "tasks" }, "Job"]) assert.equal(readStage(old), "key", `an old or unknown step (${String(old)}) opens on Your AI key`);
// the tools ticked: known tiles only, each once, in tile order
assert.deepEqual(readUses(["klaviyo", "shopify", "shopify", "nope", 3, null]), ["shopify", "klaviyo"]);
assert.deepEqual(readUses("shopify"), []); assert.deepEqual(readUses(undefined), []);
assert.deepEqual(readUses({ 0: "shopify" }), []); assert.deepEqual(readUses([]), []); assert.deepEqual(readUses(["nope", "x"]), []);
assert.deepEqual(readSetupState({ uses: ["meta", "x"] }).uses, ["meta"]);
assert.deepEqual(NO_SETUP.uses, []);
// where a tile's Connect goes from setup: a sign-in comes back to /start, a key is pasted on Connections, Shopify's form is here
assert.equal(setupConnectHref(TILE_BY_ID.shopify), null, "Shopify's key form is drawn on /start");
assert.equal(setupConnectHref(TILE_BY_ID.klaviyo), "/connections/klaviyo/connect?from=start");
assert.equal(setupConnectHref(TILE_BY_ID.mercury), "/connections/mercury/connect?from=start");
assert.equal(setupConnectHref(TILE_BY_ID.analytics), "/connections/ga4/connect?from=start");
assert.equal(setupConnectHref(TILE_BY_ID.analytics, true), "/connections?c=ga4&from=start", "a property to pick is picked on Connections");
for (const id of ["stripe", "mailchimp", "hubspot", "woo"] as const) assert.equal(setupConnectHref(TILE_BY_ID[id]), `/connections?c=${TILE_BY_ID[id].mcp}&from=start`, `${id}'s key is pasted on Connections`);
for (const t of TOOL_TILES) { const h = setupConnectHref(t); assert.ok(h === null || /^\/connections[/?]/.test(h), `${t.id}: Connect stays inside OPERATOR`); }
// the walk counts as setup only while setup's Brand book step is open
assert.equal(brandStepOpen({ done: false, stage: "brand" }), true);
assert.equal(brandStepOpen({ done: false, stage: "job" }), false);
assert.equal(brandStepOpen({ done: false, stage: "tools" }), false, "Finish later never moves a founder on Your tools");
assert.equal(brandStepOpen({ done: true, stage: "brand" }), false, "after setup the walk is just the walk");
assert.equal(readStage("brand"), "brand");

// ---- the setup row reads back checked
assert.deepEqual(readSetupState(null), NO_SETUP);
assert.deepEqual(readSetupState("junk"), NO_SETUP);
assert.equal(readSetupState({ stage: "company" }).stage, "key", "a business mid-interview starts again on Your AI key");
assert.equal(readSetupState({ stage: "welcome" }).stage, "key", "a business on the old Welcome opens on Your AI key");
assert.equal(NO_SETUP.stage, "key", "a new business starts on Your AI key");
assert.deepEqual(Object.keys(NO_SETUP).sort(), ["done", "plans", "skipped", "stage", "uses"], "the picks, store counts and first run left with the agents");
{
  const old = readSetupState({ done: true, offer: true, wrapUp: true, stage: "first", picked: [{ task: "orders-recap", agent: "order_recap" }], store: { orders: 3 }, firstJob: { agentId: "order_recap", at: "2026-11-30T20:00:00Z" }, uses: ["shopify"] });
  assert.deepEqual(old, { done: true, stage: "job", skipped: [], plans: {}, uses: ["shopify"] }, "an older row's picks, counts and first run are ignored");
}
assert.equal(readSetupState({ done: "yes" }).done, false, "only true finishes setup");

// ---- who goes to setup: a new business, never one with a crew
assert.equal(needsSetup({ done: false, departments: 0, agentIds: [] }), true, "a brand-new business");
assert.equal(needsSetup({ done: false, departments: 0, agentIds: [SETUP_AGENT] }), true, "only Avery, from the snapshot");
assert.equal(needsSetup({ done: false, departments: 2, agentIds: [SETUP_AGENT, "cfo"] }), false, "a business with a crew never");
assert.equal(needsSetup({ done: false, departments: 0, agentIds: ["scratch"] }), false, "an agent the owner built: not new");
assert.equal(needsSetup({ done: true, departments: 0, agentIds: [SETUP_AGENT] }), false);
assert.equal(needsSetup({ done: false, departments: 0, agentIds: [SETUP_AGENT, "s_ab12cd34"] }), true, "a job step's hidden doer doesn't end setup");
assert.equal(needsSetup({ done: false, departments: 0, agentIds: ["sales_bot"] }), false, "only the s_ prefix is a step's doer");

// ---- the one setup run: the store snapshot, under the Chief of Staff, before any department
assert.equal(setupRunBlock({ agentId: SETUP_AGENT, departments: 0 }), null, "the snapshot, before any department");
assert.ok(setupRunBlock({ agentId: SETUP_AGENT, departments: 2 }), "never once departments exist");
assert.ok(setupRunBlock({ agentId: "order_recap", departments: 0 }), "no other agent runs as setup (the free first run left with the agents)");
assert.ok(setupRunBlock({ agentId: "s_ab12cd34", departments: 0 }), "a job step runs as itself, never as setup");

// ---- setup's Chief of Staff is the one pack left (check:packs holds the rest)
assert.equal(SETUP_PACK.id, SETUP_TEMPLATE);
assert.deepEqual(SETUP_PACK.agents.map((a) => a.id), [SETUP_AGENT]);
assert.deepEqual(readdirSync("packs"), [`${SETUP_TEMPLATE}.json`]);

// ---- prompt caching is billed at its own rates (the runner's cost check and call use one output limit)
{
  const id = "claude-sonnet-5-5", m = modelDef(id)!;
  assert.ok(m, `${id} is a model`);
  assert.equal(CACHE_WRITE, 1.25); assert.equal(CACHE_READ, 0.1);
  assert.equal(costUsd(id, 10000, 0), Number((10000 * m.in).toFixed(4)));
  assert.equal(costUsd(id, 10000, 1000, 0, { read: 9000 }), Number(((1000 + 9000 * 0.1) * m.in + 1000 * m.out).toFixed(4)));
  assert.equal(costUsd(id, 10000, 0, 0, { write: 10000 }), Number((10000 * 1.25 * m.in).toFixed(4)));
  const runner = read("core/runner.ts"), llm = read("integrations/llm.ts");
  assert.match(llm, /cache_control: \{ type: "ephemeral" \}/);
  assert.match(llm, /max_tokens: req\.maxOut,/);
  assert.match(runner, /const worst = lastCached \? costUsd\(spec\.model, lastIn \+ added, maxOut, 0, \{ read: lastIn, write: added \}\) : costUsd\(spec\.model, lastIn \+ 3000, maxOut\)/);
  assert.match(runner, /llm\.turn\(\{ model: spec\.model, maxOut,/);
  assert.match(runner, /costUsd\(billed, tin, tout, res\.usage\.searches, \{ write: res\.usage\.cacheWrite, read: res\.usage\.cacheRead \}\)/);
}

// ---- the wiring the rules depend on
{
  const runs = read("core/runs.ts"), room = read("app/(room)/page.tsx"), page = read("app/start/page.tsx");
  const acts = read("dashboard/setupActions.ts"), actions = read("dashboard/actions.ts"), setup = read("core/setup.ts"), ui = read("dashboard/components/setup.tsx");
  assert.match(runs, /if \(trigger === "setup"\) \{[\s\S]{0,600}setupRunBlock\(\{ agentId, departments: depts\.count \?\? 0 \}\)/, "a setup run is held to setupRunBlock");
  assert.match(room, /if \(await inSetup\(\)\) redirect\("\/start"\);/, "home (Jobs) sends a business mid-setup to /start");
  assert.match(page, /if \(!setting\) redirect\("\/"\)/, "/start lets a finished business go");
  assert.match(setup, /export async function finishSetup[\s\S]{0,160}done: true, stage: "job"/, "finishing keeps the last step");
  assert.doesNotMatch(page, /setupToBrand|Next: your brand book|setupToCompany|WaitingRun|FirstRun|TaskPicker/, "the old last steps are gone");
  {
    const at = ['stage === "key" && <Key ', 'stage === "tools" && <Tools ', 'stage === "ai" && <Ai ', 'stage === "brand" && <Brand ', 'stage === "job" && <Job '].map((x) => page.indexOf(x));
    assert.ok(at.every((i) => i >= 0) && at.every((i, k) => k === 0 || at[k - 1] < i), "Your AI key, then Your tools, then Your AI, then Brand book, then Your first job");
    // Your AI key: the Claude key card, Next only once Claude works, Skip goes on too, both through setupKeyDone
    assert.match(page, /<KeyStep ready=\{claudeReady\(claude\)\} owner=\{owner\} card=\{<ClaudeKey state=\{claude\} owner=\{owner\} \/>\} next=\{setupKeyDone\} \/>/);
    const ks = read("dashboard/components/keyStep.tsx");
    assert.match(ks, /disabled=\{busy \|\| !ready\} onClick=\{go\}>\{busy \? "Saving…" : "Next: your tools"\}/, "Next waits on a working key");
    assert.match(ks, /owner && !ready && <button[^>]*onClick=\{go\}>Skip for now/, "Skip for now while there is no key");
    assert.match(acts, /export async function setupKeyDone\(\)[^\n]*\{\n  const \{ no \} = await asRole\("owner"\)[\s\S]{0,260}if \(st\.stage !== "key"\)[\s\S]{0,80}await setStage\("tools", st\)/, "owner only, from Your AI key to Your tools");
    assert.doesNotMatch(ks, /router\.refresh|useRouter/, "no page refresh (docs/speed.md)");
    // the living brain: only when the key starts working here, decoration only, an end state for reduced motion
    assert.match(ks, /useEffect\(\(\) => \{ if \(ready && !was\.current\) setLive\(1\); was\.current = ready; \}, \[ready\]\);/, "plays only when the key goes from not working to working");
    assert.match(ks, /\{on \? <BrainWire key=\{live\} \/> : <div className="bs-claude">/, "the brain takes the card's place");
    const bw = read("dashboard/components/brainWire.tsx"), kcss = read("app/globals.css");
    assert.match(bw, /<div ref=\{box\} className="kb" style=\{vars\} aria-hidden="true">/, "hidden from screen readers");
    assert.doesNotMatch(bw, /from "@\/(core|integrations|dashboard\/[a-zA-Z]+Actions)|fetch\(|useRouter/, "reads and saves nothing");
    assert.match(kcss, /@media \(prefers-reduced-motion: reduce\) \{\n  \.kb \*, \.kb-before, \.kb-after \{ animation: none !important; \}\n  \.kb-spark, \.kb-cell, \.kb-ring, \.kb-before \{ display: none; \}/, "reduced motion shows the end state");
    assert.equal((kcss.match(/^\.kb \{/gm) ?? []).length, 1, "one .kb block (no class-name collisions)");
    // Your AI: the steps, the member's own connection, a read-only status poll, and one action on to the Brand book
    assert.match(page, /<AiStep address=\{view\.address\} apps=\{view\.apps\} business=\{name\} who=\{aiWho\(app\)\} poll=\{myAppStatus\} next=\{setupAiDone\} owner=\{owner\} \/>/);
    const ai = read("dashboard/components/aiConnect.tsx");
    assert.match(ai, /if \(!poll \|\| who\) return;/, "the status stops asking once connected (and on Settings, never asks)");
    assert.match(ai, /document\.visibilityState !== "visible"\) return;/, "and doesn't ask from a hidden tab");
    assert.match(ai, /if \(Date\.now\(\) > until \|\| document\.visibilityState !== "visible"\) return;/, "and rests after a while, and in a hidden tab");
    assert.match(ai, /const back = \(\) => \{ if \(document\.visibilityState === "visible"\) \{ until = Date\.now\(\) \+ POLL_FOR_MS; void ask\(\); \} \};/, "coming back from the AI app asks at once");
    assert.match(ai, /return \(\) => \{ window\.clearInterval\(id\); document\.removeEventListener\("visibilitychange", back\); \};/, "and stops when the step goes");
    assert.match(ai, /const POLL_MS = 4000, POLL_FOR_MS = 20 \* 60e3;/, "every 4 seconds, for 20 minutes at a time (docs/setup.md)");
    assert.match(ai, /onClick=\{go\}>\{busy \? "Saving…" : "Next: your brand book"\}<\/button>[\s\S]{0,120}onClick=\{go\}>Skip for now/, "Next and Skip both go on through setupAiDone");
    assert.match(read("app/(room)/settings/apps/page.tsx"), /const \[tz, me, biz, apps, ai\] = await Promise\.all\(\[/, "Connected apps reads in one round");
    assert.doesNotMatch(ai, /router\.refresh|useRouter/, "no page refresh: only the status line changes (docs/speed.md)");
    const mcpActs = read("dashboard/mcpActions.ts");
    assert.match(mcpActs, /export async function myAppStatus\(\)[^\n]*\{\n  const \{ me, no \} = await asRole\("viewer"\)[\s\S]{0,160}aiWho\(await myApp\(me\)\)/, "the status reads only the member's own connection, by app");
    assert.match(read("core/operator-mcp.ts"), /export async function myApp[\s\S]{0,200}\.eq\("member_id", me\.id\)\.is\("revoked_at", null\)\.not\("access_hash", "is", null\)/, "a live grant of this member only");
    // Settings > Connected apps shows the same steps (the one-line Claude guide is gone)
    const apps = read("app/(room)/settings/apps/page.tsx");
    assert.match(apps, /<AiConnect address=\{ai\.address\} apps=\{ai\.apps\}/);
    assert.doesNotMatch(apps, /To connect Claude: in Claude/, "the old one-line guide went");
    assert.match(read("dashboard/aiConnect.ts"), /address: `\$\{origin\}\$\{MCP_PATH\}`/, "the address is this OPERATOR's own MCP server");
  }
  {
    const form = read("dashboard/components/setup.tsx");
    assert.match(form, /await keep\(on\);[\s\S]{0,120}window\.location\.assign\(href\)/, "the ticks are saved before a Connect leaves /start");
    assert.match(form, /t\.state === "connected" \|\| t\.state === "paused" \|\| uses\.includes\(t\.id\)/, "connected and paused tools start ticked, so Reconnect shows");
    assert.match(form, /disabled=\{!owner \|\| isOn \|\| busy\}/, "a connected tool can't be unticked");
    assert.match(form, /!tools\.some\(\(x\) => x\.id === "shopify" && x\.state === "connected"\)/, "Shopify's key form closes once it connects");
    assert.match(read("app/(room)/connections/page.tsx"), /if \(sp\.from === "start"\) q\.set\("from", "start"\)/, "the way back to setup survives the old-link redirect");
    assert.match(read("dashboard/components/connectionPage.tsx"), /fromSetup \? <Link href="\/start"/, "a connection opened from setup leads back to it (a fixed path)");
    assert.match(page, /uses=\{state\.uses\}/, "the saved ticks reach Your tools");
    const css = read("app/globals.css");
    for (const gone of [".ob-three", ".ob-foot", ".ob-main.welcome", ".ob-go {"]) assert.ok(!css.includes(gone), `${gone} went with Welcome`);
    // the Brand book and Your AI steps own .bs and .bs-go: the Sites board once reused them, which turned the
    // steps into a card and their Start / Skip column into a 40px dark pill (fixed 2026-12-16)
    for (const own of [".bs {", ".bs-go {"]) assert.equal(css.split(`\n${own}`).length - 1, 1, `${own} is declared once, for setup's steps`);
    assert.match(read("dashboard/components/browserSitesPanel.tsx"), /className="wsb"/, "the Sites board keeps to its own wsb- names");
  }
  assert.match(page, /start=\{setupBrandStart\} skip=\{setupBrandDone\}\s*ai=\{owner \? aiWho\(app\) : null\} prompt=\{aiBrandPrompt\(name\)\}/, "Start, Skip on to Your first job, and the member's own AI with its one prompt");
  {
    const bs = read("dashboard/components/brandStep.tsx");
    assert.match(bs, /useState<BrandWay \| "ai">\(ai \? "ai" : "here"\)/, "with their AI connected, In Claude is picked first");
    assert.match(bs, /\{ai \? \([\s\S]{0,200}<b>In \{ai\}<\/b>[\s\S]{0,800}\) : \([\s\S]{0,200}<b>Use your own AI<\/b>/, "In Claude replaces copy and paste for a connected member");
    assert.match(bs, /navigator\.clipboard\.writeText\(prompt\)/, "the prompt is copied in the browser; nothing is sent");
    assert.match(bs, /if \(!navigator\.clipboard\) \{ setShown\(true\); setCopied\(true\); return; \}/, "where the browser can't copy, the prompt is shown to select");
    assert.match(bs, /\{!owner \? <span[\s\S]{0,200}: way === "ai" \? \(copied\s*\? <button[^>]*onClick=\{\(\) => go\(skip\)\}>\{busy \? "Saving…" : "Next: your first job"\}/, "after the copy, Next goes on to Your first job; a non-owner gets no Copy");
  }
  {
    // Pick your first job (jobs slice 4a): library jobs that fit, the New job page, or the Overview, and Back to the Brand
    // book; only the owner finishes setup
    const fj = read("dashboard/components/firstJobStep.tsx");
    assert.match(page, /<FirstJob owner=\{owner\} picks=\{picks\} make=\{setupFirstJob\.bind\(null, "new"\)\} later=\{setupFirstJob\.bind\(null, "jobs"\)\} back=\{setupGo\.bind\(null, "brand"\)\} \/>/);
    assert.match(page, /pick: setupFirstJob\.bind\(null, `lib:\$\{c\.id\}`\)/, "each pick finishes setup through the same action");
    assert.match(fj, /action=\{p\.pick\} follow>/);
    assert.match(fj, /action=\{make\} follow>\{picks\.length \? "Pick from all jobs" : "Make your first job"\}/);
    assert.match(fj, /action=\{later\} follow>Not now, go to Overview/);
    assert.match(fj, /action=\{back\}>Back/);
    assert.match(fj, /\{owner \? \([\s\S]{0,1200}\) : <span className="sub">An owner of this business finishes setup\.<\/span>\}/, "a non-owner sees no buttons");
    assert.match(acts, /export async function setupFirstJob[\s\S]{0,400}finishSetup\(\);[\s\S]{0,500}href: lib \? `\/jobs\/new\?from=\$\{lib\.id\}` : to === "new" \? "\/jobs\/new" : "\/"/, "it finishes setup, then opens a library job, New job or the Overview");
    assert.match(acts, /export async function setupFirstJob[\s\S]{0,200}if \(!\(await inSetup\(\)\)\) return \{ ok: true, href: "\/"/, "after setup it only sends the founder home");
  }
  assert.match(page, /save=\{setupTools\} keep=\{setupUses\}/, "Your tools saves through its actions");
  assert.match(page, /href: setupConnectHref\(t\.tile, !!t\.pick\)/, "each tile's Connect from the rule");
  for (const fn of ["setupBrandStart", "setupBrandDone"]) {
    assert.match(acts, new RegExp(`export async function ${fn}\\([^)]*\\)[^\\n]*\\{\\n  const \\{[^}]*\\} = await asRole\\("approver"\\)`), `${fn} checks the role first`);
  }
  assert.match(acts, /export async function setupBrandDone[\s\S]{0,500}if \(!brandStepOpen\(st\) \|\| !atLeast\(me\.role, "owner"\) \|\| !\(await inSetup\(\)\)\) return away;[\s\S]{0,80}setStage\("job", st\)/, "the brand book done for now goes on to Your first job: only the owner, only from setup's Brand book step, only in setup");
  assert.match(acts, /const away = \{ ok: true, href: st\.done \? HANDBOOK_HREF : "\/start", text: "" \}/, "elsewhere it only sends the founder on");
  assert.match(acts, /if \(next\) return \{ ok: true, href: brandWalkHref\(next, way\), text: "" \};\s*return await setupBrandDone\(\);/, "with the book done, Start goes straight on");
  assert.doesNotMatch(acts.slice(acts.indexOf("export async function setupBrandDone"), acts.indexOf("export async function setupFirstJob")), /endWrapUp|finishSetup/, "it never ends setup");
  assert.match(acts, /export async function setupTools[\s\S]{0,1000}ensureAvery\(\)[\s\S]{0,600}await saveUses\(ticked, "ai"\);/, "Your tools seats the interviewer, then saves the ticks and the Your AI step in one write");
  assert.match(acts, /export async function setupAiDone[\s\S]{0,300}if \(st\.stage !== "ai"\) return[\s\S]{0,100}ensureAvery\(\);\s*await setStage\("brand", st\);/, "Your AI goes on to the Brand book, only from Your AI, with the interviewer seated");
  assert.doesNotMatch(acts.slice(acts.indexOf("export async function setupAiDone"), acts.indexOf("export async function setupUses")), /mcp_grants|revokeApp|startGrant/, "Your AI's Next changes no connection");
  assert.match(acts, /export async function setupGo[\s\S]{0,300}if \(stage !== "brand"\) return[\s\S]{0,300}stage !== "job"\) return[\s\S]{0,100}await ensureAvery\(\)/, "the one way back: to the Brand book, only from Your first job, and it seats the interviewer too");
  assert.match(acts, /export async function setupUses[\s\S]{0,300}stage !== "tools"\) return/, "ticks change only on Your tools");
  assert.match(acts, /export async function setupBrandStart[\s\S]{0,400}isBrandWay\(way\)[\s\S]{0,200}walkNext\(/, "Start checks the way, then opens the walk (setup stays open until Finish later or the last keep)");
  for (const fn of ["setupGo", "setupTools", "setupAiDone", "setupUses", "setupShopifyConnect", "setupSnapshot", "setupFirstJob"]) {
    assert.match(acts, new RegExp(`export async function ${fn}\\([^)]*\\)[^\\n]*\\{\\n  const \\{[^}]*\\} = await asRole\\("owner"\\)`), `${fn} is the owner's, checked first`);
  }
  assert.match(setup, /export async function takeSnapshot[\s\S]*?ensureAvery\(\)/, "the snapshot runs under the Chief of Staff");
  assert.doesNotMatch((ui + page).replace(/^\s*\/\/.*$/gm, ""), /router\.refresh\(\)/, "no refresh after actions");
  assert.doesNotMatch(page + ui + acts, /DASHBOARD_CONTROLS/, "no setting names in what a founder reads in setup");
  for (const gone of ["core/design-rules.ts", "dashboard/components/idea.tsx", "dashboard/setup.ts", "core/start-rules.ts", "core/crew-rules.ts", "core/tasks.ts", "core/first-job-rules.ts", "dashboard/firstJob.ts", "tasks/catalog.json"]) assert.ok(!existsSync(gone), `${gone} is gone`);
  assert.doesNotMatch(page + ui + acts, /WelcomeForm|setupWelcome|setupToBrand/, "Welcome and the brand book after First run are gone (decided 2026-12-06)");
  assert.doesNotMatch(setup + acts + page + ui, /SETUP_MODEL|setupDirective|startCompany|design_department|CompanyChart|Meet your company/, "the interview and the company reveal are gone");
  assert.doesNotMatch(setup + acts + page + ui + actions, /installTask|pickTasks|startFirstJob|setupPickTasks|setupAskTask|DEPT_PACKS|AGENT_PACKS/, "Pick your tasks, First run and the packs they installed are gone (decided 2026-12-13)");
  assert.equal(read("core/tools-step-rules.ts").includes('"/start#'), false, "a sign-in comes back to /start, which opens on the saved step");
}

console.log("check:setup ok");
