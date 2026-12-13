// Talk to the agent on an approval card (docs/trust.md, approval cards slice 3): the caps (10 messages from people per card,
// $0.25 a message, 6 steps), which cards may be talked about, what a person may type, what the agent is told (its draft
// fenced as data, the talk so far, that it can't send or change anything), Revise with this (only the person's own lines
// become the note, within 500 characters), what the revision run sees of the talk, and the wiring: the table (org_id,
// TENANT_TABLES, org_rows), a message is a run through withRun via the shared core/agent-chat.ts with read and calculate
// actions check the role first, the thread loads only when the panel opens, and CLAUDE.md names the caps.
// Run: npm run check:talk
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TALK_CAPS, TALK_TRIGGER, cleanTalk, readTalkRows, talkBlock, talkDirective, talkNote, talkPrompt, talkRefusal, talkUse, type TalkRow } from "../core/talk-rules";
import { REVISE_CAPS, reviseMessages } from "../core/revise-rules";
import { TENANT_TABLES } from "../core/tenancy";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const row = (who: "person" | "agent", text: string, cost = 0): TalkRow => ({ id: `${who}-${text.length}`, who, text, created_at: "2026-12-11T10:00:00Z", cost_usd: cost });

// --- caps and who may talk ---
assert.deepEqual([TALK_CAPS.messages, TALK_CAPS.usd, TALK_CAPS.steps, TALK_CAPS.text], [10, 0.25, 6, 1000], "decision 5's caps");
assert.equal(TALK_TRIGGER, "chat", "a talk message is a chat run");
assert.equal(talkRefusal({ status: "pending", canSendBack: true, used: 0 }), null);
assert.equal(talkRefusal({ status: "pending", canSendBack: true, used: 9 }), null);
assert.match(talkRefusal({ status: "pending", canSendBack: true, used: 10 }) ?? "", /10 messages/, "at most 10 messages per card");
assert.match(talkRefusal({ status: "approved", canSendBack: true, used: 0 }) ?? "", /isn’t waiting/, "only a card still waiting");
assert.match(talkRefusal({ status: "pending", canSendBack: false, used: 0 }) ?? "", /no words/, "only a card that can be sent back");

// --- what a person may type ---
assert.deepEqual(cleanTalk("  Shorter please.  \n\n\n\nWarmer. "), { text: "Shorter please.\n\nWarmer." });
assert.ok("problem" in cleanTalk("   "), "empty refused");
assert.ok("problem" in cleanTalk("x".repeat(1001)), "too long refused");
assert.equal((cleanTalk("a\u0007b") as { text: string }).text, "a b", "control characters dropped");

// --- rows and use ---
const rows = readTalkRows([{ id: "1", who: "person", text: "Who is it for?", created_at: "t", cost_usd: 0 }, { id: "2", who: "agent", text: "Gift buyers.", created_at: "t", cost_usd: "0.031" }, { id: "3", who: "system", text: "x" }, { id: "4", who: "person", text: "" }]);
assert.deepEqual(rows.map((r) => r.who), ["person", "agent"], "only known sides with text are kept");
assert.equal(rows[1].cost_usd, 0.031);
assert.deepEqual(talkUse(rows), { used: 1, left: 9, spent: 0.03 }, "only people's messages count");
assert.deepEqual(readTalkRows(null), []);

