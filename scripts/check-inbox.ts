// The Inbox (docs/inbox.md, inbox slice 1): which approvals fold into "Approve all like this" and which never do, the
// order, the counts and the red number, expiry words, the address, Approve all's checks, and the wiring: the menu, the
// bell and Today read one red count, Company > Approvals and the four-kind filter are gone, every decision is the
// source's own action, and nothing outward happens outside the gateway.
// Run: npm run check:inbox
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { WRITING_GRACE_MS, inFlight, writeState, writeTag, batchLine, batchOf, serviceOf, settling, MAX_FOLD, NEVER_FOLD, approvalExpiry, arrange, canFold, cleanParam, counts, filterRows, headline, inWords, inboxHref, inboxShow, likeIds, pickRow, plural, redOf, redOfFloor, strip, whenLine, type InboxCard, DONE_DAYS, FYI_LINK, canMarkDone, doneKey, headWhen, isDoneKey,} from "../dashboard/inbox-rules";
import { CAMPAIGN_DRAFT, DRAFT_EMAIL, SEND_EMAIL, SHOPIFY_DISCOUNT, SHOPIFY_REFUND, SHOPIFY_SHIP, SHOPIFY_STOCK, SHOPIFY_TAGS, TOOLS } from "../core/gateway/policy";

const now = Date.parse("2026-12-09T18:00:00Z");
const ago = (h: number) => new Date(now - h * 36e5).toISOString();
let n = 0;
const ap = (agent: string, tool: string, h = 1, more: Partial<InboxCard> = {}): InboxCard => {
  const id = `a${++n}`;
  return { id: `ap_${id}`, kind: "approve", source: "approval", ref: id, agentId: agent, who: agent, deptId: "mkt", dept: "Marketing", title: `${tool} ${n}`, createdAt: ago(h), expiresAt: approvalExpiry(ago(h), 72), tool, ...more };
};
const fyi = (title: string, more: Partial<InboxCard> = {}): InboxCard => ({ id: `fy_${title}`, kind: "fyi", source: "fyi", ref: title, agentId: null, who: "OPERATOR", deptId: null, dept: "Company", title, createdAt: ago(0), expiresAt: null, href: "/runs/x", line: "It failed.", ...more });

// ---- what never folds: read from the gateway's own list, so a new kind like these can't slip into a group
for (const t of [DRAFT_EMAIL, SEND_EMAIL, SHOPIFY_STOCK, SHOPIFY_SHIP, SHOPIFY_DISCOUNT, SHOPIFY_REFUND]) assert.ok(NEVER_FOLD.has(t) && !canFold(t), `${t} never folds (decided 2026-12-09)`);
for (const [t, d] of Object.entries(TOOLS)) assert.equal(canFold(t), d.suggestsAllow, `${t}: folds exactly when OPERATOR may suggest Allow for it`);
assert.ok(canFold(CAMPAIGN_DRAFT) && canFold(SHOPIFY_TAGS));
assert.ok(!canFold("made.up_tool") && !canFold(undefined), "an unknown tool never folds");

