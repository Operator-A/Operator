// Checks a department's settings page and its Export page (docs/department-pages.md, "Pages instead of drawers" slice
// 4): their addresses, the sentence under each setting (worked out in code), what the Export preview says the file
// holds, and that both are wired as the sheets were: the same owner-only actions, rows that save one at a time, Export
// only for the owner, a loading frame each, old ?settings and ?export links landing on them, and the sheets gone.
// No database, no network.
// Run: npm run check:dept-settings
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { SETTINGS_SECTIONS, budgetLine, budgetShare, emailsLine, monthName, oldExport, readExportAgent, removeLine } from "../dashboard/dept-settings-rules";
import { exportHref, settingsHref } from "../dashboard/dept-rules";
import { packPreview } from "../core/pack-export-rules";
import type { AgentPack, DepartmentPack } from "../core/pack-rules";

const read = (f: string) => readFileSync(f, "utf8");

// ---- the addresses
assert.equal(settingsHref("sales"), "/dept/sales/settings");
assert.equal(settingsHref("sales", "chains"), "/dept/sales/settings?from=chains", "Back returns to the tab it came from");
assert.equal(exportHref("sales"), "/dept/sales/export");
assert.equal(exportHref("sales", "harper"), "/dept/sales/export?agent=harper");
assert.equal(readExportAgent("harper"), "harper");
assert.equal(readExportAgent("../x"), null);
assert.equal(readExportAgent(undefined), null);
assert.deepEqual(oldExport("dept"), { agent: null });
assert.deepEqual(oldExport("agent:harper"), { agent: "harper" });
assert.equal(oldExport("agent:Bad Id"), null);
assert.equal(oldExport(undefined), null);
assert.deepEqual(SETTINGS_SECTIONS.map((s) => s.label), ["General", "Limits", "Drafts", "Rules", "Share or remove"], "the mockup's sections, in order");

// ---- the sentences
assert.equal(monthName(Date.parse("2026-12-01T03:00:00Z"), "America/Chicago"), "November", "the business's month, not the server's");
assert.equal(monthName(Date.parse("2026-12-01T03:00:00Z"), "UTC"), "December");
assert.equal(budgetLine(11.4, 40, "December"), "$11.40 spent so far in December. Runs stop for the month at the limit, and you get one email.");
assert.match(budgetLine(40, 40, "December"), /That’s the limit, so runs are stopped until next month\.$/);
assert.match(budgetLine(3, null, "December"), /No monthly limit/);
assert.equal(budgetShare(11.4, 40), 29);
assert.equal(budgetShare(90, 40), 100, "never past the end of the meter");
assert.equal(budgetShare(5, 0), 100);
assert.equal(budgetShare(5, null), null);
assert.match(emailsLine("Sales", null, 20), /Blank uses the business’s cap of 20/);
assert.match(emailsLine("Sales", 12, 20), /The business’s cap is 20\.$/);
assert.equal(removeLine(true, []), "Its seats go with it. Nothing else changes.");
assert.equal(removeLine(false, ["Ada", "Bo", "Cy"]), "Only a department with every seat open can be removed. Move Ada, Bo and Cy out first.");

