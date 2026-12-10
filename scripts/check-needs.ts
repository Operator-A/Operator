// Needs a tool (docs/needs.md, slice 1): the menu a run may name from (only catalog tools an owner can give that the agent
// doesn't hold, never the desk or OPERATOR's own plumbing, `none` always, Ask the owner only when it isn't offered), one
// need_tool call checked (from the menu, once, a short why, at most 3), needs read back from a stored row, what each need
// offers the owner now (give, connect, locked, has, none, Can do) and when Run again is offered, the back link a
// connection page may show, and the wiring: project runs hold the ask and desk tools and Name a tool you need, a run that
// names one goes back to To do without counting as a failure, Start clears the needs, Give it is the owner's, read again
// from the task and from code, through the Can do code at Ask me, Do it myself is an approver's and only for a stuck task,
// Klaviyo campaign drafts go to any agent given them (decided 2026-12-10), and the migration adds both columns.
// Run: npm run check:needs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ASK_NEED, NEED_CAPS, NEED_TOOL, NONE, canRunAgain, checkNeed, cleanWhy, needsFromText, needMenu, needRule, needState, readNeeds, safeBack, type MenuTool } from "../core/need-rules";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const cat: MenuTool[] = [
  { id: "klaviyo_campaign_draft", label: "Draft a Klaviyo campaign", kind: "action", group: "klaviyo" },
  { id: "klaviyo_lists", label: "Email lists", kind: "read", group: "klaviyo" },
  { id: "web_fetch", label: "Read a web page", kind: "read", group: "web" },
  { id: "calc_margin", label: "Margin", kind: "calculate", group: "calculate" },
  { id: "desk_save", label: "Save to desk", kind: "report", group: "desk" },
  { id: "hand_out", label: "Hand out work", kind: "read", group: "agents" },
  { id: "kpi_snapshot", label: "Snapshot", kind: "report", group: "supabase", codeOnly: true },
  { id: "notion_report", label: "Notion report", kind: "report", group: "notion" },
];

// the menu
{
  const m = needMenu(cat, ["klaviyo_lists"], true);
  assert.ok(m.ids.has("klaviyo_campaign_draft") && m.ids.has("web_fetch") && m.ids.has("calc_margin"), "write, read and calculate tools an owner can give");
  assert.ok(!m.ids.has("klaviyo_lists"), "never a tool the agent already holds");
  assert.ok(!m.ids.has("desk_save") && !m.ids.has("hand_out") && !m.ids.has("kpi_snapshot") && !m.ids.has("notion_report"), "never the desk, OPERATOR's own plumbing, code-only or report tools");
  assert.ok(m.ids.has(NONE), "none is always there");
  assert.ok(!m.ids.has(ASK_NEED), "Ask the owner isn't on the menu while the run holds it");
  assert.ok(needMenu(cat, [], false).ids.has(ASK_NEED), "it is while its Can do row is Off");
  assert.match(m.text, /klaviyo: klaviyo_campaign_draft/, "listed by group");
  assert.match(needRule(m.text), new RegExp(`${NEED_TOOL}.*at most ${NEED_CAPS.perRun}`), "the rule names the tool and the cap");
}

// one call
{
  const menu = needMenu(cat, [], true).ids;
  assert.deepEqual(checkNeed({ tool: " Klaviyo_Campaign_Draft ", why: "To save  the three\nemails as drafts." }, menu, []), { row: { tool: "klaviyo_campaign_draft", why: "To save the three emails as drafts." } }, "trimmed, lower case, one line");
  assert.ok("problem" in checkNeed({ tool: "send_anything", why: "x" }, menu, []), "a tool not on the menu is refused");
  assert.ok("problem" in checkNeed({ tool: "web_fetch", why: "  " }, menu, []), "a why is needed");
  assert.ok("problem" in checkNeed({ tool: "web_fetch", why: "x" }, menu, [{ tool: "web_fetch", why: "y" }]), "once each");
  assert.ok("problem" in checkNeed({ tool: NONE, why: "x" }, menu, [{ tool: "a" }, { tool: "b" }, { tool: "c" }]), `at most ${NEED_CAPS.perRun}`);
  assert.equal(cleanWhy("x".repeat(300)).length, NEED_CAPS.whyChars, "the why is cut");
}

