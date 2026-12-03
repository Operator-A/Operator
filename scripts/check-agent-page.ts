// Checks an agent's own page and the New agent page (docs/department-pages.md, "Pages instead of drawers" slices 1 and 2): its address and which part
// of How it works opens, the four numbers under its name (worked out in code, in the business's time zone), the words it
// shows, and that the page is wired as the sheet was: the same server actions with their checks, Go live locked until
// a clean try, one read round, and old ?agent= links landing on it. No database, no network.
// Run: npm run check:agent-page
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { AGENT_PARTS, MADE_AGENT_HREF, MAX_SUMMARY, TRUST_WORDS, agentHref, cadenceWords, draftWords, glance, howSummary, playbookWords, readPart, readSummary, sameButSummary, spentToday, tiles, versionLine, weekCounts, type GlanceInput } from "../dashboard/agent-page-rules";

const read = (f: string) => readFileSync(f, "utf8");

// ---- the address
assert.equal(agentHref("quinn"), "/agents/quinn");
assert.equal(agentHref("quinn", "can"), "/agents/quinn?change=can");
assert.equal(agentHref("quinn", null, { time: "07:45", days: [1, 2, 3, 4, 5] }), "/agents/quinn?change=when&at=07:45&days=12345", "a filled-in schedule opens When it runs");
assert.equal(agentHref("quinn", "when", { time: "06:00", days: [0, 6] }), "/agents/quinn?change=when&at=06:00&days=06");
assert.equal(MADE_AGENT_HREF.replace("{id}", "b_rae"), "/agents/b_rae");
for (const p of AGENT_PARTS) assert.equal(readPart(p), p);
assert.equal(readPart("drop table"), null);
assert.equal(readPart(undefined), null);
assert.equal(readPart(["when"]), "when", "a repeated query reads as its one value");

// ---- spent today: the business's day, not the server's, to the cent
const tz = "America/Chicago";
const now = Date.parse("2026-12-02T15:00:00Z"); // 9 AM in Chicago
const rows = [
  { at: "2026-12-02T14:00:00Z", costUsd: 0.105 }, // today, 8 AM
  { at: "2026-12-02T05:59:00Z", costUsd: 0.5 },   // 11:59 PM the day before in Chicago
  { at: "2026-12-02T06:01:00Z", costUsd: 0.1 },   // 12:01 AM today in Chicago
];
assert.equal(spentToday(rows, tz, now), 0.21, "only runs on the business's today count, summed in cents");
assert.equal(spentToday([], tz, now), 0);
assert.equal(spentToday([{ at: "2026-12-02T14:00:00Z", costUsd: Number.NaN }], tz, now), 0, "a missing cost counts as nothing");

// ---- this week: runs a person sees, and drafts it made, in the last 7 days
const wk = weekCounts([
  { at: "2026-12-01T14:00:00Z", trigger: "schedule" }, { at: "2026-11-30T14:00:00Z", trigger: "manual" },
  { at: "2026-12-01T15:00:00Z", trigger: "chat" }, { at: "2026-12-01T15:00:00Z", trigger: "preview" }, { at: "2026-12-01T15:00:00Z", trigger: "approval" },
  { at: "2026-11-20T14:00:00Z", trigger: "schedule" },
], [{ at: "2026-12-01T14:05:00Z" }, { at: "2026-11-01T14:05:00Z" }], now);
assert.deepEqual(wk, { runs: 2, drafts: 1 });