// ---- folding: same agent, same kind of action, two or more
const c1 = ap("nova", CAMPAIGN_DRAFT, 50), c2 = ap("nova", CAMPAIGN_DRAFT, 10), c3 = ap("nova", CAMPAIGN_DRAFT, 2);
const kit = ap("kit", SEND_EMAIL, 30), kit2 = ap("kit", SEND_EMAIL, 20);
const refund = ap("bram", SHOPIFY_REFUND, 5);
const lone = ap("bram", SHOPIFY_TAGS, 3);
const other = ap("wren", CAMPAIGN_DRAFT, 4);
const f1 = fyi("run failed");
const cards = [f1, c1, kit, c2, refund, lone, c3, kit2, other];
const label = (t: string) => ({ [CAMPAIGN_DRAFT]: "Klaviyo campaign draft", [SHOPIFY_TAGS]: "Shopify tags" } as Record<string, string>)[t] ?? t;
const rows = arrange(cards, null, label);
const g = rows.find((r) => r.members);
assert.ok(g, "Nova's three campaign drafts fold into one row");
assert.equal(g!.id, `g_nova~${CAMPAIGN_DRAFT}`);
assert.equal(g!.members!.length, 3);
assert.equal(g!.card.title, "3 Klaviyo campaign drafts");
assert.equal(rows.filter((r) => r.members).length, 1, "two first emails don't fold, one tag card alone doesn't, another agent's draft doesn't join Nova's");
assert.ok(rows.some((r) => r.id === kit.id) && rows.some((r) => r.id === kit2.id), "first emails each keep their own row");
assert.ok(rows.some((r) => r.id === other.id) && rows.some((r) => r.id === lone.id));
assert.equal(rows.length, cards.length - 2, "three cards became one row");
// order: Approve before FYI; inside, the soonest to expire first
assert.equal(rows.at(-1)!.id, f1.id, "an FYI sits under everything that waits");
assert.equal(rows[0].id, g!.id, "the group holds Nova's oldest draft, the soonest to expire");
assert.equal(g!.members![0].id, c1.id, "inside the group, the soonest first");
assert.equal(g!.card.expiresAt, c1.expiresAt);
// Open one by one: opening a member unfolds its group
const unfolded = arrange(cards, c2.id, label);
assert.ok(!unfolded.some((r) => r.members), "opening one of the group shows each on its own row");
assert.equal(pickRow(unfolded, c2.id)?.id, c2.id);
assert.equal(pickRow(rows, g!.id)?.id, g!.id);
assert.equal(pickRow(rows, c2.id)?.id, g!.id, "a member id still finds its group when it isn't unfolded");
assert.equal(pickRow(rows, "nope"), null, "a card decided since opens nothing, never the next card under the same button");
assert.equal(pickRow(rows, null)?.id, rows[0].id, "with nothing asked for, the first opens");
assert.equal(pickRow([], null), null);
// a group never holds more than one tap's worth
const many = arrange(Array.from({ length: MAX_FOLD + 5 }, (_, i) => ap("nova", CAMPAIGN_DRAFT, i + 1)), null, label);
assert.equal(many.find((r) => r.members)!.members!.length, MAX_FOLD, "at most MAX_FOLD in one group");
assert.equal(many.length, 1 + 5, "the rest keep their own rows, so none is out of reach");
assert.equal(counts(many).approve, MAX_FOLD + 5, "and every card is counted, as the menu counts them");
assert.equal(many.find((r) => r.members)!.members![0].expiresAt, Math.min(...many.map((r) => r.card.expiresAt!)), "the group holds the soonest to expire");
// a draft still with its lead is an FYI: it never folds with the owner's cards, never counts red, never gets a quick Approve
const lead = ap("nova", CAMPAIGN_DRAFT, 3, { kind: "fyi" });
const withLead = arrange([c1, lead], null, label);
assert.ok(!withLead.some((r) => r.members), "a lead's draft doesn't join a group of one");
assert.equal(counts(withLead).red, 1, "the page's red count matches the menu's: lead drafts aren't red");
assert.equal(plural("Shopify tags"), "Shopify tags"); assert.equal(plural("QuickBooks category"), "QuickBooks categories"); assert.equal(plural("Calendar hold"), "Calendar holds");

// ---- counts and the red number: everything to Approve or Answer; a group counts each card
const c = counts(rows);
assert.deepEqual([c.approve, c.answer, c.fyi, c.all, c.red], [8, 0, 1, 9, 8]);
assert.equal(redOf({ approvals: 3 }), 3);
assert.equal(redOf({ approvals: 0, questions: 2 }), 2, "slice 2's questions count too");
assert.equal(redOf({ approvals: 1, questions: 1, steps: 2 }), 4, "job steps waiting on a person count (jobs slice 3)");
assert.equal(redOfFloor({ approvalTools: ["a"], stepsOpen: 2 }), 3, "the floor counts steps too");
assert.equal(redOfFloor({ approvalTools: ["a", "b"] }), 2, "proposals left with the agents (part 3f): only cards and questions count");

