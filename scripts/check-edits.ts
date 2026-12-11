// Edit on an approval card (docs/trust.md, approval cards slice 1): which words each kind lets a person change (never a
// recipient, list, target, amount or other locked field), how an edit is applied (refusals, tidying, tags, product copy
// rows, the card's preview), what edit_diff keeps, the one-line evidence summary and its place in "Since your last run",
// and the wiring: the gateway claims a pending card as 'edited' and runs the kind's propose checks again, the server
// action checks the approver's role first and is audited, and the card and the Inbox offer Edit.
// Run: npm run check:edits
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DIFF_CAPS, EDITABLE, MAX_EDIT_CHARS, NEVER_EDITABLE, applyEdits, cardFields, editDiff, editSummary, editableFields, previewValue, readDiff, tidy } from "../core/edit-rules";
import { ANNOTATE, CAMPAIGN_DRAFT, DRAFT_EMAIL, SEND_EMAIL, SHOPIFY_COPY, SHOPIFY_TAGS, SHOPIFY_REFUND, SHOPIFY_DISCOUNT, SHOPIFY_STOCK, SHOPIFY_SHIP, META_PAUSE, QBO_CATEGORIZE, BROWSER_SUBMIT, TOOLS } from "../core/gateway/policy";
import { gatherEvidence } from "../core/learning-rules";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// --- what may be edited ---
for (const [tool, def] of Object.entries(EDITABLE)) {
  assert.ok((TOOLS as Record<string, { fields: readonly string[] }>)[tool], `${tool} is a gateway action type`);
  assert.ok(def.fields.length > 0 && def.locked.length > 10, `${tool} lists fields and says what stays`);
  const allowed = new Set<string>((TOOLS as Record<string, { fields: readonly string[] }>)[tool].fields);
  for (const f of def.fields) {
    assert.doesNotMatch(f.key, NEVER_EDITABLE, `${tool}.${f.key} is never editable`);
    assert.ok(allowed.has(f.key), `${tool}.${f.key} is one of the kind's own fields`);
    assert.ok(["line", "text", "tags"].includes(f.kind), "only words");
  }
}
for (const t of [SHOPIFY_REFUND, SHOPIFY_DISCOUNT, SHOPIFY_STOCK, SHOPIFY_SHIP, META_PAUSE, QBO_CATEGORIZE, BROWSER_SUBMIT])
  assert.equal(EDITABLE[t], undefined, `${t} has no Edit: money, stock, shipping, ads, categories and forms stay as drafted`);
for (const k of ["to", "list", "target", "amount", "customer", "percent", "tracking", "category"]) assert.match(k, NEVER_EDITABLE);

// --- applying an edit ---
const email = { to: "lead@example.com", subject: "Hello there", body: "First line.\nSecond line." };
const emailPreview = { to: "lead@example.com", subject: "Hello there", body: "First line.\nSecond line." };
assert.deepEqual(editableFields(DRAFT_EMAIL, email).map((f) => f.key), ["subject", "body"]);
assert.deepEqual(editableFields(DRAFT_EMAIL, { to: "x" }), [], "only fields the draft holds");
assert.deepEqual(editableFields(SHOPIFY_REFUND, { amount: "1" }), []);

let r = applyEdits(DRAFT_EMAIL, email, emailPreview, { subject: "  A better   subject " });
assert.ok(r.ok);
if (r.ok) {
  assert.equal(r.args.subject, "A better subject", "a one-line field is tidied");
  assert.equal(r.args.to, email.to, "the recipient never changes");
  assert.equal(r.args.body, email.body, "an untouched field stays");
  assert.equal(r.preview.subject, "A better subject", "the card shows the edited words");
  assert.deepEqual(r.changes.map((c) => c.key), ["subject"]);
}
assert.equal(applyEdits(DRAFT_EMAIL, email, emailPreview, { to: "other@example.com" }).ok, false, "the recipient can't be edited");
assert.equal(applyEdits(DRAFT_EMAIL, email, emailPreview, {}).ok, false, "nothing changed");
assert.equal(applyEdits(DRAFT_EMAIL, email, emailPreview, { subject: "Hello there " }).ok, false, "same words after tidying is no change");
assert.equal(applyEdits(DRAFT_EMAIL, email, emailPreview, { subject: 5 }).ok, false, "text only");
assert.equal(applyEdits(DRAFT_EMAIL, email, emailPreview, { body: "x".repeat(MAX_EDIT_CHARS + 1) }).ok, false, "too long");
assert.equal(applyEdits(SHOPIFY_REFUND, { amount: "10" }, {}, { amount: "1000" }).ok, false, "a refund has no Edit");
assert.equal(applyEdits(SEND_EMAIL, email, emailPreview, { body: "New\r\nwords  \n" }).ok && "ok", "ok");
r = applyEdits(SEND_EMAIL, email, emailPreview, { body: "New\r\nwords  \n" });
assert.ok(r.ok && r.args.body === "New\nwords", "Windows line ends and trailing spaces tidied");
assert.equal(tidy("line", " a \n b "), "a b");

// campaign: preview text lives under preview_text on the card
const camp = { list_id: "L1", subject: "S", preview: "P", body: "B" };
r = applyEdits(CAMPAIGN_DRAFT, camp, { list: "Fans", subject: "S", preview_text: "P", body: "B" }, { preview: "Peek" });
assert.ok(r.ok && r.args.preview === "Peek" && r.preview.preview_text === "Peek" && r.args.list_id === "L1");
assert.equal(applyEdits(CAMPAIGN_DRAFT, camp, {}, { list_id: "L2" }).ok, false, "the list can't be edited");