// ---- the numbers under its name (its next run moved into How often, agent page summary slice 1)
const t = tiles({ waiting: 2, week: { runs: 5, drafts: 7 }, spent: 0.21, budget: 1 });
assert.deepEqual(t.map((x) => x.key), ["waiting", "week", "spent"]);
assert.deepEqual(t.map((x) => x.value), ["2 drafts", "7 drafts made", "$0.21"]);
assert.ok(t[0].warn && t[0].href === "#waiting", "drafts waiting is the yellow tile and jumps to them");
assert.equal(t[2].small, "of $1");
assert.equal(tiles({ waiting: 1, week: { runs: 1, drafts: 0 }, spent: 0, budget: 0.5 })[0].value, "1 draft");
const quiet = tiles({ waiting: 0, week: { runs: 1, drafts: 0 }, spent: 0, budget: 0.5 });
assert.equal(quiet[0].value, "Nothing"); assert.ok(!quiet[0].warn && !quiet[0].href);
assert.equal(quiet[1].value, "1 run");
assert.equal(quiet[2].small, "of $0.50");
// a playbook waiting for approval (a pack's agent): the yellow tile names it and jumps to it, drafts or not
const pb = tiles({ waiting: 0, playbook: true, week: { runs: 0, drafts: 0 }, spent: 0, budget: 1 })[0];
assert.ok(pb.value === "Its playbook" && pb.warn && pb.href === "#playbook" && !pb.small);
assert.equal(tiles({ waiting: 2, playbook: true, week: { runs: 0, drafts: 0 }, spent: 0, budget: 1 })[0].small, "and 2 drafts");

// ---- at a glance (agent page summary slice 1): how often, reads, can do, all from code
assert.equal(cadenceWords([1], "07:45"), "Every Monday at 7:45 AM");
assert.equal(cadenceWords([1, 2, 3, 4, 5], "08:00"), "Every weekday at 8:00 AM");
assert.equal(cadenceWords([0, 1, 2, 3, 4, 5, 6], "00:15"), "Every day at 12:15 AM");
assert.equal(cadenceWords([0, 6], "12:30"), "Every weekend day at 12:30 PM");
assert.equal(cadenceWords([0, 1, 4], "18:00"), "Monday, Thursday and Sunday at 6:00 PM", "the week reads from Monday");
const base: GlanceInput = { manual: false, days: [1], time: "07:45", next: "Dec 7, 7:45 AM", after: null, starts: null, reads: [], notionPages: [], readsFrom: [], can: [], saves: [], claude: null };
const g1 = glance({ ...base,
  reads: [
    { label: "Cash balance", conn: "mercury", connName: "Mercury" }, { label: "Charges", conn: "mercury", connName: "Mercury" },
    { label: "Goal progress", conn: "control_room", connName: "Control Room" }, { label: "Categories", conn: "mercury", connName: "Mercury" },
    { label: "Burn rate and runway", conn: "math", connName: "Math done in code" },
  ] });
