// Report tools on job steps (every connector tool in jobs, slice 2): `npm run check:job-reports`. Pure: a model or tool step
// may tick Write a Notion page, Email me the result and Add leads to the leads list next to its reads, and no other report
// tool; code delivers them after the step, with no approval card, and a practice run delivers nothing. Write a Notion page
// goes under the step's own page (only the owner's save picks it, checked with Notion, its title read from there) or the
// default page on Connections › Notion; a real start checks that page again. A chat about the job never adds or drops them.
// And the wiring: the editor lists them with the reads, the Notion connection holds the default, the save and the start
// check pages, and the run passes the page to the runner. No database, no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TOOL_LIST } from "../core/tools/catalog";
import { DEFAULT_PAGE, NOTION_REPORT, STEP_REPORTS, afterWords, defaultPageOf, isStepReport, pageFor, pageLabel, pageProblem, pagesToCheck, readStepPage } from "../core/job-report-rules";
import { NOTION_HREF, preflight, readMap, type Catalog, type JobMap, type ModelStep, type PreflightFacts } from "../core/jobmap-rules";
import { keepReports, stepSub } from "../core/job-chat-rules";
import { cleanDraft } from "../core/job-draft-rules";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const ID = "415de33089c181df9e8fe28c963841e8";
const ID2 = "43fde33089c181b59e74fdd0a364bd4b";

