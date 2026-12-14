// Gmail send (connections at a glance slice 4, decided 2026-12-05): the owner may let an agent send email,
// and the email floor holds at every level. Checks the pure rules (who may propose, what a send holds,
// the stop line, the stop search) and, read from source, that the gateway checks the lead, a stop reply
// and the daily caps right before every send, in that order. No database. Run: npm run check:gmail-send
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SEND_EMAIL, DRAFT_EMAIL, TOOLS, checkEmail, refuseDraftTo, refuseProposal } from "../core/gateway/policy";
import { STOP_LINE, checkGmailArgs, draftRaw, sendBody, stopQuery } from "../core/gmail-rules";
import { MCP_SERVERS } from "../core/mcp-rules";
import { TOOL_LIST } from "../core/tools/catalog";
import { SERVER_TOOL_TEXT, serverRows } from "../core/connection-tools-rules";

const read = (p: string) => readFileSync(p, "utf8");
const LEAD = "6f1c2b3a-1234-4abc-9def-0123456789ab";
const ok = { subject: "Hello", body: "A short note." };

// ---- who may propose, and what a send holds
const def = TOOLS[SEND_EMAIL];
assert.equal(def.agents, "granted", "any agent the owner gives it to");
assert.equal(def.grant, "gmail_send_lead");
assert.equal(def.tier, "Draft", "starts at Ask me");
assert.equal(def.suggestsAllow, false, "OPERATOR never suggests Allow for sending to a person");
assert.equal(refuseProposal("a1", SEND_EMAIL, LEAD, ok, 200, ["gmail_send_lead"]), null);
assert.match(refuseProposal("a1", SEND_EMAIL, LEAD, ok, 200, ["gmail_draft_lead"]) ?? "", /hasn't been given gmail_send_lead/, "the draft tool doesn't let an agent send");
assert.match(refuseProposal("a1", SEND_EMAIL, LEAD, ok, 200, null) ?? "", /hasn't been given/);
assert.match(refuseProposal("a1", SEND_EMAIL, "someone@example.com", ok, 200, ["gmail_send_lead"]) ?? "", /not a lead/, "the target is a lead, never an address");
assert.match(refuseProposal("a1", SEND_EMAIL, LEAD, { ...ok, to: "x@y.co" }, 200, ["gmail_send_lead"]) ?? "", /allow-list/, "a send holds no recipient: it comes from the leads list");
assert.match(refuseProposal("a1", SEND_EMAIL, LEAD, { ...ok, body: "See https://evil.example" }, 200, ["gmail_send_lead"]) ?? "", /links/, "no links: a web page could have put them there");
assert.match(refuseProposal("a1", SEND_EMAIL, LEAD, { ...ok, subject: "Hi\r\nBcc: x@y.co" }, 200, ["gmail_send_lead"]) ?? "", /one line/, "no header injection");
assert.equal(refuseProposal("jd_step", DRAFT_EMAIL, LEAD, ok, 200, ["gmail_draft_lead"]), null, "drafts stay as they were, for a step given them");

// ---- the lead and the floor
const none = new Set<string>();
assert.equal(refuseDraftTo({ email: "owner@cafe.example", stage: "new" }, none), null);
assert.match(refuseDraftTo({ email: "owner@cafe.example", stage: "new" }, new Set(["owner@cafe.example"])) ?? "", /asked not to be emailed/);
assert.match(refuseDraftTo({ email: null, stage: "new" }, none) ?? "", /no email/);
assert.match(refuseDraftTo({ email: "owner@cafe.example", stage: "lost" }, none) ?? "", /lost/);
assert.ok(!checkEmail({ to: "a@b.co", suppressed: none, sentToday: 20, maxPerDay: 20 }).ok, "the daily cap stops a send");
assert.ok(!checkEmail({ to: "a@b.co", suppressed: none, sentToday: 1, maxPerDay: 20, dept: { name: "Sales", sentToday: 3, maxPerDay: 3 } }).ok, "a department's cap stops it too");

// ---- the server's tool, the stop line and the stop search
const a = checkGmailArgs("gmail_send", { to: " lead@cafe.example ", subject: "Hi", body: "x" });
assert.ok(!("problem" in a) && a.tool === "gmail_send" && a.to === "lead@cafe.example");
assert.ok("problem" in checkGmailArgs("gmail_send", { to: "a@b.co, c@d.co", subject: "Hi", body: "x" }), "one recipient only");
assert.ok(sendBody("Hello there.  \n").endsWith(`\n\n--\n${STOP_LINE}`), "code adds the stop line under every email");
assert.ok(sendBody("Hello").startsWith("Hello\n\n"), "the approved text comes first, unchanged");
assert.equal(stopQuery("lead@cafe.example"), 'from:lead@cafe.example (stop OR unsubscribe OR "remove me")');
assert.throws(() => stopQuery("lead@cafe.example OR from:x@y.co"), /plain/, "a stop search can't be widened");
assert.throws(() => draftRaw("a@b.co\r\nBcc: c@d.co", "s", "b"), /plain/);

// ---- profile, catalog and Connections
assert.deepEqual(MCP_SERVERS.gmail.writeTools.map((w) => w.actionType), [DRAFT_EMAIL, SEND_EMAIL]);
assert.deepEqual(MCP_SERVERS.gmail.scopes, ["https://www.googleapis.com/auth/gmail.compose"], "no new scope: gmail.compose already covers sending");
assert.deepEqual(MCP_SERVERS.gmail_read.writeTools, [], "the read sign-in never sends");
const tool = TOOL_LIST.find((t) => t.id === "gmail_send_lead");
assert.ok(tool && tool.kind === "action" && tool.becomes === SEND_EMAIL && tool.agents === "granted");
assert.ok(!tool!.params?.some((p) => /^(to|email|address|recipient)$/.test(p.name)), "the agent never names a recipient");
assert.ok(SERVER_TOOL_TEXT.gmail.gmail_send.line.length <= 70);
assert.deepEqual(serverRows(["gmail"], TOOL_LIST).find((r) => r.tool === "gmail_send")?.by, ["gmail_send_lead"], "the Tools tab shows who may send");

// ---- wiring: right before every send, in order: lead, stop reply, caps (a breach pauses it), then the send
const gw = read("core/gateway/index.ts");
const body = gw.slice(gw.indexOf("async function applySend("), gw.indexOf("/** Approved Klaviyo campaigns"));
const at = (re: RegExp) => { const m = re.exec(body); assert.ok(m, `applySend has ${re}`); return m!.index; };
const order = [at(/eq\("status", "approved"\)/), at(/refuseProposal\(a\.agent_id, SEND_EMAIL/), at(/refuseDraftTo\(lead, suppressed\)/), at(/repliedStop\(to\)/), at(/checkEmail\(\{/), at(/onBreach\(/), at(/callWriteTool\("gmail", "gmail_send"/)];
assert.deepEqual(order, [...order].sort((x, y) => x - y), "claim, allow-list, lead, stop reply, caps, breach, then send");
assert.ok(/const to = lead!\.email!\.trim\(\)\.toLowerCase\(\)/.test(body) && /\{ to, subject: args\.subject, body: sendBody\(args\.body\) \}/.test(body), "the address from the lead's row; the body with the stop line");
assert.ok(/source: "stop reply"/.test(gw), "a stop reply becomes a suppression");
assert.ok(/applySends\(ids\)/.test(gw), "approved sends are applied with the rest");
assert.ok(/hasGmailRead\(\)\)\) return \{ ok: true, text: "Approved, not sent yet/.test(gw), "no stop check, no send");
assert.ok(/export const EMAIL_TOOL = SEND_EMAIL/.test(gw), "the daily count counts Gmail sends");
assert.equal((read("integrations/gmail-server.ts").match(/sendMail\(/g) ?? []).length, 1);

console.log("check:gmail-send ok");