assert.deepEqual(g1.often, { value: "Every Monday at 7:45 AM", sub: "Also when you press Run now. Next: Dec 7." });
assert.deepEqual(g1.reads.chips, [{ mark: "mercury", label: "Mercury · 3" }, { mark: "control_room", label: "Goal progress" }, { mark: "math", label: "Burn rate and runway" }], "one chip a connection, a lone tool by its own name");
assert.equal(g1.reads.sub, "Mercury: cash balance, charges and categories.");
assert.deepEqual(g1.can, { value: "Nothing outside OPERATOR", sub: "It only reports back to you here." });
assert.equal(glance({ ...base, saves: ["Weekly notes (Notion)"] }).can.sub, "It saves its result to Weekly notes (Notion).");
assert.deepEqual(glance({ ...base, reads: [] }).reads, { value: "Nothing yet", sub: "It works only from its job." });
assert.deepEqual(glance({ ...base, notionPages: ["Roadmap", "Notes"] }).reads.chips, [{ mark: "notion", label: "Notion · 2" }]);
assert.deepEqual(glance({ ...base, readsFrom: ["Harper: brief"] }).reads.chips, [{ mark: "agents", label: "Harper: brief" }]);
const many = glance({ ...base, reads: ["A", "B", "C", "D", "E", "F"].map((l) => ({ label: l, conn: "shopify", connName: "Shopify" })) });
assert.equal(many.reads.sub, "Shopify: a, b, c, d and 2 more.");
// how often: no schedule, a chain, no next run
assert.deepEqual(glance({ ...base, manual: true }).often, { value: "Only when you press Run now", sub: "It has no schedule." });
assert.deepEqual(glance({ ...base, manual: true, after: "Harper" }).often, { value: "After Harper finishes", sub: "In a chain. Also when you press Run now." });
assert.equal(glance({ ...base, next: null }).often.sub, "Also when you press Run now.");
assert.deepEqual(glance({ ...base, manual: true, starts: { kind: "event", chain: "New order" } }).often, { value: "When a live event arrives", sub: "It starts the New order chain. Also when you press Run now." }, "a chain it opens on a live event is not 'no schedule'");
assert.equal(glance({ ...base, manual: true, after: "Harper", starts: { kind: "button", chain: "X" } }).often.value, "After Harper finishes", "the agent before it wins");
assert.equal(cadenceWords([], "09:00"), "No days picked");
assert.equal(glance({ ...base, notionPages: ["Sales Pipeline", "Roadmap"] }).reads.sub, "Notion: Sales Pipeline and Roadmap.", "a page keeps its capitals");
// can do: each action with its mark; how they go out, from the trust levels
const can1 = glance({ ...base, can: [{ label: "Gmail draft", conn: "gmail", level: "draft" }, { label: "Order tags", conn: "shopify", level: "draft" }] }).can;
assert.deepEqual(can1.chips, [{ mark: "gmail", label: "Gmail draft" }, { mark: "shopify", label: "Order tags" }]);
assert.equal(can1.sub, "Asks you every time, on an approval card.");
assert.equal(glance({ ...base, can: [{ label: "Order tags", conn: "shopify", level: "act_undo" }, { label: "Gmail draft", conn: "gmail", level: "draft" }] }).can.sub, "1 of 2 go ahead without asking first; the rest ask you every time.");
assert.equal(glance({ ...base, can: [{ label: "Order tags", conn: "shopify", level: "act" }] }).can.sub, "Goes ahead without asking first: it earned your trust.");
// an agent that runs in Claude: OPERATOR doesn't list the routine's connectors, and says so
const cl = glance({ ...base, reads: [{ label: "Charges", conn: "mercury", connName: "Mercury" }], claude: { repo: null, maxOpen: 1 } });
assert.deepEqual(cl.reads, { chips: [{ mark: "maker:claude", label: "Its Claude routine’s connectors" }], sub: "Set in Claude. OPERATOR doesn’t list them." });
assert.deepEqual(cl.can, { value: "Proposals for you to approve", sub: "Anything outward goes through an approval card." });
assert.equal(glance({ ...base, claude: { repo: "acme/site", maxOpen: 2 } }).can.value, "Opens up to 2 pull requests in acme/site");

// ---- its one-line summary: one line, tidy, at most 200 characters
assert.equal(MAX_SUMMARY, 200);
assert.equal(readSummary("  Finds   cuts\nweekly. "), "Finds cuts weekly.");
assert.equal(readSummary("x".repeat(300)).length, 200);
assert.equal(readSummary(undefined), "");
assert.ok(sameButSummary({ directive: "a", mandate: "x", tools: ["t"] }, { directive: "a", mandate: "y", tools: ["t"] }));
assert.ok(!sameButSummary({ directive: "a", mandate: "x" }, { directive: "b", mandate: "x" }), "anything but the summary changing is refused");

// ---- a playbook waiting for approval
assert.equal(playbookWords({ name: "Rhea", steps: 3, first: true, enabled: false }),
  "Rhea’s first playbook waits for your approval. Each run follows these 3 steps, then Rhea works from what they found. Once it’s approved, press Run now to try Rhea once, then put it on duty.");
assert.equal(playbookWords({ name: "Theo", steps: 1, first: false, enabled: true }),
  "A new playbook for Theo waits for your approval. Each run follows this step, then Theo works from what they found.");

// ---- words
assert.deepEqual(TRUST_WORDS, { draft: "Asks every time", act_undo: "Acts, with undo", act: "Acts on its own" });
assert.equal(howSummary({ when: "Weekdays 8:00 AM", reads: 2, can: 2 }), "Weekdays 8:00 AM · reads 2 · can do 2");
assert.equal(draftWords({ name: "Harper", version: 7, live: 6 }), "Draft version 7 isn’t live yet. Harper keeps running version 6 until you go live.");
assert.equal(draftWords({ name: "Harper", version: 1, live: null }), "Draft version 1 isn’t live yet. Harper has no live version yet.");
assert.equal(versionLine(6, "Nov 28"), "Version 6, live since Nov 28");
assert.equal(versionLine(null, null), "No live version yet");