// ---- the three report tools, and only those
assert.deepEqual([...STEP_REPORTS], ["report_notion_page", "report_email_owner", "report_leads"]);
for (const id of STEP_REPORTS) {
  const t = TOOL_LIST.find((x) => x.id === id);
  assert.ok(t, `${id} is on the tool list`);
  assert.equal(t!.kind, "report", `${id} is a report tool: code delivers it, no approval card`);
  assert.ok(!t!.agents, `${id} isn't held to named seats`);
}
assert.ok(isStepReport("report_leads") && !isStepReport("report_morning_brief") && !isStepReport("report_books_sync") && !isStepReport("gmail_search_mail"));
assert.equal(TOOL_LIST.find((x) => x.id === "report_email_owner")!.label, "Email me the result");
assert.match(TOOL_LIST.find((x) => x.id === NOTION_REPORT)!.detail, /step's own Notion page, or the default page on Connections › Notion/);

// ---- a step's page
assert.deepEqual(readStepPage(`https://www.notion.so/Bills-${ID}`), { id: ID, label: "Notion page" }, "a pasted link");
assert.deepEqual(readStepPage({ id: ID, label: "  Bills\nand money " }), { id: ID, label: "Bills and money" }, "a saved page, its label on one line");
assert.deepEqual(readStepPage({ id: "415de330-89c1-81df-9e8f-e28c963841e8", label: "" }), { id: ID, label: "Notion page" }, "dashes are fine");
assert.equal(readStepPage("https://example.com/not-notion"), undefined);
assert.equal(readStepPage({ id: "nope" }), undefined);
assert.equal(readStepPage(null), undefined);
assert.equal(pageLabel("x".repeat(200)).length, 80);
assert.deepEqual(defaultPageOf({ [DEFAULT_PAGE.id]: ID2, [DEFAULT_PAGE.name]: "Job reports" }), { id: ID2, label: "Job reports" });
assert.equal(defaultPageOf({}), null);
assert.equal(defaultPageOf(null), null);

const def = { id: ID2, label: "Job reports" };
const own = { id: ID, label: "Bills" };
assert.equal(pageFor({ tools: ["gmail_search_mail"] }, def), null, "no Notion report, no page");
assert.deepEqual(pageFor({ tools: [NOTION_REPORT] }, def), def, "the default when the step names none");
assert.deepEqual(pageFor({ tools: [NOTION_REPORT], page: own }, def), own, "the step's own page wins");
assert.deepEqual(pagesToCheck([{ tools: [NOTION_REPORT] }, { tools: [NOTION_REPORT], page: own }, { tools: [NOTION_REPORT], page: own }, {}], def), [ID2, ID], "each page once");
assert.deepEqual(pagesToCheck([{ tools: [NOTION_REPORT] }], null), []);
assert.match(pageProblem({ tools: [NOTION_REPORT] }, null)!, /no page to go under/);
assert.equal(pageProblem({ tools: [NOTION_REPORT] }, def), null);
assert.equal(pageProblem({ tools: [NOTION_REPORT] }, def, new Map([[ID2, true]])), null);
assert.match(pageProblem({ tools: [NOTION_REPORT], page: own }, def, new Map([[ID, false]]))!, /can't reach the Notion page “Bills”/);
assert.equal(pageProblem({ tools: ["report_email_owner"] }, null), null, "only the Notion report needs a page");
assert.equal(afterWords(["gmail_search_mail"], null), null);
assert.equal(afterWords([NOTION_REPORT, "report_email_owner", "report_leads"], own), "When this step is done: a Notion page under “Bills”, an email to you, new leads saved to the leads list.");

// ---- what a map may hold
const cat: Catalog = {
  tools: {
    gmail_search_mail: { kind: "read", label: "Search mail" }, report_notion_page: { kind: "report", label: "Write a Notion page" },
    report_email_owner: { kind: "report", label: "Email me the result" }, report_leads: { kind: "report", label: "Add leads to the leads list" },
    report_morning_brief: { kind: "report", label: "Send the morning brief" }, gmail_draft_lead: { kind: "action", label: "Draft an email to a lead" },
  },
  models: new Set(["claude-sonnet-5-5"]),
};
const step = (x: Record<string, unknown> = {}) => ({ title: "Find bills", kind: "model", model: "claude-sonnet-5-5", instructions: "Find bills.", doneWhen: "Listed", tools: ["gmail_search_mail", NOTION_REPORT], ...x });
{
  const { map, problems } = readMap({ title: "Bills", steps: [step({ page: { id: ID, label: "Bills" } })] }, cat);
  assert.deepEqual(problems, []);
  const s = map.steps[0] as ModelStep;
  assert.deepEqual(s.tools, ["gmail_search_mail", NOTION_REPORT], "a report tool rides with the reads");
  assert.deepEqual(s.page, { id: ID, label: "Bills" });
  const lean = readMap({ title: "Bills", steps: [step({ tools: ["gmail_search_mail"], page: { id: ID } })] }, cat).map.steps[0] as ModelStep;
  assert.equal(lean.page, undefined, "a page is kept only on a step that writes a Notion page");
  assert.match(readMap({ title: "Bills", steps: [step({ tools: ["report_morning_brief"] })] }, cat).problems.join(" "), /Send the morning brief isn't a tool a step can use/, "other report tools stay code's own");
  const act = readMap({ title: "Leads", steps: [step({ kind: "action", tools: ["report_leads"], action: "gmail_draft_lead", page: `https://www.notion.so/${ID}` })] }, cat);
  assert.deepEqual(act.problems, []);
  assert.deepEqual((act.map.steps[0] as { tools: string[] }).tools, ["report_leads"]);
}

// ---- preflight: a real start needs a page OPERATOR can reach
{
  const map: JobMap = readMap({ title: "Bills", steps: [step({ doer: "s_abc123def456" })] }, cat).map;
  const facts: PreflightFacts = { modelsReady: new Set(["claude-sonnet-5-5"]), connected: new Set(["gmail_search_mail", NOTION_REPORT]), realRunsOn: true };
  assert.deepEqual(preflight(map, facts, false, cat), [], "not checked when the caller names no default (it isn't known)");
  const none = preflight(map, { ...facts, notionDefault: null }, false, cat);
  assert.equal(none.length, 1);
  assert.match(none[0].why, /no page to go under/);
  assert.equal(none[0].fix.href, NOTION_HREF, "the fix opens Connections › Notion");
  assert.deepEqual(preflight(map, { ...facts, notionDefault: def, notionReach: new Map([[ID2, true]]) }, false, cat), []);
  assert.match(preflight(map, { ...facts, notionDefault: def, notionReach: new Map([[ID2, false]]) }, false, cat)[0].why, /can't reach/);
  assert.deepEqual(preflight(map, { ...facts, notionDefault: null }, true, cat), [], "a practice run writes nothing, so needs no page");
}

// ---- a chat keeps the owner's picks
{
  const base: JobMap = readMap({ title: "Bills", steps: [step({ key: "find_bills", page: { id: ID, label: "Bills" } })] }, cat).map;
  const reply: JobMap = readMap({ title: "Bills", steps: [step({ key: "find_bills", tools: ["gmail_search_mail"], instructions: "Find every bill." }), step({ key: "new_one", title: "New one", tools: ["gmail_search_mail", "report_email_owner"] })] }, cat).map;
  const kept = keepReports(base, reply);
  assert.deepEqual((kept.steps[0] as ModelStep).tools, ["gmail_search_mail", NOTION_REPORT], "the saved step keeps its report");
  assert.deepEqual((kept.steps[0] as ModelStep).page, { id: ID, label: "Bills" });
  assert.equal((kept.steps[0] as ModelStep).instructions, "Find every bill.", "the reply's words stay");
  assert.deepEqual((kept.steps[1] as ModelStep).tools, ["gmail_search_mail"], "a reply never adds one");
  const draft = cleanDraft({ title: "Bills", steps: [{ title: "Find bills", kind: "model", tools: ["gmail_search_mail", NOTION_REPORT], instructions: "x" }] }, cat, null, "claude-sonnet-5-5");
  assert.deepEqual((draft.map.steps[0] as ModelStep).tools, ["gmail_search_mail"], "a draft holds no report tool");
  assert.ok(!draft.left.some((l) => /Write a Notion page/.test(l)), "and says nothing about one");
  assert.ok(!draft.wanted.length, "nor counts it as a tool wanted");
  const labels = { gmail_search_mail: "Search mail", [NOTION_REPORT]: "Write a Notion page" };
  assert.match(stepSub(base.steps[0], labels), / · reads Search mail, then write a notion page$/, "the report comes after the reads");
}

// ---- wiring
const jm = read("core/jobmaps.ts");
assert.match(jm, /reportPage: s\.page \? \{ id: s\.page\.id, label: s\.page\.label \} : null/, "the doer writes under the step's own page");
assert.match(jm, /own\.reportPage \?\? \(own\.tools\.includes\(NOTION_REPORT\) \? await defaultJobPage\(\)/, "else the default, read when it runs");
assert.match(jm, /const c = await checkPage\(id\);\s*if \(!c\.ok\) return \{ ok: false/, "the save checks a step's page with Notion");
assert.match(jm, /reachPages\(pagesToCheck\(/, "a real start checks the pages again");
assert.match(jm, /deliver: !run\.practice/, "a practice run delivers nothing");
const menu = read("dashboard/jobmaps.ts");
assert.match(menu, /\(t\.kind === "report" && isStepReport\(t\.id\)\)/, "the editor lists them with the reads");
assert.match(menu, /!t\.after && !isAddedToolId/, "a draft from words isn't offered them");
const si = read("dashboard/components/connectionSignIns.tsx");
assert.match(si, /id === "notion"[\s\S]*?Default page for job pages[\s\S]*?notionPickJobPage/, "the default page is set on Connections › Notion");
const acts = read("dashboard/connectionActions.ts");
assert.match(acts, /export async function notionPickJobPage[\s\S]*?asRole\("owner"\)[\s\S]*?checkPage\(id\)[\s\S]*?audit\(/, "owner only, checked with Notion, audited");
const ed = read("dashboard/components/jobsClient.tsx");
assert.match(ed, /function PageUnder/, "the step picks where its page goes");
assert.match(ed, /jb-chip after/, "a report tool shows as after it's done");

console.log("check:job-reports passed");