// ---- chips and the department picker
assert.equal(inboxShow("fyi"), "fyi"); assert.equal(inboxShow("approvals"), "all"); assert.equal(inboxShow(undefined), "all");
assert.deepEqual(filterRows(rows, "fyi", null).map((r) => r.id), [f1.id]);
assert.equal(filterRows(rows, "approve", null).length, rows.length - 1);
assert.equal(filterRows(rows, "all", "mkt").length, rows.length - 1, "the FYI has no department");
assert.deepEqual(filterRows(rows, "all", "none").map((r) => r.id), [f1.id], "none picks cards in no department");
assert.equal(filterRows(rows, "answer", null).length, 0);

// ---- expiry: approvals after approval_expiry_hours (start 72), words worked out in code
assert.equal(approvalExpiry(ago(0), 72), now + 72 * 36e5);
assert.equal(approvalExpiry(ago(0), 0), now + 36e5, "an expiry of zero hours still shows an hour");
assert.equal(inWords(now + 30e3, now), "any minute");
assert.equal(inWords(now + 20 * 6e4, now), "in 20 min");
assert.equal(inWords(now + 5 * 36e5, now), "in 5 h");
assert.equal(inWords(now + 47 * 36e5, now), "in 47 h");
assert.equal(inWords(now + 50 * 36e5, now), "in 2 days");
assert.equal(whenLine(c3, now), "Expires in 2 days");
assert.equal(whenLine(g!.card, now, true), "Oldest expires in 22 h");
assert.equal(whenLine(f1, now), "It failed.");
assert.equal(headline(rows, now), "8 wait for you · the soonest expires in 22 h");
assert.equal(headline([], now), "Nothing waits for you");
assert.equal(headline(arrange([f1]), now), "Nothing waits for you · 1 to look at");
assert.equal(headline(arrange([lone]), now), "1 waits for you · the soonest expires in 2 days");

// ---- Today's strip and its quick buttons
const st = strip(rows);
assert.equal(st.rows.length, 3); assert.equal(st.total, 9);

// ---- the address
assert.equal(inboxHref(), "/inbox");
assert.equal(inboxHref({ open: "ap_x", show: "approve", dept: "mkt" }), "/inbox?show=approve&dept=mkt&open=ap_x");
assert.equal(inboxHref({ show: "all" }), "/inbox");
assert.equal(cleanParam("g_nova~klaviyo.create_campaign_draft"), "g_nova~klaviyo.create_campaign_draft");
assert.equal(cleanParam("<script>"), null); assert.equal(cleanParam(["a"]), null); assert.equal(cleanParam("x".repeat(200)), null);

// ---- Approve all like this: read again on the server, refused unless still alike and pending
const row = (id: string, agent = "nova", tool: string = CAMPAIGN_DRAFT, status = "pending") => ({ id, agent_id: agent, tool, status });
assert.deepEqual(likeIds(["1", "2"], [row("1"), row("2")]), { ids: ["1", "2"] });
assert.ok("problem" in likeIds(["1"], [row("1")]), "one card isn't a group");
assert.ok("problem" in likeIds(["1", "2"], [row("1"), { ...row("2"), review_status: "waiting" }]), "a card still with its lead is opened on its own");
assert.ok("problem" in likeIds(["1", "1"], [row("1")]), "the same card twice is still one");
assert.ok("problem" in likeIds(["1", "2"], [row("1"), row("2", "nova", CAMPAIGN_DRAFT, "approved")]), "a card decided since is refused");
assert.ok("problem" in likeIds(["1", "2"], [row("1")]), "a card that's gone is refused");
assert.ok("problem" in likeIds(["1", "2"], [row("1"), row("2", "kit")]), "two agents are not alike");
assert.ok("problem" in likeIds(["1", "2"], [row("1"), row("2", "nova", SHOPIFY_TAGS)]), "two kinds of action are not alike");
assert.ok("problem" in likeIds(["1", "2"], [row("1", "kit", SEND_EMAIL), row("2", "kit", SEND_EMAIL)]), "first emails never go in one tap");
assert.ok("problem" in likeIds(["1", "2"], [row("1", "bram", SHOPIFY_REFUND), row("2", "bram", SHOPIFY_REFUND)]), "refunds never go in one tap");
assert.ok("problem" in likeIds(Array.from({ length: MAX_FOLD + 1 }, (_, i) => String(i)), Array.from({ length: MAX_FOLD + 1 }, (_, i) => row(String(i)))), "at most MAX_FOLD at once");