// ---- the page is wired as the sheet was
const page = read("app/(room)/agents/[id]/page.tsx"), ui = read("dashboard/components/agentPage.tsx"), loader = read("dashboard/agentPage.ts");
for (const b of ["saveSpec.bind(null, id)", "goLive.bind(null, id)", "tryBuilt.bind(null, id)", "setAgentTime.bind(null, id)", "setBuiltBudget.bind(null, id)", "setEnabled.bind(null, id)", "setRunsOn.bind(null, id)", "orgPlaceAgent.bind(null, id)", "followAgent.bind(null, id)", "routineSave.bind(null, id)", "goBack.bind(null, id)"])
  assert.ok(page.includes(b), `the page binds ${b}`);
assert.match(page, /code: atLeast\(me\.role, "approver"\) \? setCodeWork\.bind\(null, id\) : null/, "only approvers change code work");
assert.match(page, /me\.role === "owner" && d\.deptId && d\.spec \?/, "Export as a pack is the owner's");
assert.match(page, /await Promise\.all\(\[agentPage\(id\), requireSession\(\), getTz\(\)\]\)/, "one read round");
assert.match(page, /if \(!\/\^\[a-z0-9_\]\{1,60\}\$\/\.test\(id\)\) notFound\(\)/, "a bad id is a 404");
assert.ok(!/redirect\(/.test(page), "the agent's address is its page, not a hop to a sheet");
assert.ok(existsSync("app/(room)/agents/[id]/loading.tsx"), "the page has its own loading frame");
assert.match(ui, /disabled=\{busy \|\| !controls \|\| !d\.tried\?\.clean\}/, "Go live stays locked until the try is clean");
assert.match(ui, /useOptimistic\(d\.enabled\)/, "the duty switch flips at once");
assert.ok(!/db\(\)|agent_defs|activateSpecVersion|router\.refresh\(/.test(ui), "the page never writes the database itself or refreshes after an action");
assert.match(ui, /"Changed on the agent page"/, "a change is saved as a version with a note saying where");
assert.match(ui, /asksConfirm\(r\)\) \{ setConfirm\(r\.text\); return; \}/, "a schedule or runs-on change that asks to confirm stops for a second tap");
assert.match(ui, /function Part\(/, "each part of How it works is one component outside the page, so typing keeps focus");
assert.match(loader, /select\("tool, level"\)\.eq\("agent_id", id\)/, "trust levels are read for this agent only");
assert.match(loader, /return isLevel\(lv\) \? lv : "draft"/, "an action with no trust row asks every time");
assert.match(loader, /\.eq\("status", "pending"\)/, "only drafts still waiting show as needing you");

// ---- agent page summary slice 1: the summary is its own line, and the facts come from code
assert.match(page, /summary: me\.role === "owner" \? saveSummary\.bind\(null, id\) : null/, "only the owner changes the summary, like every other save here");
assert.ok(!/firstSentence|jobLine/.test(page + ui), "the line under its name is its summary, never a sentence cut from the job");
assert.match(ui, /d\.spec\?\.mandate/, "the hero shows the stored summary");
assert.match(ui, /d\.glance\.often[\s\S]*d\.glance\.reads[\s\S]*d\.glance\.can/, "How often, Reads and Can do, in that order");
assert.match(loader, /glance: glance\(\{/, "the facts are worked out on the server from what the page already read");
const acts = read("dashboard/actions.ts"), sum = acts.slice(acts.indexOf("export async function saveSummary"), acts.indexOf("/** Goes back to an earlier version"));
assert.match(sum, /^export async function saveSummary\(agentId: string, raw: string\): Promise<ActionResult> \{\n  const \{ me, no \} = await asRole\("owner"\); if \(no\) return no;/, "the role is checked first");
assert.match(sum, /if \(!sameButSummary\(live\.spec, next\)\) return/, "a summary save that changes anything else is refused before it goes live");
assert.match(sum, /v\.problems\.length\)\) return/, "a version with problems is refused, as Go live and Go back do");
assert.match(sum, /if \(still !== live\.version\) return/, "a Go live in another tab between the read and the save wins");
assert.match(sum, /draft\.createdBy \|\| me\.email/, "the draft keeps its author");
assert.ok(!/mandate/.test(read("core/claude-agents.ts")), "the summary never becomes a Claude routine's job");
assert.match(loader, /liveSpec = b\?\.active\?\.spec/, "the glance shows what runs now, not an open draft");
assert.match(sum, /\{ \.\.\.live\.spec, mandate: text \}/, "only the summary changes on the live version");
assert.match(sum, /\{ \.\.\.draft\.spec, mandate: text \}/, "an open draft keeps its changes and stays the draft");

// ---- old links land on it, and the drawer is gone
for (const f of ["app/(room)/dept/[id]/page.tsx", "app/(room)/page.tsx"]) {
  const src = read(f);
  assert.match(src, /sp\.agent !== NEW_AGENT && \/\^\[a-z0-9_\]\{1,60\}\$\/\.test\(sp\.agent\)\) redirect\(agentHref\(sp\.agent, null, readFill\(sp\.at, sp\.days\)\)\)/, `${f}: an old ?agent= link goes to the agent's page`);
  assert.ok(!/\bAgentSheetFor\b/.test(src), `${f}: no agent sheet over the page`);
}
for (const f of ["dashboard/components/agentSheet.tsx", "dashboard/components/agentSheetFor.tsx", "dashboard/agentSheet.ts"]) assert.ok(!existsSync(f), `${f} went with slice 1`);

// ---- slice 2: New agent is a page too, built on the agent page's shape
const np = read("app/(room)/agents/new/page.tsx"), nui = read("dashboard/components/newAgentPage.tsx");
assert.match(np, /me\.role !== "owner"\) redirect\(/, "New agent is the owner's, like the action it calls");
assert.match(np, /create=\{createAgentByHand\}/, "Create goes through the one server action, which checks it all again");
assert.match(np, /readDept\(sp\.dept\)/, "the department comes from the address, read as an id");
assert.ok(existsSync("app/(room)/agents/new/loading.tsx"), "the New agent page has its own loading frame");
assert.match(nui, /className="apg apn dp-tok"/, "built on the agent page's frame, not a drawer");
assert.match(nui, /router\.replace\(agentHref\(r\.agentId\)\)/, "once made, the address becomes the agent's own page");
assert.ok(!/ag-bg|router\.refresh\(|db\(\)/.test(nui), "no drawer, no refresh after the action, no database from the page");
assert.match(nui, /disabled=\{!c\.ready\}/, "an action that isn't ready can't be turned on");
for (const f of ["app/(room)/dept/[id]/page.tsx", "app/(room)/page.tsx"]) {
  const src = read(f);
  assert.match(src, /if \(sp\.agent === NEW_AGENT\) redirect\(newAgentHref\((id)?\)\)/, `${f}: an old ?agent=new link goes to the New agent page`);
  assert.ok(!/NewAgentSheet/.test(src), `${f}: no new-agent sheet over the page`);
}
for (const f of ["dashboard/components/newAgentSheet.tsx", "dashboard/components/newAgentSheetFor.tsx"]) assert.ok(!existsSync(f), `${f} went with slice 2`);
for (const f of ["dashboard/dept-rules.ts", "dashboard/company-rules.ts"]) assert.ok(!/agent=new/.test(read(f)), `${f}: the blank sheet's links are gone`);
for (const f of ["dashboard/dept-rules.ts", "dashboard/company-rules.ts"]) assert.ok(!/export (const|function) (sheetHref|agentHref|madeAgentHref|madeAgentCompanyHref)\b/.test(read(f)), `${f}: the sheet's links are gone`);
for (const f of ["dashboard/needs.ts", "core/setup-check.ts", "core/proposals.ts", "app/(room)/connections/find/page.tsx"]) assert.ok(!/\?edit=1/.test(read(f)), `${f}: links name a part of the page, not the sheet's Edit tab`);

console.log("check:agent-page ok");
