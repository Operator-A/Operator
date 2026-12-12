// Send back for a revision and the lesson on the card (docs/trust.md, approval cards slice 2): the caps (3 revisions per
// draft, 20 a day, $0.50 a revision, $0.05 a learn run), which cards may be sent back, the note, what the revise run is told
// and what code keeps from its reply (only listed fields, a clean lesson), the target lock (applyEdits keeps the recipient,
// list and target), the word diff, the card's revision bits, the lesson's evidence, trust (an approver's send-back is not
// clean, a lead's doesn't count), the evidence line, and the wiring: migration, jobs, withRun triggers, a revision is always
// a card, server actions check the role first and are audited.
// Run: npm run check:revise
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LEARN_TRIGGER, REVISE_CAPS, REVISE_JOB, LEARN_JOB, REVISE_TRIGGER, cardExtras, cardLessonItem, cardRevision, cleanCardLesson, cleanNote, learnMessages, readLearn, readRevision, reviseMessages, sendBackRefusal, wasOf, wordDiff } from "../core/revise-rules";
import { applyEdits } from "../core/edit-rules";
import { ANNOTATE, CAMPAIGN_DRAFT, DRAFT_EMAIL, SHOPIFY_REFUND } from "../core/gateway/policy";
import { JOB_KINDS } from "../core/job-rules";
import { gatherEvidence } from "../core/learning-rules";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// --- caps and who may be sent back ---
assert.deepEqual([REVISE_CAPS.revisions, REVISE_CAPS.perDay, REVISE_CAPS.usd, REVISE_CAPS.learnUsd, REVISE_CAPS.note], [3, 20, 0.5, 0.05, 500], "decision 4's caps");
const email = { to: "lead-1", subject: "Hello", body: "Words." };
assert.equal(sendBackRefusal(DRAFT_EMAIL, email, 1, 0), null);
assert.equal(sendBackRefusal(DRAFT_EMAIL, email, 2, 19), null);
assert.match(sendBackRefusal(DRAFT_EMAIL, email, 3, 0) ?? "", /last one/, "at most 3 revisions per draft");
assert.match(sendBackRefusal(DRAFT_EMAIL, email, 1, 20) ?? "", /today/, "at most 20 a day");
assert.ok(sendBackRefusal(SHOPIFY_REFUND, { amount: "5" }, 1, 0), "a refund has no words to revise");
assert.ok(sendBackRefusal(ANNOTATE, { note: "x" }, 1, 0), "a bookkeeping change isn't sent back");
assert.equal(cleanNote("  Shorter.  \r\n\r\n\r\nWarmer "), "Shorter.\n\nWarmer");
assert.equal(cleanNote(""), null);
assert.equal(cleanNote("x".repeat(501)), null);

// --- what the run is told, and what code keeps ---
const fields = [{ key: "subject", label: "Subject", value: "Hello <b>" }, { key: "body", label: "Email", value: "Words." }];
const m = reviseMessages({ agent: "Kit", title: "Gift box", kind: "Gmail draft", fields, note: "Shorter.", earlier: ["Warmer."], locked: "Who it goes to can’t be edited." });
assert.match(m.system, /Reply with JSON only/);
assert.match(m.system, /Change only the fields listed/);
assert.match(m.user, /<data>[\s\S]*<\/data>/, "its draft is fenced as data");
assert.doesNotMatch(m.user, /<b>/, "angle brackets in the draft can't close the fence");
assert.match(m.user, /Earlier notes[\s\S]*Warmer\./);
assert.match(m.user, /note now:\nShorter\./);