// ---- wiring
const read = (p: string) => readFileSync(p, "utf8");
const actions = read("dashboard/actions.ts");
const like = actions.slice(actions.indexOf("export async function approveLike"), actions.indexOf("/** Applies everything approved that is still waiting"));
assert.ok(/asRole\("approver"\)/.test(like) && /likeIds\(ids, rows\)/.test(like) && /review_status/.test(like) && /\.slice\(0, MAX_FOLD \+ 1\)/.test(like) && /decide\(id, "approve", me\.email\)/.test(like) && /audit\(me, "approve_like"/.test(like),
  "approveLike checks the role, reads the cards again, decides each one as approving alone does, and is audited");
assert.ok(!/export async function approveAll\b/.test(actions), "Approve all of every draft is gone: only alike cards go in one tap");
assert.ok(!/callWriteTool|applySend/.test(like), "Approve all writes nothing itself: the gateway applies each card");
const view = read("dashboard/components/inbox.tsx"), loader = read("dashboard/inbox.ts");
for (const bit of ["approve.bind(null, i.id)", "reject.bind(null, i.id)", "approveLike.bind", "acceptPromotion.bind", "cancelAction.bind", "retryAction.bind", 'id="history"'])
  assert.ok(view.includes(bit), `the Inbox decides through the source's own action: ${bit}`);
assert.ok(!/\bdb\(\)|callWriteTool|core\/gateway"/.test(view), "the Inbox only draws; reads are in dashboard/inbox.ts");
assert.ok(/Promise\.all\(\[/.test(loader) && !/for \(const [^)]+\) \{[^}]*await /.test(loader) && !/rulesFor/.test(loader), "the Inbox reads every source in one parallel round, no read per card (Reject's rules are read for the open card only)");
assert.ok(/getApprovals\(full\)/.test(loader) && /full \? trustView\(\)/.test(loader) && /!full \? Promise\.resolve\(null\)/.test(loader), "Today's strip skips receipt links, trust standings and the write check");
assert.ok(/getApprovals\(full\)/.test(loader) && /full \? trustView\(\)/.test(loader) && /!full \? Promise\.resolve\(null\)/.test(loader), "the light read skips receipt links, trust standings and the write check");
assert.ok(!/listProposals|source: "proposal"/.test(loader) && !/\/proposals\//.test(view), "no proposal cards since part 3f");
assert.ok(/rulesFor\(aps\)/.test(read("app/(room)/inbox/page.tsx")), "the drawn cards' rules are read once, per agent, after the round (cards open without the server, 2026-12-16)");
assert.ok(/kind: "fyi", source: "approval"/.test(loader), "drafts still with their lead are FYIs, so they aren't in the red count");
assert.ok(/alerting\(needs\(/.test(loader), "what was in Needs you and the bell are FYIs (never connect a tool, which is setup)");
const layout = read("app/(room)/layout.tsx");
assert.ok(/const waiting = redOfFloor\(floor\);/.test(layout) && /it\.href === INBOX_HREF \? \{ \.\.\.it, count: waiting/.test(layout) && /href: "\/inbox"[^\n]*label: "Inbox"/.test(read("dashboard/nav-rules.ts")) && /<Link href=\{INBOX_HREF\} className="round hp-bell"/.test(layout), "the menu's Inbox and the bell show one red count, from the floor");
assert.ok(/label: "Feed"/.test(read("dashboard/nav-rules.ts")) && !/label: "(Company|Today|Overview)"/.test(layout + read("dashboard/nav-rules.ts")), "home is the Feed (simpler menu, decided 2026-12-22)");
assert.ok(!existsSync("dashboard/needs-rules.ts") && !existsSync("scripts/check-interrupts.ts"), "the four-kind filter and its check are gone");
const pkg = read("package.json");
assert.ok(/"check:inbox"/.test(pkg) && !/"check:interrupts"/.test(pkg));
for (const f of ["dashboard/needs.ts", "dashboard/header-rules.ts", "app/(room)/layout.tsx", "core/operator-mcp.ts", "core/brief/email.ts", "core/ops-rules.ts", "dashboard/components/setupCheck.tsx"])
  assert.ok(!/\?tab=approvals|companyHref\("approvals"\)|interruptKind|interruptCount|bellRows/.test(read(f)), `${f}: nothing points at Company › Approvals or the four kinds`);
assert.ok(existsSync("app/(room)/inbox/page.tsx") && existsSync("app/(room)/inbox/loading.tsx"), "the Inbox has its page and its loading frame");
assert.ok(/^\.ibx \{/m.test(read("app/globals.css")) && /\.ibx\[data-picked="1"\] \.ibx-list/.test(read("app/globals.css")), "styled, and on a phone the list and the open card are each a page");

// ---- Answer cards (slice 2): their default in words, red, read in the same round, drawn by AnswerCard
const qa: InboxCard = { id: "qu_1", kind: "answer", source: "question", ref: "1", agentId: "bram", who: "Bram", deptId: null, dept: "Company", title: "Restock now?", createdAt: ago(1), expiresAt: now + 5 * 36e5, takes: "Wait" };
assert.equal(whenLine(qa, now), "Takes “Wait” in 5 h");
assert.equal(whenLine({ ...qa, takes: undefined }, now), "Expires in 5 h", "a card without its default falls back to plain expiry");
assert.equal(counts(arrange([qa])).red, 1);
assert.match(read("dashboard/inbox.ts"), /allOpenQuestions\(\)\.catch/, "questions are read in the Inbox's one round");
assert.match(read("dashboard/components/inbox.tsx"), /c\.source === "question"[\s\S]*?<AnswerCard/, "an Answer card draws its own options and Send answer");
assert.match(read("dashboard/data.ts"), /from\("questions"\)\.select\("id", \{ count: "exact", head: true \}\)\.eq\("state", "open"\)/, "the floor counts open questions");

// ---- Done on an FYI (decided 2026-12-09): hidden for everyone until its words change; never on a decision
const fy: InboxCard = { id: "fy_photos__agents_bookkeeper", kind: "fyi", source: "fyi", ref: "/agents/bookkeeper", agentId: "bookkeeper", who: "Quinn", deptId: null, dept: "Finance", title: "1 charge needs a receipt photo", createdAt: ago(1), expiresAt: null, href: "/agents/bookkeeper", line: "The bookkeeper couldn’t find a receipt.", about: "photos" };
const k1 = doneKey(fy);
assert.ok(isDoneKey(k1) && k1.startsWith(`${fy.id}|`), "a done key is the card id and a fingerprint, in the shape the action accepts");
assert.equal(doneKey({ ...fy, createdAt: ago(30) }), k1, "an FYI stays done across days");
assert.notEqual(doneKey({ ...fy, title: "2 charges need a receipt photo" }), k1, "new words make a new card: a second charge comes back");
assert.ok(canMarkDone(fy));
assert.ok(!canMarkDone({ ...fy, source: "scheduled" }) && !canMarkDone({ ...fy, source: "waiting" }), "going out on Allow keeps its Cancel, a failed change its Retry");
assert.notEqual(doneKey({ ...fy, sig: "2026-12-01~A~10" }), doneKey({ ...fy, sig: "2026-12-02~B~10" }), "same count, other charges: a new card");
assert.ok(!canMarkDone(qa) && !canMarkDone({ ...fy, kind: "approve" }), "Approve and Answer cards leave by being decided");
assert.ok(!canMarkDone({ ...fy, source: "approval" }) && !canMarkDone({ ...fy, source: "offer" }), "a draft with its lead and a suggested Allow aren't hidden by Done");
assert.ok(!("job" in FYI_LINK) && !/planJobDone|jobsForYou/.test(read("dashboard/components/inbox.tsx") + read("dashboard/data.ts")), "heads' weekly plans were removed (jobs slice 2): no plan job cards");
for (const bad of ["", "x", "a|B", "a b|1", `${"a".repeat(151)}|1`, "a|123456789", null, 3]) assert.ok(!isDoneKey(bad), `refused key ${String(bad)}`);
assert.equal(doneKey({ ...fy, id: "z".repeat(300) }).split("|")[0].length, 150, "long ids are cut to fit the key");
assert.equal(DONE_DAYS, 30);
assert.equal(headWhen(fy, now), "", "an FYI's long line stays out of the card header, which squeezed the title");
assert.equal(headWhen(qa, now), "Takes “Wait” in 5 h");
for (const [k, v] of Object.entries(FYI_LINK)) assert.ok(v && v !== "Open", `${k} names where its link goes`);
const inbox = read("dashboard/inbox.ts"), ibxView = read("dashboard/components/inbox.tsx"), acts = read("dashboard/inboxActions.ts");
assert.match(inbox, /from\("inbox_done"\)[\s\S]*?x\.error \? \[\]/, "done rows are read in the same round, and none hide until the migration is applied");
assert.match(inbox, /canMarkDone\(c\)/, "only cards that can be marked done are hidden");
assert.ok(/^"use server";/.test(acts) && (acts.match(/await asRole\("approver"\)/g) ?? []).length === 3, "Done, Undo and writeStatus check the role first");
assert.match(acts, /isDoneKey\(key\)/, "a key from the browser is checked before it is saved");
assert.ok(!/router\.refresh/.test(acts + ibxView), "no client refresh after Done");
assert.match(ibxView, /markDone\.bind\(null, doneK, c\.title\)/, "the open FYI has Done");
assert.match(ibxView, /undoDone\.bind\(null, x\.key\)/, "History lists what was marked done, with Undo");
assert.ok(!/>Open<\/Link>/.test(ibxView), "no bare Open link: each FYI says where it goes");
assert.match(read("core/tenancy.ts"), /"inbox_done"/, "the table is a tenant table");
const mig = read("supabase/migrations/20270208090000_inbox_done.sql");
assert.ok(/org_id uuid not null/.test(mig) && /enable row level security/.test(mig) && /create policy org_rows on inbox_done/.test(mig), "org_id, RLS and org_rows");
assert.match(read("app/globals.css"), /\.ibx-dh > \.ibx-when \{ flex-basis: 100%; max-width: none; white-space: normal; \}/, "on a phone the header's when line wraps");

// ---- the Monday lessons card (docs/learning.md, slice 3): an FYI, never red, never marked done, its own chip
{
  const ln: InboxCard = { id: "ln_2026-12-07", kind: "fyi", source: "learned", ref: "ln_2026-12-07", agentId: null, who: "Your team", deptId: null, dept: "Lessons", title: "4 lessons to look at", createdAt: ago(30), expiresAt: null, href: "/inbox?show=learned", line: "Kit, Bram · in Monday’s card" };
  const rows = arrange([ln, ap("kit", CAMPAIGN_DRAFT)]);
  assert.equal(counts(rows).red, 1, "the lessons card is not in the red count");
  assert.equal(counts(rows).fyi, 1);
  assert.equal(canMarkDone(ln), false, "it leaves when its lessons are decided, not by Done");
  assert.equal(inboxShow("learned"), "learned");
  assert.deepEqual(filterRows(rows, "learned", null), [], "the Learned chip shows the card full width, not the list");
  assert.ok(!("lesson" in FYI_LINK), "the old per-agent lesson FYI is gone");
}

// ---- approving is quick (2026-12-16): the tap answers once the decision is saved, the write runs after the response, a
// card opens without a trip to the server, and deciding one moves to the next card instead of "decided or expired"
{
  const t0 = Date.parse("2026-12-16T02:12:18Z");
  assert.equal(inFlight("approved", new Date(t0).toISOString(), t0 + 5_000), true, "just approved, being written: no card yet");
  assert.equal(inFlight("executing", new Date(t0).toISOString(), t0 + 60_000), true);
  assert.equal(inFlight("approved", new Date(t0).toISOString(), t0 + WRITING_GRACE_MS + 1), false, "never written after the grace: shows with Apply now");
  assert.equal(inFlight("failed", new Date(t0).toISOString(), t0 + 1_000), false, "a failure shows at once, with Retry");
  assert.equal(inFlight("approved", null, t0), false);
  const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  const acts = read("dashboard/actions.ts"), edits = read("dashboard/editActions.ts"), wake = read("dashboard/jobWake.ts");
  const body = (src: string, fn: string) => src.slice(src.indexOf(`export async function ${fn}(`), src.indexOf("\n}\n", src.indexOf(`export async function ${fn}(`)));
  for (const [src, fn] of [[acts, "approve"], [acts, "approveLike"], [edits, "approveEdited"]] as const) {
    assert.ok(!/applyNow\(|applyApproved\(\[/.test(body(src, fn).replace(/applyLater\([^\n]*/g, "")), `${fn} writes inside the tap again; it should hand the write to applyLater`);
  }
  assert.match(wake, /export async function applyLater[\s\S]*after\(\(\) => withOrg\(org[\s\S]*await apply\(ids\)[\s\S]*wakeHoldingRuns/, "applyLater writes after the response, as the business, then wakes job steps");
  const sw = read("dashboard/components/inboxSwitch.tsx"), view = read("dashboard/components/inbox.tsx"), client = read("dashboard/components/client.tsx");
  assert.match(sw, /history\.pushState/, "a row opens its card by the address alone");
  assert.match(sw, /FRESH_MS/, "a card that just slid in ignores taps for a moment");
  assert.match(client, /new CustomEvent\("dimcard"[^\n]*phase: "start"/, "a decision tells the Inbox to move on");
  assert.match(client, /phase: "undo"/, "a refused decision brings its card back");
  assert.match(view, /<InboxPanes /, "the Inbox draws its cards up front");
  assert.match(view, /data-row=/, "rows carry their id for the switch");
  assert.match(read("dashboard/inbox.ts"), /inFlight\(i\.action_status, i\.decided_at, f\.now\)/, "a card being written isn't an FYI yet");
}

// ---- one by one (2026-12-16, mockup "Inbox one by one"): n of N over alike cards, what became of each decided card
// (Writing…, In Mercury, Rejected, Retry), worked out in code from its rows, the run's done line, keys, the rest in one tap
{
  const t0 = Date.parse("2026-12-16T03:00:00Z"), at = new Date(t0).toISOString();
  assert.equal(writeState("pending", "proposed", null, t0), "pending");
  assert.equal(writeState("approved", "approved", at, t0 + 2_000), "writing", "just approved: being written");
  assert.equal(writeState("approved", "executing", at, t0 + 2_000), "writing");
  assert.equal(writeState("approved", "approved", at, t0 + WRITING_GRACE_MS + 1), "held", "never written after the grace: waits, not Writing… for ever");
  assert.equal(writeState("approved", "applied", at, t0), "written");
  assert.equal(writeState("edited", "partial", at, t0), "written");
  assert.equal(writeState("approved", "failed", at, t0), "failed");
  assert.equal(writeState("approved", "refused", at, t0), "refused", "the gateway's refusal is not In Mercury");
  assert.equal(writeState("rejected", "rejected", at, t0), "rejected");
  assert.equal(writeState("expired", "expired", at, t0), "rejected");
  assert.equal(writeState("sent_back", "sent_back", at, t0), "sent_back");
  assert.equal(serviceOf("mercury.annotate_transaction"), "Mercury");
  assert.equal(serviceOf("gmail.create_draft"), "Gmail");
  assert.equal(serviceOf("shopify_set_stock"), "Shopify");
  assert.equal(serviceOf("nope"), "its app");
  assert.equal(writeTag("written", "mercury.annotate_transaction"), "In Mercury");
  assert.equal(writeTag("failed", "mercury.annotate_transaction"), "Retry");
  assert.equal(writeTag("writing", null), "Writing…");
  assert.ok(settling("writing") && settling("saving") && !settling("held") && !settling("failed") && !settling("written"), "only moving states are asked again");
  assert.equal(batchLine(["written", "written", "rejected", "failed"], "mercury.annotate_transaction"), "2 in Mercury · 1 rejected · 1 to retry");
  assert.equal(batchLine([], null), "");
  const base = { id: "a", kind: "approve", source: "approval", ref: "r", agentId: "s_1", who: "x", deptId: null, dept: "", title: "t", createdAt: at, expiresAt: null } as unknown as InboxCard;
  assert.equal(batchOf({ ...base, tool: "mercury.annotate_transaction" }), "s_1~mercury.annotate_transaction", "alike: one agent, one kind of action");
  assert.equal(batchOf({ ...base, tool: undefined }), null);
  assert.equal(batchOf({ ...base, kind: "fyi", tool: "mercury.annotate_transaction" }), null, "an FYI is never part of a run");
  const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  const sw = read("dashboard/components/inboxSwitch.tsx"), view = read("dashboard/components/inbox.tsx"), acts = read("dashboard/inboxActions.ts");
  assert.match(acts, /export async function writeStatus[\s\S]*?asRole\("approver"\)[\s\S]*?\.select\("id, status, decided_at, agent_actions/, "writeStatus checks the role first and only reads");
  assert.ok(!/\.(update|insert|upsert|delete)\(/.test(acts.slice(acts.indexOf("export async function writeStatus"))), "writeStatus changes nothing");
  assert.match(sw, /POLL_FOR_MS/, "the page stops asking a while after each decision");
  assert.match(sw, /lastTap\.current < \d+/, "a poll never queues in front of a tap");
  assert.match(sw, /matchMedia\("\(min-width: 861px\)"\)/, "A and R only on a wide screen");
  assert.match(sw, /typing\(e\.target\)[\s\S]*?\.modal-bg/, "keys never fire while typing or with a box open");
  assert.match(sw, /kbd\[data-k=/, "a key presses the card's own button, through the same action as a tap");
  assert.match(view, /data-k="a"/, "Approve shows its key");
  assert.match(view, /data-k="r"/, "Reject shows its key");
  assert.match(view, /dim="approve"/, "Approve tells the frame it was an approval");
  assert.match(view, /likeAct=\{approver \? approveLike : null\}/, "the rest of a run goes through approveLike, which reads and checks every card again");
  assert.match(sw, /meta\(id\)\?\.fold/, "the rest-in-one-tap link only for kinds that fold");
  assert.match(view, /<InboxDecided className="ibx-decided dk"/, "Just decided under the list on a wide screen");
  assert.match(sw, /<InboxDecided className="ibx-decided ph" max=\{3\}/, "and the newest three under the card on a phone");
}

console.log("check:inbox ok");