// ---- what the Export page says the file holds
const head = { id: "x", version: 1, name: "X", about: "X", author: "An OPERATOR user", license: "AGPL-3.0-only", needs_operator: "0.1.0" };
const dp = {
  ...head, kind: "department",
  departments: [{ id: "sales", name: "Sales", sort: 0, lead_checks_drafts: true, overview: [] }],
  agents: [{ id: "agent_1", name: "Ada", role: "Head of Sales", model: "", icon: null, hue: null, daily_budget_usd: 1, manual_only: false }, { id: "agent_2", name: "Bo", role: "Lead finder", model: "", icon: null, hue: null, daily_budget_usd: 1, manual_only: false }],
  specs: {}, playbooks: {},
  seats: [
    { key: "seat_2", parent: "seat_1", department: "sales", title: "Lead finder", sub: "", holder: "agent", agent: "agent_2", sort: 1 },
    { key: "seat_1", parent: null, department: "sales", title: "Head of Sales", sub: "", holder: "agent", agent: "agent_1", sort: 0 },
    { key: "seat_3", parent: "seat_1", department: "sales", title: "Follow-ups", sub: "", holder: "open", agent: null, sort: 2 },
  ],
  chains: [{ key: "daily", name: "Morning leads" }, {}], goals: [{ department: "sales", title: "Win 5 new accounts", measure: null, target: 5 }],
} as unknown as DepartmentPack;
const pv = packPreview(dp);
assert.deepEqual(pv.seats, [{ title: "Head of Sales", who: "Ada", depth: 0 }, { title: "Lead finder", who: "Bo", depth: 1 }, { title: "Follow-ups", who: "Open", depth: 1 }], "the chart top down, in seat order");
assert.deepEqual(pv.agents.map((a) => a.name), ["Ada", "Bo"]);
assert.deepEqual(pv.chains, ["Morning leads", "A chain"]);
assert.deepEqual(pv.goals, ["Win 5 new accounts"]);
assert.equal(pv.overview, true);
const ap = { ...head, kind: "agent", seat: { title: "Lead finder", sub: "", matches: [] }, agent: { name: "Bo", role: "Lead finder", model: "", icon: null, hue: null, daily_budget_usd: 1 }, spec: {}, playbook: [], starts: { days: "weekdays", time: "08:00" }, suggests: ["no_such_tool"] } as unknown as AgentPack;
const av = packPreview(ap);
assert.deepEqual(av.chains, ["Runs on weekdays at 08:00, once you turn it on"]);
assert.deepEqual(av.suggests, ["no_such_tool"], "an unknown action shows by its id");
assert.deepEqual(packPreview({ ...ap, starts: null } as AgentPack).chains, ["Runs when you press Run now"]);

// ---- wiring
for (const f of ["settings/page.tsx", "settings/loading.tsx", "export/page.tsx", "export/loading.tsx"]) assert.ok(existsSync(`app/(room)/dept/[id]/${f}`), `${f} exists`);
for (const f of ["deptSettings.tsx", "deptSettingsFor.tsx", "exportSheetFor.tsx"]) assert.ok(!existsSync(`dashboard/components/${f}`), `${f} is gone`);
const sPage = read("app/(room)/dept/[id]/settings/page.tsx"), xPage = read("app/(room)/dept/[id]/export/page.tsx");
const sComp = read("dashboard/components/deptSettingsPage.tsx"), xComp = read("dashboard/components/exportPage.tsx"), dept = read("app/(room)/dept/[id]/page.tsx");
assert.ok(sPage.includes("notFound()") && xPage.includes("notFound()"), "a department not on the chart is not found");
assert.ok(/exportHref: owner \? exportHref\(id\) : null/.test(sPage), "Export shows on settings for the owner only");
assert.ok(/if \(me\.role !== "owner"\) redirect\(/.test(xPage) && xPage.includes("exportPack.bind(null, id, target)"), "the Export page is the owner's and uses the one export action");
assert.ok(/disabled=\{!owner \|\| busy\}/.test(sComp), "anyone else reads the settings without controls");
assert.ok(!/Save changes|ag-foot/.test(sComp) && /onBlur=\{saveName\}/.test(sComp), "each row saves on its own; there is no single Save");
assert.ok(/role="switch"/.test(sComp), "Drafts is a switch, as in the mockup");
for (const f of [sComp, xComp]) assert.ok(!f.includes("router.refresh()") && !/["`]ag-bg\b/.test(f), "no refresh, no drawer");
assert.ok(/if \(sp\.settings != null\) redirect\(settingsHref\(id, deptTab\(sp\.tab\)\)\)/.test(dept), "old ?settings links land on the settings page");
assert.ok(/const exp = oldExport\(sp\.export\);\s*if \(exp\) redirect\(exportHref\(id, exp\.agent\)\)/.test(dept), "old ?export links land on the Export page");
assert.ok(/exportPageHref\(d\.deptId, id\)/.test(read("app/(room)/agents/[id]/page.tsx")), "an agent's More menu opens its Export page");
assert.ok(!read("dashboard/components/packFiles.tsx").includes("ExportSheet"), "the Export sheet is gone");

console.log("check:dept-settings ok");