// read back
assert.deepEqual(readNeeds(null), []);
assert.deepEqual(readNeeds([{ tool: "web_fetch", why: "a" }, { tool: "web_fetch", why: "b" }, { tool: "../x", why: "c" }, { tool: 5 }, { tool: "none", why: "d" }, { tool: "x1" }, { tool: "x2" }]).map((n) => n.tool), ["web_fetch", "none", "x1"], "well-formed, once, at most the cap");

// what a need offers now
const f = (o: Partial<{ known: boolean; held: boolean; open: boolean; connected: boolean }>) => ({ known: true, held: false, open: true, connected: true, ...o });
assert.equal(needState("web_fetch", f({})), "give");
assert.equal(needState("klaviyo_campaign_draft", f({ connected: false })), "connect");
assert.equal(needState("bank_write", f({ open: false })), "locked", "a rule in code keeps it for other agents");
assert.equal(needState("web_fetch", f({ held: true })), "has", "given since");
assert.equal(needState(NONE, f({ known: false })), "none");
assert.equal(needState(ASK_NEED, f({ known: false })), "cando");
assert.equal(needState("gone_tool", f({ known: false })), "none", "a tool no longer in code offers nothing");
assert.ok(canRunAgain(["has", "has"]) && canRunAgain(["has", "cando"]), "Run again once everything is given");
assert.ok(!canRunAgain(["has", "give"]) && !canRunAgain(["none"]) && !canRunAgain(["locked"]) && !canRunAgain([]), "not before, and never for nothing or a locked tool");

// the back link
assert.equal(safeBack("/projects/37f42f25-cb82-49a9-bfd5-172a64658495"), "/projects/37f42f25-cb82-49a9-bfd5-172a64658495");
for (const bad of ["https://evil.example", "//evil.example", "/projects/../settings", "/agents/x", 5, null]) assert.equal(safeBack(bad), null, `refused: ${String(bad)}`);