// tags: a comma list becomes a list of words
r = applyEdits(SHOPIFY_TAGS, { target: "gid://shopify/Order/1", tags: ["vip"] }, { record: "#1001", tags: ["vip"] }, { tags: "vip, gift ,, wholesale" });
assert.ok(r.ok && JSON.stringify(r.args.tags) === JSON.stringify(["vip", "gift", "wholesale"]) && JSON.stringify(r.preview.tags) === JSON.stringify(["vip", "gift", "wholesale"]));

// product copy: the matching row's after changes, the before stays
const copyArgs = { target: "gid://shopify/Product/1", description: "Old words", seo_title: "Old title" };
const copyPreview = { record: "Mug", copy: [{ field: "Description", before: "Was", after: "Old words" }, { field: "SEO title", before: "", after: "Old title" }] };
r = applyEdits(SHOPIFY_COPY, copyArgs, copyPreview, { description: "New words" });
assert.ok(r.ok);
if (r.ok) {
  const rows = r.preview.copy as { field: string; before: string; after: string }[];
  assert.deepEqual(rows[0], { field: "Description", before: "Was", after: "New words" });
  assert.equal(rows[1].after, "Old title");
  assert.equal(r.args.target, copyArgs.target);
}

// --- what the card offers ---
const cf = cardFields(CAMPAIGN_DRAFT, { list: "Fans", subject: "S", preview_text: "P", body: "B" });
assert.deepEqual(cf?.fields.map((f) => [f.key, f.value]), [["subject", "S"], ["preview", "P"], ["body", "B"]]);
assert.equal(cardFields(SHOPIFY_REFUND, { amount: "1" }), null);
assert.equal(cardFields(ANNOTATE, { merchant: "Shop", note: null }), null, "a receipt-only change has no words to edit");
assert.equal(cardFields(ANNOTATE, { merchant: "Shop", note: "Supplies" })?.fields[0].label, "Memo");
assert.deepEqual(cardFields(SHOPIFY_COPY, copyPreview)?.fields.map((f) => f.key), ["description", "seo_title"], "only rows the card shows");
assert.equal(previewValue(EDITABLE[SHOPIFY_TAGS].fields[0], { tags: ["a", "b"] }), "a, b");

// --- edit_diff and the evidence line ---
const changes = [{ key: "subject", label: "Subject", before: "Old", after: "New" }, { key: "body", label: "Email", before: "a", after: "y".repeat(3000) }];
const diff = editDiff(changes, "owner@example.com", "2026-12-11T12:00:00Z");
assert.equal(diff.fields[1].after.length, DIFF_CAPS.chars, "cut");
assert.deepEqual(readDiff(diff).map((c) => c.key), ["subject", "body"]);
assert.deepEqual(readDiff(null), []);
assert.deepEqual(readDiff({ fields: [{ key: 1 }] }), []);
const line = editSummary([{ key: "subject", label: "Subject", before: "Old", after: "Lead with the gift" }]);
assert.match(line, /rewrote the subject/);
assert.match(line, /Lead with the gift/);
assert.match(editSummary(changes), /subject and email/);
assert.ok(editSummary([{ key: "body", label: "Email", before: "", after: "z ".repeat(400) }]).length <= 220);
assert.equal(editSummary([]), "");

const ev = gatherEvidence({ tz: "UTC", now: Date.parse("2026-12-11T13:00:00Z"), drafts: [{ id: "a1", title: "Gift box", status: "edited", reason: null, at: "2026-12-11T12:00:00Z", edit: line }], ratings: [], failed: [], number: null } as unknown as Parameters<typeof gatherEvidence>[0]);
const item = ev.find((e) => e.kind === "edited");
assert.ok(item && /edited it/.test(item.text) && /rewrote the subject/.test(item.text), "the edit reaches Since your last run");
const plain = gatherEvidence({ tz: "UTC", now: Date.parse("2026-12-11T13:00:00Z"), drafts: [{ id: "a1", title: "Gift box", status: "edited", reason: null, at: "2026-12-11T12:00:00Z" }], ratings: [], failed: [], number: null } as unknown as Parameters<typeof gatherEvidence>[0]);
assert.ok(plain.some((e) => e.kind === "edited"), "an edited draft with no stored diff still shows");

// --- wiring ---
const gw = read("core/gateway/index.ts");
const fn = gw.slice(gw.indexOf("export async function editAndApprove"), gw.indexOf("export async function cancelScheduled"));
assert.match(fn, /eq\("status", "pending"\)/, "only a pending card");
assert.match(fn, /status: "edited"/, "the card is marked edited");
assert.match(fn, /edit_diff: editDiff\(/, "what changed is kept");
assert.match(fn, /refuseProposal\(/, "the kind's propose checks run on the edited words");
assert.match(fn, /afterDecision\(/, "trust sees it (edited is not clean)");
const act = read("dashboard/editActions.ts");
assert.match(act, /^"use server";/);
assert.match(act, /export async function approveEdited[\s\S]{0,200}asRole\("approver"\)/, "approver role first");
assert.match(act, /audit\(me, "approve_edited"/, "logged on Audit");
assert.match(act, /editAndApprove\(/);
assert.doesNotMatch(act, /callWriteTool|router\.refresh/);
assert.match(read("dashboard/components/approvalBits.tsx"), /<CardEdit /, "department cards offer Edit");
assert.match(read("dashboard/components/inbox.tsx"), /<CardEdit [^>]*kit="inbox"/, "the Inbox offers Edit");
assert.doesNotMatch(read("dashboard/components/cardEdit.tsx"), /router\.refresh/);
assert.match(read("core/learning.ts"), /edit_diff/, "the evidence read takes the edit");
assert.doesNotMatch(read("docs/trust.md"), /editing an approval before approving it/, "no longer listed as not built");

console.log("check:edits ok");
