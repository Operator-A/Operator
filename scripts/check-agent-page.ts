// Checks an agent's own page and the New agent page (docs/department-pages.md, "Pages instead of drawers" slices 1 and 2): its address and which part
// of How it works opens, the four numbers under its name (worked out in code, in the business's time zone), the words it
// shows, and that the page is wired as the sheet was: the same server actions with their checks, Go live locked until
// a clean try, one read round, and old ?agent= links landing on it. No database, no network.
// Run: npm run check:agent-page
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { AGENT_PARTS, MADE_AGENT_HREF, TRUST_WORDS, agentHref, draftWords, howSummary, playbookWords, readPart, spentToday, tiles, versionLine, weekCounts } from "../dashboard/agent-page-rules";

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

// ---- the four numbers
const t = tiles({ waiting: 2, next: "Tomorrow 8:00 AM", manual: false, week: { runs: 5, drafts: 7 }, spent: 0.21, budget: 1 });
assert.deepEqual(t.map((x) => x.key), ["waiting", "next", "week", "spent"]);
assert.deepEqual(t.map((x) => x.value), ["2 drafts", "Tomorrow 8:00 AM", "7 drafts made", "$0.21"]);
assert.ok(t[0].warn && t[0].href === "#waiting", "drafts waiting is the yellow tile and jumps to them");
assert.equal(t[3].small, "of $1");
assert.equal(tiles({ waiting: 1, next: null, manual: false, week: { runs: 1, drafts: 0 }, spent: 0, budget: 0.5 })[0].value, "1 draft");
const quiet = tiles({ waiting: 0, next: null, manual: true, week: { runs: 1, drafts: 0 }, spent: 0, budget: 0.5 });
assert.equal(quiet[0].value, "Nothing"); assert.ok(!quiet[0].warn && !quiet[0].href);
assert.equal(quiet[1].value, "When you ask", "a manual agent has no next run");
assert.equal(tiles({ waiting: 0, next: null, manual: false, week: { runs: 0, drafts: 0 }, spent: 0, budget: 1 })[1].value, "None planned");
assert.equal(quiet[2].value, "1 run");
assert.equal(quiet[3].small, "of $0.50");
// a playbook waiting for approval (a pack's agent): the yellow tile names it and jumps to it, drafts or not
const pb = tiles({ waiting: 0, playbook: true, next: null, manual: true, week: { runs: 0, drafts: 0 }, spent: 0, budget: 1 })[0];
assert.ok(pb.value === "Its playbook" && pb.warn && pb.href === "#playbook" && !pb.small);
assert.equal(tiles({ waiting: 2, playbook: true, next: null, manual: true, week: { runs: 0, drafts: 0 }, spent: 0, budget: 1 })[0].small, "and 2 drafts");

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