// wiring
{
  const p = read("core/projects.ts");
  const run = p.slice(p.indexOf("export async function runProjectTask"), p.indexOf("// ---- Chain tasks"));
  assert.match(run, /askTools\(task\.agent_id\)/, "project runs get Ask you questions while its row is Allow (the slice 1 fix)");
  assert.match(run, /DESK_TOOL_IDS/, "and the desk tools");
  assert.match(run, /desk: true/, "with the desk's finish");
  assert.match(run, /needTool\(menu\.ids, held\)/, "and Name a tool you need, its menu from code");
  assert.match(run, /needMenu\(TOOL_LIST, spec\.tools, !!asking\)/, "the menu is the catalog minus what it holds");
  assert.match(run, /withRun\(task\.agent_id, PROJECT_TRIGGER/, "still one run through withRun");
  assert.match(run, /if \(ok && held\.needs\.length\)[\s\S]*stuckTask\(/, "a finished run that named a need goes back stuck");
  const stuck = p.slice(p.indexOf("async function stuckTask"), p.indexOf("const toolName"));
  assert.match(stuck, /state: "todo"/, "to To do, not Check");
  assert.match(stuck, /failed: false/, "not marked failed");
  assert.match(stuck, /addSpend\(task\.project_id, patch\.cost_usd, "checkin"\)/, "its cost counts but the fail streak stays");
  assert.match(p.slice(p.indexOf("export async function startTask"), p.indexOf("export async function startTask") + 2200), /needs: null/, "Start clears the needs");
  const take = p.slice(p.indexOf("export async function takeTask"), p.indexOf("export async function taskNeed"));
  assert.match(take, /\.eq\("state", "todo"\)\.not\("needs", "is", null\)/, "Do it myself only for a stuck task");
  assert.match(take, /state: "check"/, "to Check, for the person's Done");
  const need = p.slice(p.indexOf("export async function taskNeed"), p.indexOf("export const logGive"));
  assert.match(need, /r\.state !== "todo" \|\| !readNeeds\(r\.needs\)\.some/, "Give it reads the need again from the task");
}
{
  const a = read("dashboard/actions.ts");
  const give = a.slice(a.indexOf("export async function giveNeededTool"), a.indexOf("/** Cancels an action in its undo window"));
  assert.match(give, /^export async function giveNeededTool[^\n]*\n\s*const \{ me, no \} = await asRole\("owner"\); if \(no\) return no;/, "owner only, first");
  assert.match(give, /hasOwnProperty\.call\(CATALOG, tool\)/, "the tool is read again from code");
  assert.match(give, /await taskNeed\(taskId, tool\)/, "and from the task");
  assert.match(give, /applyUse\(me, got\.agentId[\s\S]*t\.kind === "action" \? "ask" : "allow"/, "through the Can do code: a write at Ask me, a read simply on");
  assert.match(give, /audit\(me, "set_tool_use"/, "logged on Audit");
  assert.doesNotMatch(give, /startTask|enqueue/, "it never starts the task again");
  const pa = read("dashboard/projectActions.ts");
  assert.match(pa.slice(pa.indexOf("export async function takeProjectTask")), /^export async function takeProjectTask[^\n]*\n\s*const \{ me, no \} = await asRole\("approver"\)/, "Do it myself is an approver's tap");
}
{
  const t = read("core/need-tool.ts");
  assert.match(t, /kind: "report", group: "desk"/, "a desk report tool: never a gateway action, never filed for the owner");
  assert.doesNotMatch(t, /callWriteTool|trust_levels|@\/core\/gateway|setLevel/, "it gives nothing");
  assert.match(read("core/gateway/policy.ts"), /\[CAMPAIGN_DRAFT\]: \{[\s\S]{0,200}agents: "granted",\s*grant: "klaviyo_campaign_draft"/, "Klaviyo campaign drafts: any agent the owner gives it to (decided 2026-12-10)");
  assert.match(read("core/gateway/index.ts"), /refuseProposal\(a\.agent_id, CAMPAIGN_DRAFT, a\.target, args as unknown as Record<string, unknown>, 200, await grantsOf\(a\.agent_id\)\)/, "and checked again against its grants when applied");
  const m = read("supabase/migrations/20270213090000_run_needs.sql");
  assert.match(m, /alter table agent_runs add column if not exists needs jsonb/);
  assert.match(m, /alter table project_tasks add column if not exists needs jsonb/);
  assert.match(m, /jsonb_array_length\(needs\) <= 3/, "the cap in the database too");
  assert.match(read("app/(room)/connections/[id]/page.tsx"), /back=\{safeBack\(sp\.back\)\}/, "the back link is checked");
  assert.match(read("CLAUDE.md"), /need_tool[\s\S]{0,200}never a grant/, "the hard rule says a need is never a grant");
}
{
  // a call to a tool the agent lacks counts as naming it, only through need_tool's own check (so only menu tools)
  const r = read("core/runner.ts");
  assert.match(r, /const nt = cat\[NEED_TOOL\];[\s\S]{0,200}nt\.collect\(\{ tool: name, why: "Tried to use it in this run\." \}, \(held\[NEED_TOOL\] \?\?= \[\]\)\)/, "a missing tool's call goes through need_tool's check");
  assert.match(r, /spec\.tools\.includes\(NEED_TOOL\)/, "only when need_tool is offered to this run");
  assert.match(read("core/projects.ts"), /const memoryBlock = \[needRule\(menu\.text\),/, "the need rule comes first in a project run");
  assert.match(needRule("x"), /reaches no one/, "the rule says prose about a missing tool reaches no one");
}
{
  // a menu id written in the result counts, matched whole, menu only, at most 3
  const menu = new Set(["klaviyo_campaign_draft", "ga_report", "shopify_tags", "web_page", NONE, ASK_NEED]);
  assert.deepEqual(needsFromText("I asked for klaviyo_campaign_draft. Once it's given, rerun me.", menu).map((n) => n.tool), ["klaviyo_campaign_draft"]);
  assert.deepEqual(needsFromText("no klaviyo_campaign_drafts here, nor xklaviyo_campaign_draft", menu), [], "matched whole");
  assert.deepEqual(needsFromText("none of this; ask_owner", menu), [], "none and ask never count");
  assert.equal(needsFromText("ga_report shopify_tags web_page klaviyo_campaign_draft ga_report", menu).length, NEED_CAPS.perRun);
  assert.deepEqual(needsFromText("Klaviyo campaign draft tool", menu), [], "only exact ids");
  assert.match(read("core/projects.ts"), /if \(ok && !held\.needs\.length\) \{\s*held\.needs = needsFromText\(text, menu\.ids\);/, "used only when need_tool wasn't called");
  assert.match(read("core/project-rules.ts"), /call need_tool for it before finish/, "the task note itself says to call it");
}
console.log("check:needs ok");