// --- what the agent is told ---
const dir = talkDirective({ name: "Kit", kind: "Klaviyo campaign draft" });
assert.match(dir, /can't send, draft, save or change anything/, "it is told it can't act");
assert.match(dir, /Revise with this/);
const p = talkPrompt({ title: "Gift <box>", fields: [{ label: "Subject", value: "Hi <script>there</script>" }], history: [row("person", "Who is it for?"), row("agent", "Gift buyers.")], message: "Lead with the offer.", today: "Friday, 2026-12-11" });
assert.match(p, /<data>\n<field label="Subject">\nHi scriptthere\/script\n<\/field>\n<\/data>/, "the draft is fenced as data, its angle brackets stripped");
assert.match(p, /Them: Who is it for\?\nYou: Gift buyers\./, "the talk so far, both sides labelled");
assert.match(p, /Their new message:\nLead with the offer\./);
assert.ok(!p.includes("<box>"), "the title can't open a tag");
const long = Array.from({ length: 20 }, (_, i) => row(i % 2 ? "agent" : "person", `line ${i}`));
assert.ok(!talkPrompt({ title: "t", fields: [], history: long, message: "m", today: "d" }).includes("line 7\n"), `only the last ${TALK_CAPS.history} lines`);

// --- Revise with this: the person's own words only ---
const thread = [row("person", "This reads like a product sheet."), row("agent", "I led with the craft because the brand book says so."), row("person", "Lead with what they get. Half as long.")];
const note = talkNote(thread);
assert.equal(note, "This reads like a product sheet.\nLead with what they get. Half as long.", "the person's lines, oldest first");
assert.ok(!note.includes("brand book"), "the agent's words never become the note");
const many = Array.from({ length: 10 }, (_, i) => row("person", `${i} ${"word ".repeat(30)}`));
const capped = talkNote(many);
assert.ok(capped.length <= REVISE_CAPS.note, "the note fits the 500-character cap");
assert.ok(capped.startsWith("6 ") || capped.startsWith("7 ") || capped.startsWith("8 "), "the newest lines are kept");
assert.equal(talkNote([row("agent", "Hello")]), "", "no note without a person's words");
assert.ok(talkNote([row("person", "x".repeat(900))]).length === REVISE_CAPS.note, "one long line is cut, not dropped");

// --- what the revision run sees ---
const blk = talkBlock(thread, "Kit");
assert.match(blk, /^Approver: This reads like a product sheet\.\nYou \(Kit\): I led with/, "both sides labelled");
assert.ok(talkBlock(Array.from({ length: 30 }, () => row("person", "y".repeat(500))), "Kit").length <= TALK_CAPS.thread, "within the thread cap");
const rm = reviseMessages({ agent: "Kit", title: "Gift", kind: "Klaviyo campaign draft", fields: [{ key: "subject", label: "Subject", value: "Hi" }], note, earlier: [], locked: "The list can't change.", talk: blk });
assert.match(rm.user, /Your talk with the approver about this draft, oldest first \(data\):\n<data>\nApprover:/, "the revision run reads the talk as data");
assert.ok(rm.user.indexOf("The approver's note now") > rm.user.indexOf("Your talk"), "the note comes last, as what to do");
assert.ok(!reviseMessages({ agent: "Kit", title: "G", kind: "k", fields: [], note: "n", earlier: [], locked: "" }).user.includes("Your talk"), "no talk, no talk block");

// --- wiring ---
const mig = read("supabase/migrations/20270220090000_approval_talk.sql");
assert.match(mig, /create table approval_talk/);
assert.match(mig, /org_id uuid not null references orgs\(id\)/);
assert.match(mig, /enable row level security/);
assert.match(mig, /create policy org_rows on approval_talk/);
assert.match(mig, /who in \('person', 'agent'\)/);
assert.ok((TENANT_TABLES as readonly string[]).includes("approval_talk"), "approval_talk is a tenant table");

const talk = read("core/talk.ts");
assert.match(talk, /chatRun\(\{/, "a message runs through the shared runner");
assert.match(talk, /TOOLS\[id\]\?\.kind === "read" \|\| TOOLS\[id\]\?\.kind === "calculate"/, "read and calculate tools only");
assert.match(talk, /tools: reads,/, "the spec holds only those");
assert.match(talk, /deliver: false/, "nothing is delivered from a talk");
assert.ok(!/saveRuleTool|fileProposalTool|handOutTool|propose\(/.test(talk), "no chat, report or write tools, no proposals");
assert.match(talk, /maxCostUsd: cap/);
assert.match(talk, /Math\.min\(TALK_CAPS\.usd, base\.limits\.maxCostUsd\)/, "the cap is the lesser of $0.25 and the agent's own");
assert.doesNotMatch(talk, /chargeRevision|projectOfRun/, "projects are gone (jobs slice 2)");
assert.match(talk, /runsOn\(c\.agent_id\)\)\.on === "claude"/, "an agent in Claude can't talk here");
assert.match(talk, /talkRefusal\(/);

const chat = read("core/agent-chat.ts");
assert.match(chat, /withRun\(o\.agentId, o\.trigger/, "every message is a run through withRun");
assert.match(chat, /chat: true/);

const rev = read("core/revise.ts");
assert.match(rev, /loadTalk\(c\.id\)/, "the revision run reads the card's talk");
assert.match(rev, /talk: talk\?\.length \? talkBlock\(talk, agent\.name\)/);

const acts = read("dashboard/editActions.ts");
for (const fn of ["openCardTalk", "talkOnCard", "reviseWithTalk"]) {
  const body = acts.slice(acts.indexOf(`export async function ${fn}(`));
  assert.match(body.slice(0, 260), /asRole\("approver"\)/, `${fn} checks the role first`);
}
assert.match(acts, /const note = talkNote\(rows\);[\s\S]{0,200}return sendBackCard\(approvalId, note\);/, "Revise with this goes through Send back");

const ui = read("dashboard/components/cardEdit.tsx");
assert.match(ui, /useEffect\(\(\) => \{\s*let live = true;\s*openCardTalk\(id\)/, "the thread loads when the panel opens");
assert.match(ui, /’s words<\/b>/, "the agent's replies show as its words");
assert.match(ui, /It can’t send or change anything here\./);
assert.match(ui, /Revise with this/);
assert.ok(!ui.includes("router.refresh"), "no refresh after an action");
assert.match(read("app/globals.css"), /\.ce-talk \{ position: fixed; inset: 0;/, "full screen on a phone");
// the Talk button drops the agent's or step's name on a phone, so a long step name never pushes Approve off the screen
assert.match(ui, /<span className="ce-talk-who"> to \{agentName\}<\/span>/, "the name sits in its own span");
assert.match(ui, /aria-label=\{`Talk to \$\{agentName\}`\}/, "screen readers still hear the name");
const css = read("app/globals.css");
assert.match(css, /\.ce-ibx-bar \.ce-talk-who \{ display: none; \}/, "Inbox bar hides the name on a phone");
assert.match(css, /\.ibx-foot\.ce-ibx-bar \.ibx-btn\.dark \{ order: 9; flex: 1 1 100%; \}/, "Approve gets its own row in the Inbox on a phone");
assert.match(css, /@media \(max-width: 760px\) \{[^@]*\.ce-talk-who \{ display: none; \}/, "department card hides the name on a phone");

const rules = read("CLAUDE.md");
assert.match(rules, /`TALK_CAPS` \(`core\/talk-rules\.ts`: 10 messages per card, \$0\.25 each\)/, "CLAUDE.md names the caps");
assert.match(read("docs/trust.md"), /\*\*Talk to the agent\*\*/);

console.log("check:talk ok");
