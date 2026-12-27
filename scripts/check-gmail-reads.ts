// Gmail reads for job steps (every connector tool in jobs, slice 1): `npm run check:gmail-reads`. Pure: Search mail and
// Read an email are catalog reads on the gmail.readonly sign-in that any job step can be given; a step's search is
// checked; links, email addresses and phone numbers leave mail text before a model sees it, while amounts and dates
// stay; the sender shows as a name and domain, never an address; PDFs are picked and read in code, and a PDF with no
// text says so. No database, no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TOOL_LIST } from "../core/tools/catalog";
import { MCP_SERVERS } from "../core/mcp-rules";
import { NEED_SIGNIN, toolGaps } from "../core/tool-gap-rules";
import { NEED_SERVER, serverOfTool } from "../core/tool-server-rules";
import { NEED_TILE } from "../core/tools-step-rules";
import { SERVER_TOOL_TEXT } from "../core/connection-tools-rules";
import { CONNECTIONS } from "../dashboard/connections";
import { MAIL_LIMITS, checkMailQuery, cutMail, isMailId, mailView, pdfText, pdfsToRead, scrubMail, searchRow, senderOf } from "../core/gmail-reads-rules";
import type { Mail } from "../core/gmail-rules";

const read = (p: string) => readFileSync(p, "utf8");
const tool = (id: string) => { const t = TOOL_LIST.find((x) => x.id === id); assert.ok(t, `${id} is on the tool list`); return t!; };

// ---- the two tools: reads any job step may hold, untrusted, on the read sign-in only
for (const id of ["gmail_search_mail", "gmail_read_mail"]) {
  const t = tool(id);
  assert.equal(t.kind, "read", `${id} only reads`);
  assert.equal(t.group, "gmail");
  assert.equal(t.trusted, false, `${id}: mail is untrusted`);
  assert.deepEqual([...t.needs], ["GMAIL_READ_CONNECTED"], `${id} needs the read sign-in, not the drafts-and-sends one`);
  assert.equal(serverOfTool(t), "gmail_read");
  assert.ok(!t.agents && !t.seat && !t.codeOnly, `${id} is open to any step`);
  assert.ok(typeof t.run === "function");
}
assert.equal(NEED_SIGNIN.GMAIL_READ_CONNECTED, "gmail_read");
assert.equal(NEED_SERVER.GMAIL_READ_CONNECTED, "gmail_read");
assert.equal(NEED_SERVER.GMAIL_CONNECTED, "gmail", "the drafts-and-sends need names its own sign-in");
assert.equal(NEED_TILE.GMAIL_READ_CONNECTED, "gmail");
const health = (on: boolean) => ({ gmail_read: on, gmail: !on }) as unknown as Parameters<typeof toolGaps>[1];
assert.deepEqual(toolGaps(tool("gmail_search_mail"), health(true)), [], "connected read sign-in: no gap");
assert.equal(toolGaps(tool("gmail_read_mail"), health(false))[0]?.signIn, "gmail_read", "only the send sign-in: the read tools aren't ready");
// the read sign-in stays gmail.readonly alone, with no writes
assert.deepEqual([...MCP_SERVERS.gmail_read.scopes], ["https://www.googleapis.com/auth/gmail.readonly"]);
assert.deepEqual(MCP_SERVERS.gmail_read.writeTools, []);
// Connections: the read sign-in lists the step tools, and its tools say which catalog tools call them
const gmailConn = CONNECTIONS.find((c) => c.id === "gmail")!;
const readCheck = gmailConn.checks?.find((c) => c.key === "gmail_read");
assert.ok(readCheck?.tools?.includes("gmail_search_mail") && readCheck.tools.includes("gmail_read_mail"));
assert.equal(readCheck?.label, "Read mail");
assert.ok(SERVER_TOOL_TEXT.gmail_read.gmail_search.by?.includes("gmail_search_mail"));
assert.ok(SERVER_TOOL_TEXT.gmail_read.gmail_message.by?.includes("gmail_read_mail"));
assert.ok(SERVER_TOOL_TEXT.gmail_read.gmail_attachment.by?.includes("gmail_read_mail"));
// the tools call Gmail only through the read client (integrations/gmail-read.ts), never the API file
const cat = read("core/tools/catalog.ts");
assert.ok(/from "@\/integrations\/gmail-read"/.test(cat) && !/gmail-api/.test(cat));