let r = readRevision('Sure! {"fields": {"subject": "Hi", "to": "x@example.com", "body": 5}, "lesson": "Keep it short."}', ["subject", "body"]);
assert.ok(!("problem" in r));
if (!("problem" in r)) {
  assert.deepEqual(r.edits, { subject: "Hi" }, "only listed keys with text");
  assert.equal(r.lesson, "Keep it short.");
}
assert.ok("problem" in readRevision("no json here", ["subject"]));
assert.ok("problem" in readRevision('{"fields": {"subject": "  "}}', ["subject"]), "no change, no revision");
r = readRevision('{"fields": {"subject": "Hi"}, "lesson": "See https://example.com"}', ["subject"]);
assert.ok(!("problem" in r) && r.lesson === null, "a lesson with a link is dropped");
assert.equal(cleanCardLesson("x".repeat(201)), null);
assert.equal(cleanCardLesson("Call 555-123-4567 first"), null);
assert.equal(readLearn('{"lesson": "Lead with the offer."}'), "Lead with the offer.");
assert.equal(readLearn('{"lesson": ""}'), null);
assert.match(learnMessages({ agent: "Kit", title: "T", changes: [{ key: "subject", label: "Subject", before: "A", after: "B" }] }).user, /before:\nA[\s\S]*after the approver's edit:\nB/);

// the target lock: whatever the run returns, applyEdits keeps who it goes to and the list
const camp = { list_id: "L1", subject: "S", preview: "P", body: "B" };
const ed = applyEdits(CAMPAIGN_DRAFT, camp, { list: "Fans" }, { subject: "New" });
assert.ok(ed.ok && ed.args.list_id === "L1" && ed.args.subject === "New");
assert.equal(applyEdits(CAMPAIGN_DRAFT, camp, {}, { list_id: "L9" }).ok, false);

// --- What changed ---
assert.deepEqual(wordDiff("a b c", "a x c"), [{ op: "same", t: "a " }, { op: "del", t: "b" }, { op: "add", t: "x" }, { op: "same", t: " c" }]);
assert.deepEqual(wordDiff("same", "same"), [{ op: "same", t: "same" }]);
assert.deepEqual(wordDiff("", "new"), [{ op: "add", t: "new" }]);
const big = "w ".repeat(2000);
assert.equal(wordDiff(big, big + "x").length, 2, "past the cap: old struck, new added, whole");
const was = wasOf([{ key: "subject", label: "Subject", value: "Old words here" }]);
const rev = cardRevision({ _rev: { n: 2, note: "Shorter." }, _was: was, subject: "New words here" }, { subject: "New words here" });
assert.ok(rev && rev.n === 2 && rev.of === 3 && rev.note === "Shorter.");
assert.ok(rev?.changed[0].segs.some((g) => g.op === "del" && g.t === "Old"));
assert.equal(cardRevision({}, {}), null, "a first draft has no revision bits");
assert.equal(cardRevision({ _rev: { n: 9 } }, {}), null);
const withLesson = cardRevision({ _lesson: { id: "00000000-0000-4000-8000-000000000001", text: "Lead with it." } }, {});
assert.ok(withLesson && withLesson.lesson?.text === "Lead with it.");
assert.equal(cardRevision({ _lesson: { id: "bad", text: "x" } }, {}), null, "only a real lesson id");
assert.deepEqual(cardExtras(DRAFT_EMAIL, { subject: "S", body: "B" }), { sendBack: true, rev: null });
assert.equal(cardExtras(DRAFT_EMAIL, { subject: "S", body: "B", _rev: { n: 3, note: "x" }, _was: {} }).sendBack, false, "no Send back on revision 3");
assert.equal(cardExtras(ANNOTATE, { note: "x" }).sendBack, false);
assert.equal(cardExtras(SHOPIFY_REFUND, { amount: "1" }).sendBack, false);

// --- lesson evidence and the evidence line ---
const item = cardLessonItem({ kind: "sent_back", title: "Gift box", line: "Shorter.", approvalId: "a1", at: "2026-12-11T12:00:00Z" });
assert.equal(item.kind, "sent_back");
assert.match(item.text, /Sent back by the approver for a revision · Gift box · “Shorter\.”/);
assert.equal(item.ref.approval, "a1");
const ev = gatherEvidence({ tz: "UTC", now: Date.parse("2026-12-11T13:00:00Z"), drafts: [{ id: "a1", title: "Gift box", status: "sent_back", reason: "Shorter.", at: "2026-12-11T12:00:00Z" }], ratings: [], failed: [], number: null });
assert.ok(ev.some((e) => /sent back for a revision · Gift box · the note: “Shorter\.”/.test(e.text)), "a send-back reaches Since your last run");

// --- wiring ---
const mig = read("supabase/migrations/20270219090000_approval_revisions.sql");
for (const c of ["revises uuid", "revision integer", "owner_note text"]) assert.match(mig, new RegExp(c), `approvals.${c}`);
assert.ok((JOB_KINDS as readonly string[]).includes(REVISE_JOB) && (JOB_KINDS as readonly string[]).includes(LEARN_JOB), "job kinds");
assert.equal(REVISE_TRIGGER, "revise"); assert.equal(LEARN_TRIGGER, "learn");
const gw = read("core/gateway/index.ts");
const sb = gw.slice(gw.indexOf("export async function sendBackForRevision"), gw.indexOf("export async function cancelScheduled"));
assert.match(sb, /eq\("status", "pending"\)/);
assert.match(sb, /status: "sent_back"[^\n]*owner_note: note/);
assert.match(sb, /sendBackRefusal\(/);
assert.match(sb, /afterDecision\(/);
assert.match(gw, /p\.draftOnly \? "draft" : await levelOf/, "a revision is always a card");
assert.match(gw, /p\.draftOnly \? null : draftChecker/, "and skips the lead's check");
const rv = read("core/revise.ts");
assert.match(rv, /withRun\(c\.agent_id, REVISE_TRIGGER/);
assert.match(rv, /withRun\(c\.agent_id, LEARN_TRIGGER/);
assert.match(rv, /tools: \[\]/, "one turn, no tools");
assert.match(rv, /applyEdits\(c\.tool, c\.args/, "only the editable words change");
assert.match(rv, /target: c\.target/, "the same target");
assert.match(rv, /draftOnly: true/);
assert.match(rv, /const cap = REVISE_CAPS\.usd;/, "each revision is capped at REVISE_CAPS.usd");
assert.doesNotMatch(rv, /projectOfRun|chargeRevision/, "projects are gone (jobs slice 2)");
assert.doesNotMatch(rv, /callWriteTool/);
const trust = read("core/trust.ts");
assert.match(trust, /const DECIDED = \["approved", "edited", "rejected", "sent_back"\]/, "an approver's send-back counts");
assert.match(trust, /\\\(lead\\\)\$/, "a lead's doesn't");
const route = read("app/api/jobs/[id]/route.ts");
assert.match(route, /job\.kind === "revise" \|\| job\.kind === "learn"/);
const act = read("dashboard/editActions.ts");
for (const fn of ["sendBackCard", "settleCardLesson"]) assert.match(act, new RegExp(`export async function ${fn}[\\s\\S]{0,160}asRole\\("approver"\\)`), `${fn} checks the role first`);
assert.match(act, /audit\(me, "send_back"/);
assert.match(act, /queueLearn\(approvalId/, "an edit queues the learn run");
assert.match(read("dashboard/components/cardEdit.tsx"), /Revision \{rev\.n\} of \{rev\.of\}/);
assert.match(read("CLAUDE.md"), /- Revisions \(`docs\/trust\.md`/);

console.log("check:revise ok");
