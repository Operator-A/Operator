// The audit log (docs/usage.md, slice 2): `npm run check:audit`. Pure: reads source, no database.
// Every server action is either audited (adds a row with audit(me, ...) once it has worked) or named
// below as not audited, with why. A new action fails this check until it is put in one list.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { migration } from "./lib/schema";

const AUDITED = [
  // uploaded exports (card 160)
  "exportUpload", "exportRemove",
  // approvals and the gateway
  "approve", "approveEdited", "sendBackCard", "settleCardLesson", "reject", "approveLike", "decideChainOk", "retryAction", "acceptPromotion", "declinePromotion", "trustToDraft", "cancelAction",
  // the org switch, duty, schedules and real runs (they spend money)
  "turnOrgBackOn", "startFirstJob", "turnOffOrg", "setEnabled", "setAgentTime",
  // caps, vendors, suppressions
  "setCap", "addVendor", "suppressEmail",
  // the builder and the flow
  "graduateAgent", "skipTraining", "sendBackToTraining", "rehireAgent", "setRowUse", "goBack", "setBuiltBudget", "saveChain",
  // Connections
  "mcpDisconnect", "mcpSaveKey", "claudeSaveKey", "claudeRemoveKey", "claudeSetVia", "modelSaveKey", "modelRemoveKey", "hookSaveSecret", "hookRemove", "vaultReseal", "klaviyoPickList", "ga4PickProperty", "githubSetRepo", "metaSetTarget", "metaSetAccount", "customAdd", "customScopes", "customKey", "customToolOn", "customToolOff", "hostedToolUse", "customNumbers", "customPause", "customRemove",
  // goals steer what the agents plan around (goals from connector numbers slice 2)
  "saveGoal", "setGoal",
  // people and roles
  "peopleAdd", "peopleSetRole", "peopleRemove",
  // the business's own words, which every agent is told
  "saveBusinessProfile", "saveWhereThingsGo", "saveProductFacts", "saveDailyNumbers", "saveTimeZone",
  // first-run setup: the business name and website, installing the picked tasks, a task asked for, the store snapshot
  "setupTools", "setupPickTasks", "setupAskTask", "setupShopifyConnect", "setupSnapshot",
  // the setup check (card 281): a model run, and the founder skipping or reopening a finding
  "startSetupCheck", "skipFinding", "reopenFinding", "fixFinding",
  // the org chart: budgets, email caps, who holds a seat, drafts routing
  
  // proposals change an agent's spec or routine
  "proposalAccept", "proposalDecline",
  // a new department: the owner files it from Avery's draft, or throws the draft away
  "proposeDepartment", "discardDepartmentDraft",
  // packs installed into a running business: a department, or an agent into an open seat with the actions turned on
  
  // a business's own packs (packs slice 6): an upload or export kept, and one removed
  
  // OPERATOR's own MCP server: an app (Claude) connected or disconnected
  "allowApp", "disconnectApp",
  // agents that run in Claude: the routine a linked agent fires, and moving it into OPERATOR
  "setRunsOn",
  // the skills library (docs/skills.md, skills library slice 1): what agents follow when a task fits
  "newSkill", "saveSkill", "goBackSkillAt", "setSkillOn",
  // slice 2: the owner keeps or discards a suggestion, and adds a kept lesson to a skill
  "keepSkillSuggestion", "discardSkillSuggestion", "addCatalogSkill", "importSkillMd", "takeSkillUpdate",
];