// ---- searches
assert.deepEqual(checkMailQuery("  newer_than:45d  (invoice OR bill) "), { q: "newer_than:45d (invoice OR bill)" });
assert.deepEqual(checkMailQuery("from:billing.example.com subject:\"amount due\""), { q: "from:billing.example.com subject:\"amount due\"" });
assert.ok("problem" in checkMailQuery(""));
assert.ok("problem" in checkMailQuery(42));
assert.ok("problem" in checkMailQuery("x".repeat(MAIL_LIMITS.queryMax + 1)));
assert.ok("problem" in checkMailQuery("bill\u0000"));
assert.ok(isMailId("18c2a9f0e1b2c3d4") && !isMailId("../drafts") && !isMailId("abc") && !isMailId(7));

// ---- scrubbing: links, addresses and phones out; amounts, dates and plain words stay
const bill = [
  "Your statement is ready. Amount due: $1,234.56 by 01/15/2027.",
  "Pay at https://pay.example.com/a?b=1 or www.example.com/pay or pay.example.net/x",
  "Questions? billing@example.com or call (555) 123-4567 / +1 555 987 6543.",
  "Account 4417 ending, invoice INV-2026-0091.",
].join("\n");
const s = scrubMail(bill);
assert.ok(!/https?:|www\.|example\.(com|net)\/|@|123-4567|987 6543/.test(s), s);
assert.ok(s.includes("$1,234.56") && s.includes("01/15/2027") && s.includes("INV-2026-0091") && s.includes("Account 4417"), s);
assert.equal((s.match(/\[link\]/g) ?? []).length, 3);
assert.equal((s.match(/\[phone\]/g) ?? []).length, 2);
assert.ok(s.includes("[email address]"));
assert.equal(scrubMail("a\n\n\n\nb   c"), "a\n\nb c");
assert.deepEqual(cutMail("abc", 5), { text: "abc", cut: false });
assert.ok(cutMail("abcdefgh", 3).cut && cutMail("abcdefgh", 3).text.startsWith("abc"));

// ---- senders: a name and a domain, never the address
assert.deepEqual(senderOf("\"City Power & Light\" <billing@citypower.example>"), { name: "City Power & Light", domain: "citypower.example" });
assert.deepEqual(senderOf("noreply@vendor.example"), { name: "", domain: "vendor.example" });
assert.ok(!JSON.stringify(senderOf("Jo <jo@x.example>")).includes("jo@"));

// ---- PDFs: only real PDFs, small enough, first two
const att = (n: number, over: Partial<Mail["attachments"][number]> = {}) => ({ id: `att${n}xx`, filename: `f${n}.pdf`, mimeType: "application/pdf", size: 1000, ...over });
const picked = pdfsToRead([att(1, { mimeType: "image/png", filename: "logo.png" }), att(2, { size: MAIL_LIMITS.pdfBytes + 1 }), att(3), att(4, { mimeType: "application/octet-stream" }), att(5)]);
assert.deepEqual(picked.map((a) => a.id), ["att3xx", "att4xx"], "image and too-big PDF skipped; a .pdf name counts; at most 2");
assert.equal(pdfText("scan.pdf", "  \n ").text, "This PDF has no text (it may be a scan).");
assert.equal(pdfText("x.pdf", null).text, "This PDF couldn't be read.");
assert.equal(pdfText("x.pdf", null, "fetch").text, "This PDF couldn't be downloaded from Gmail.", "a download that failed isn't blamed on the PDF");
const big = pdfText("big.pdf", "Total due $90.00 ".repeat(1000));
assert.ok(big.cut && big.text.length <= MAIL_LIMITS.pdfText + 2);
assert.ok(!pdfText("p.pdf", "Pay https://evil.example/x now").text.includes("evil"));

// ---- rows and views
const mail: Mail = { id: "18c2a9f0e1b2c3d4", from: "Water Co <bills@water.example>", subject: "Bill ready: see https://water.example/b", date: "Mon, 21 Dec 2026 09:00:00 -0700", text: bill + "\n" + "more ".repeat(3000), attachments: [att(1, { filename: "Dec bill.pdf" })] };
const row = searchRow(mail);
assert.equal(row.id, mail.id);
assert.equal(row.from_domain, "water.example");
assert.ok(!row.subject.includes("http") && row.opening.length <= MAIL_LIMITS.opening + 2);
assert.deepEqual(row.attachments, ["Dec bill.pdf"]);
const v = mailView(mail, [pdfText("Dec bill.pdf", "Amount due $42.10")]);
assert.ok(v.text.length <= MAIL_LIMITS.textMax + 2 && v.text_cut === true);
assert.ok(!JSON.stringify(v).match(/https?:|@water|bills@/), "no link or address anywhere in what the step sees");
assert.deepEqual(v.attachments, [{ name: "Dec bill.pdf", kind: "application/pdf", kb: 1 }]);
assert.equal(v.pdfs?.[0].text, "Amount due $42.10");
assert.ok(!("pdfs" in mailView({ ...mail, attachments: [] }, [])));

console.log("check:gmail-reads ok");
