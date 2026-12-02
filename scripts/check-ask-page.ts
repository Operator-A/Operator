// Checks the Ask pages (docs/department-pages.md, "Pages instead of drawers" slice 3): their addresses and the words a
// link types in, the "What <name> can see" panel's latest runs (worked out in code, in the business's time zone) and its
// "Waiting on you" words, and that the pages are wired as the sheet was: the same chat room and send actions, a loading
// frame each, old ?ask= and ?say= links landing on them, and the Ask sheet gone. No database, no network.
// Run: npm run check:ask-page
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { latestByAgent, readSay, waitingWords } from "../dashboard/ask-page-rules";
import { askHref, goalHref, hireHref, asksOpen } from "../dashboard/dept-rules";
import { companyAskHref } from "../dashboard/company-rules";

const read = (f: string) => readFileSync(f, "utf8");

// ---- the addresses
assert.equal(askHref("sales"), "/dept/sales/ask");
assert.equal(askHref("sales", "agents"), "/dept/sales/ask?from=agents", "back goes to the tab it came from");
assert.equal(askHref("sales", "overview", "How is it going?"), "/dept/sales/ask?say=How%20is%20it%20going%3F");
assert.ok(goalHref("sales").startsWith("/dept/sales/ask?say="), "Set a goal opens the head's Ask page");
assert.ok(decodeURIComponent(goalHref("sales", "Win 5 new accounts")).includes("Change the goal “Win 5 new accounts”: "));
assert.ok(hireHref("sales").startsWith("/dept/sales/ask"), "a hire request opens the head's Ask page");
assert.equal(companyAskHref(), "/ask");
assert.equal(companyAskHref("goals"), "/ask?from=goals");
assert.ok(companyAskHref("overview", "Add a department").startsWith("/ask?say=Add"));
assert.ok(asksOpen({ ask: "1" }) && asksOpen({ say: "Set a goal: " }) && !asksOpen({}), "old links still read as an ask, to redirect");

// ---- the words a link types in
assert.equal(readSay("hi"), "hi");
assert.equal(readSay("x".repeat(400)).length, 300, "cut to what the box takes");
assert.equal(readSay(undefined), "");
assert.equal(readSay(["a", "b"]), "", "a repeated query types nothing");

// ---- latest from each agent
const tz = "America/Chicago";
const now = Date.parse("2026-12-02T18:00:00Z"); // noon in Chicago
const run = (id: string, agent: string, at: string, more: Partial<{ trigger: string; status: string; summary: string | null; error: string | null }> = {}) =>
  ({ id, agent_id: agent, trigger: "schedule", started_at: at, status: "done", summary: "Found three new sales leads. Details follow.", error: null, ...more });
const agents = [{ id: "a", name: "Ada" }, { id: "b", name: "Bo" }, { id: "c", name: "Cy" }, { id: "d", name: "Di" }];
const runs = [
  run("a1", "a", "2026-12-02T13:30:00Z"),                                                     // today 7:30 AM
  run("a2", "a", "2026-12-02T16:00:00Z", { trigger: "chat", summary: "Chat answer." }),      // a chat run: not shown
  run("b1", "b", "2026-12-01T14:00:00Z", { status: "failed", error: "The store refused the request. Retry later." }), // yesterday
  run("c1", "c", "2026-11-28T15:00:00Z", { summary: null }),                                  // an older day, nothing to report
  run("c0", "c", "2026-12-02T17:00:00Z", { trigger: "preview" }),                             // a try: not shown
];
const seen = latestByAgent(runs, agents, tz, now);
assert.deepEqual(seen.map((s) => s.runId), ["a1", "b1", "c1"], "newest first; an agent with no run isn't listed; chat and try runs skipped");
assert.equal(seen[0].when, "today 7:30 AM");
assert.equal(seen[0].line, "Found three new sales leads.", "the result's first sentence");
assert.equal(seen[1].when, "yesterday 8:00 AM");
assert.equal(seen[1].line, "Didn’t finish: The store refused the request.");
assert.equal(seen[2].line, "Done, with nothing to report");
assert.match(seen[2].when, /^Sat, Nov 28 9:00 AM$/);
assert.equal(latestByAgent([run("r", "a", "2026-12-02T17:59:00Z", { status: "running" })], agents, tz, now)[0].line, "Running now");
assert.equal(latestByAgent(runs, agents, tz, now, 2).length, 2, "at most max rows");
assert.deepEqual(latestByAgent([], agents, tz, now), []);
assert.equal(latestByAgent([run("f", "a", "2026-12-02T13:00:00Z", { status: "failed", error: null })], agents, tz, now)[0].line, "Didn’t finish");

// ---- waiting on you
assert.equal(waitingWords(0), null);
assert.equal(waitingWords(3), "3 waiting on you in Approvals");

// ---- wiring
for (const f of ["app/(room)/dept/[id]/ask/page.tsx", "app/(room)/dept/[id]/ask/loading.tsx", "app/(room)/ask/page.tsx", "app/(room)/ask/loading.tsx"]) assert.ok(existsSync(f), `${f} exists`);
assert.ok(!existsSync("dashboard/components/askSheet.tsx"), "the Ask sheet is gone");
const deptAsk = read("app/(room)/dept/[id]/ask/page.tsx"), coAsk = read("app/(room)/ask/page.tsx");
assert.ok(deptAsk.includes("<DeptChat") && deptAsk.includes("<Sees") && deptAsk.includes("<AskPage"), "the department's Ask page: chat room and panel");
assert.ok(coAsk.includes("<CompanyChat") && coAsk.includes("<Sees") && coAsk.includes("<AskPage"), "the Company Ask page: chat room and panel");
assert.ok(deptAsk.includes("readSay(") && coAsk.includes("readSay("), "both type in ?say=");
assert.ok(deptAsk.includes("notFound()"), "a department not on the chart is not found");
const chats = read("dashboard/components/askChats.tsx");
assert.ok(chats.includes('import "server-only"'));
assert.ok(chats.includes("sendToHead.bind(null, id)") && chats.includes("send={sendToAvery}"), "the same send actions as the sheet");
assert.ok(read("dashboard/chatActions.ts").includes('revalidatePath(`/dept/${id}`, "layout")'), "a send refreshes the Ask page under the department");
const deptPage = read("app/(room)/dept/[id]/page.tsx"), home = read("app/(room)/page.tsx");
assert.ok(/if \(asksOpen\(sp\)\) redirect\(askHref\(/.test(deptPage), "old ?ask= links on a department land on its Ask page");
assert.ok(/if \(asksOpen\(sp\)\) redirect\(companyAskHref\(/.test(home), "old ?ask= links on Company land on its Ask page");
for (const f of [deptPage, home, read("dashboard/components/askPage.tsx")]) {
  assert.ok(!f.includes("AskSheet") && !f.includes("<HeadChat"), "no Ask sheet or chat room left on the department and Company pages");
  assert.ok(!f.includes("router.refresh()"));
}
assert.ok(!read("app/globals.css").includes(".ask-body"), "the sheet's CSS is gone");

console.log("check:ask-page ok");