// not audited: they change nothing an agent may do, spend or reach, or keep their own history
const NOT_AUDITED: Record<string, string> = {
  dryRun: "reads only, no model, nothing logged",
  setupCheckState: "reads the check's row while the card polls; changes nothing",
  setupGo: "which step of setup is on screen; changes nothing else",
  setupToCompany: "leaves First run for Jobs (home); changes nothing else",
  setupBrandStart: "opens the next brand book section; changes nothing else",
  setupBrandDone: "moves setup from its Brand book step to Pick your tasks; changes nothing else",
  setupUses: "the tools ticked in setup, kept before a sign-in; connects nothing",
  setupAiDone: "moves setup from Your AI to the Brand book; connecting happens on OPERATOR's own sign-in page, audited there",
  myAppStatus: "reads whether the member's own app is connected; changes nothing",
  applyWaiting: "applies approvals already audited",
  react: "feedback on a run, kept as a reaction",
  retireAgent: "core/lifecycle.ts retireNow writes its retire_agent row as the member (the Retired list reads it), for this tap and a retire proposal alike",
  forgetMemoryLine: "memory keeps its own timeline with the actor",
  keepLessonAt: "memory keeps its own timeline with the actor",
  discardLessonLine: "memory keeps its own timeline with the actor",
  customCheck: "reads the server's tool list; a change pauses it on its own",
  connectorAsk: "a request for a connector, no access",
  connectorClose: "closes a request, no access",
  planJobDone: "a to-do ticked",
  refreshGoalNumbers: "reads tools with their usual inputs to list numbers; changes nothing an agent may do",
  talkOnCard: "a talk message to the agent on an approval card, kept in approval_talk",
  openCardTalk: "only reads a card's talk",
  reviseWithTalk: "sends the card back through sendBackCard, which audits",
};

// actions whose audit row is written by the shared decide code they call after asRole (core/decide.ts, channels slice
// 2), so a Telegram tap writes the same row: the action must call it, and it must audit as the member it was given
const DECIDED_IN_CORE: Record<string, string> = { approve: "approveCard", reject: "rejectCard" };
const decideSrc = readFileSync("core/decide.ts", "utf8");
for (const fn of [...Object.values(DECIDED_IN_CORE), "answerCard"]) {
  const body = decideSrc.slice(decideSrc.indexOf(`export async function ${fn}(`)).split(/\nexport /)[0];
  assert.match(body, /await audit\(me, "[a-z_]+"/, `core/decide.ts: ${fn} adds an audit row`);
}

const files = ["dashboard/actions.ts", "dashboard/orgActions.ts", "dashboard/connectionActions.ts", "dashboard/goalActions.ts", "dashboard/proposalActions.ts", "dashboard/peopleActions.ts", "dashboard/setupActions.ts", "dashboard/setupCheckActions.ts", "dashboard/mcpActions.ts", "dashboard/skillActions.ts", "dashboard/editActions.ts"];
const seen = new Set<string>();
for (const f of files) {
  const src = readFileSync(f, "utf8");
  const parts = src.split(/\nexport async function /).slice(1);
  for (const p of parts) {
    const name = p.match(/^(\w+)/)![1];
    const body = p.split(/\n(?:export |\/\*\*|\/\/ ----)/)[0];
    seen.add(name);
    if (name in DECIDED_IN_CORE && AUDITED.includes(name)) {
      assert.ok(body.includes(`${DECIDED_IN_CORE[name]}(me,`), `${f}: ${name} calls ${DECIDED_IN_CORE[name]}, which audits`);
      assert.match(body, /const \{ me, no \} = await asRole\(/, `${f}: ${name} audits as the signed-in member`);
    } else if (AUDITED.includes(name)) {
      assert.match(body, /await audit\(me, (?:"[a-z][a-z0-9_]{1,40}"|\w+ \? "[a-z][a-z0-9_]{1,40}" : "[a-z][a-z0-9_]{1,40}")/, `${f}: ${name} adds an audit row`);
      assert.match(body, /const \{ me, no \} = await asRole\(/, `${f}: ${name} audits as the signed-in member`);
      if (!/^import \{ audit \} from "@\/core\/audit";$/m.test(src)) assert.fail(`${f} imports audit`);
    } else {
      assert.ok(name in NOT_AUDITED, `${f}: ${name} is a new action: add it to AUDITED or NOT_AUDITED in scripts/check-audit.ts`);
    }
  }
}
for (const n of [...AUDITED, ...Object.keys(NOT_AUDITED)]) assert.ok(seen.has(n), `${n} is listed but isn't an action`);

// the table is append-only and every org reads only its own rows
const sql = migration("20261208090000_audit_log.sql"); // check:baseline checks the same in the public repo
if (sql) {
  assert.match(sql, /revoke update, delete, truncate on audit_log from authenticated, anon, service_role/);
  assert.match(sql, /create policy org_rows on audit_log/);
}
console.log(`check:audit ok (${AUDITED.length} actions audited, ${Object.keys(NOT_AUDITED).length} not)`);
