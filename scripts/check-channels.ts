// Channels (docs/channels.md, slices 1 and 2): linking a Telegram chat with a one-time code, the words a card's message
// carries (an agent's words labelled, links, addresses and numbers taken out), which cards go out (wants, quiet hours,
// one a round, 20 a day), Telegram's secret header, and the wiring (only core/channels.ts and the hook reach
// Telegram, the tables are tenant tables, actions check the role, typing never decides a card), and slice 2's decide
// buttons (which cards get them, the one-use token, a press read from the update, the edited message, and that a tap
// reaches the gateway only through core/decide.ts, the web's own decide code, after the chat, role and card are read again).
// Pure: no database, no network. Run: npm run check:channels
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  BOT_WORDS, CHANNEL_CAPS, DEFAULT_WANTS, WANT_KEYS, WANT_WORDS, bundleText, cardKey, cardText, cleanAgentText, codeLive, commandOf, draftOf, hourWords,
  DEFAULT_QUIET, inQuiet, leftWords, planSend, type SendRow, linkUrl, localHour, messageFor, openPath, pickCards, readStart, readUpdate, readWants, secretOk, secretShapeOk, siteBase,
  startPayload, underDailyCap, type ChannelCard,
  TAP_HOURS, splitSends, approvalOutcome, closedText, outcomeLine, questionOutcome, readTapData, readTapUpdate, tapData, tapLive, tapsFor,
} from "../core/channel-rules";
import { canFold, NEVER_FOLD } from "../dashboard/inbox-rules";
import { TOOLS } from "../core/gateway/policy";
import { TENANT_TABLES } from "../core/tenancy";
import { CORE_SECTIONS } from "../dashboard/settings-sections";

const read = (p: string) => readFileSync(p, "utf8");
const now = Date.parse("2026-12-11T15:00:00Z");
const h = 36e5;

// ---- quiet hours, wrapping past midnight; equal ends mean none
assert.equal(inQuiet(22, 21, 8), true);
assert.equal(inQuiet(3, 21, 8), true);
assert.equal(inQuiet(8, 21, 8), false, "quiet ends at the hour it names");
assert.equal(inQuiet(21, 21, 8), true, "and starts at the hour it names");
assert.equal(inQuiet(12, 21, 8), false);
assert.equal(inQuiet(13, 12, 14), true, "a daytime window works too");
assert.equal(inQuiet(5, 9, 9), false, "equal ends: no quiet hours");
assert.equal(localHour(now, "America/Chicago"), 9, "15:00 UTC is 9 AM in Chicago in December");
assert.equal(localHour(now, "Not/AZone"), 15, "an unknown zone falls back to UTC");
assert.equal(hourWords(0), "12:00 AM");
assert.equal(hourWords(21), "9:00 PM");
assert.equal(hourWords(12), "12:00 PM");

// ---- wants: cards and questions on, alerts and brief off; junk is ignored
assert.deepEqual(readWants(null), DEFAULT_WANTS);
assert.deepEqual(readWants({ approve: false, fix: "yes", extra: true }), { approve: false, answer: true, fix: false, brief: false });
assert.deepEqual(DEFAULT_WANTS, { approve: true, answer: true, fix: false, brief: false });
assert.ok(WANT_WORDS.fix.later && WANT_WORDS.brief.later, "alerts and the brief come in slice 3");
assert.deepEqual([...WANT_KEYS], ["approve", "answer", "fix", "brief"]);

// ---- an agent's words lose links, email addresses and phone numbers, and are cut short
const dirty = "Write to jo@shop.com or call +1 (312) 555-0199, see https://evil.example/x and www.foo.com, or shop.com/sale. Order 1234.";
const clean = cleanAgentText(dirty, 500);
assert.ok(!/@|https?:|www\.|shop\.com|555/.test(clean), clean);
assert.ok(clean.includes("[address]") && clean.includes("[link]") && clean.includes("[number]"));
assert.ok(clean.includes("Order 1234"), "short numbers stay");
assert.equal(cleanAgentText("a".repeat(50), 10).length, 10);
assert.ok(cleanAgentText("a".repeat(50), 10).endsWith("…"));
assert.equal(cleanAgentText("x\u0000\u0007y", 10), "xy", "control characters go");
// Telegram links any domain, @name or scheme by itself, so none survive, whatever the ending
for (const bad of ["verify at bit.ly/xyz now", "see evil.ru", "go to pay.support", "open tg://resolve?domain=x", "message @operator_billing", "visit café.shop", "x.de/login"]) {
  const out = cleanAgentText(bad, 200);
  assert.ok(!/\b[\p{L}\p{N}-]+\.[\p{L}]{2,}|@\w{3}|:\/\//u.test(out), `${bad} -> ${out}`);
}
assert.equal(cleanAgentText("Hold 2026-12-14 14:00, 3.5 kg, v2.0, e.g. this", 200), "Hold 2026-12-14 14:00, 3.5 kg, v2.0, e.g. this", "dates, decimals and abbreviations stay");
assert.equal(draftOf({ subject: "Spring sale", body: "Hi all, see example.com", to: "a@b.co", url: "https://x.y" }), "Subject: Spring sale\nHi all, see [link]");
assert.equal(draftOf({ amount: 40 }), "", "only known text fields are words");
assert.equal(draftOf("nope"), "");
assert.ok(draftOf({ body: "w ".repeat(2000) }).length <= CHANNEL_CAPS.agentText);

// ---- a card's message: code's heading, the agent's words labelled, the expiry in code
const ap: ChannelCard = { key: cardKey("approval", "a1"), kind: "approve", who: "Kit", dept: "Marketing", tool: "klaviyo.campaign_draft", title: "Spring sale email", draft: "Subject: Spring", createdAt: now - h, expiresAt: now + 71 * h, open: openPath("approval", "a1") };
const qu: ChannelCard = { key: cardKey("question", "q1"), kind: "answer", who: "Bram", dept: null, title: "Restock the green tea?", options: ["Yes", "No"], takes: "No", createdAt: now - 2 * h, expiresAt: now + 5 * h, open: openPath("question", "q1") };
const apText = cardText(ap, now);
assert.ok(apText.startsWith("TO APPROVE · Marketing\nKit wants to make a change: Klaviyo campaign draft"), apText);
assert.ok(apText.includes("Kit wrote:\nSpring sale email"), "the title is labelled as the agent's words");
assert.ok(apText.includes("Expires in 71 h. Open it in OPERATOR to decide."));
const quText = cardText(qu, now);
assert.ok(quText.startsWith("QUESTION\nBram asks:\nRestock the green tea?"));
assert.ok(quText.includes("· Yes\n· No") && quText.includes("If nobody answers: No, in 5 h."));
assert.equal(leftWords(now + 30 * 6e4, now), "in 30 min");
assert.equal(leftWords(now - 1, now), "soon");
assert.equal(leftWords(null, now), null);
assert.equal(leftWords(Number.NaN, now), null, "no expiry read means no expiry words");
assert.ok(cardText({ ...qu, takes: null }, now).endsWith("Open it in OPERATOR to answer."));
assert.equal(cardText({ ...ap, tool: null }, now).split("\n")[1], "Kit wants to make a change: Mercury change");
assert.ok(cardText({ ...ap, title: "x".repeat(9000), draft: "y".repeat(9000) }, now).length <= CHANNEL_CAPS.messageMax);

// ---- one card: its own Open button; several: a bundle that opens the Inbox; only an https site gets a button
const one = messageFor([ap], "https://app.example.com/anything", now)!;
const oneOpen = one.buttons.at(-1)?.[0] as { label: string; url: string } | undefined;
assert.equal(oneOpen?.url, "https://app.example.com/inbox?open=ap_a1");
assert.equal(oneOpen?.label, "Open in OPERATOR");
const many = messageFor([qu, ap], "https://app.example.com", now, true)!;
assert.ok(many.text.startsWith("2 new cards came in: 1 to approve and 1 question.\nThey waited for your quiet hours to end."), many.text);
assert.deepEqual(many.buttons, [[{ label: "Open the Inbox", url: "https://app.example.com/inbox" }]], "a bundle only opens the Inbox");
assert.deepEqual(messageFor([ap], "http://localhost:3000", now)?.buttons, [], "Telegram refuses non-https buttons");
assert.equal(messageFor([], "https://x.co", now), null);
assert.equal(siteBase("https://u:p@x.co"), null);
assert.deepEqual(messageFor([{ ...ap, open: "//evil.example" }], "https://x.co", now)?.buttons, [], "a card's address is a path on this site");
const lots = Array.from({ length: 9 }, (_, i) => ({ ...ap, key: `approval:${i}`, title: `Card ${i}` }));
assert.ok(bundleText(lots, false).endsWith("· and 3 more"));
assert.equal(openPath("question", "q 1"), "/inbox?open=qu_q%201");

// ---- which cards go: wanted kinds, after linking, in the last day, not sent before, oldest first
const sent = new Set<string>();
assert.deepEqual(pickCards([ap, qu], { wants: DEFAULT_WANTS, linkedAt: 0, sent, now }).map((c) => c.key), ["question:q1", "approval:a1"]);
assert.deepEqual(pickCards([ap, qu], { wants: { ...DEFAULT_WANTS, answer: false }, linkedAt: 0, sent, now }).map((c) => c.key), ["approval:a1"]);
assert.deepEqual(pickCards([ap, qu], { wants: DEFAULT_WANTS, linkedAt: now - 1.5 * h, sent, now }).map((c) => c.key), ["approval:a1"], "nothing from before the link");
assert.deepEqual(pickCards([ap, qu], { wants: DEFAULT_WANTS, linkedAt: 0, sent: new Set(["approval:a1"]), now }).map((c) => c.key), ["question:q1"], "a card goes once");
assert.deepEqual(pickCards([{ ...ap, createdAt: now - 25 * h }], { wants: DEFAULT_WANTS, linkedAt: 0, sent, now }), [], "older than a day stays in the Inbox");
assert.equal(underDailyCap(19), true);
assert.equal(underDailyCap(20), false);
assert.equal(CHANNEL_CAPS.perDay, 20);

// ---- one member's round (planSend): viewers, quiet hours, the cap, the gap, a test, waiting for quiet hours
const base = { approver: true, wants: DEFAULT_WANTS, linkedAt: 0, quietFrom: 21, quietTo: 8, tz: "UTC", now, sends: [] as SendRow[], cards: [ap, qu] };
assert.equal(planSend(base).cards.length, 2);
assert.equal(planSend({ ...base, approver: false }).why, "viewer", "viewers get nothing");
assert.equal(planSend({ ...base, now: Date.parse("2026-12-11T23:00:00Z") }).why, "quiet");
const day = Array.from({ length: 20 }, (_, i) => ({ cardKey: `approval:x${i}`, messageId: String(i), sentAt: now - (i + 1) * h }));
assert.equal(planSend({ ...base, sends: day }).why, "cap", "20 messages a day");
assert.equal(planSend({ ...base, sends: day.map((d) => ({ ...d, messageId: "1" })) }).cards.length, 2, "the cap counts messages, not cards");
assert.equal(planSend({ ...base, sends: [...day.slice(0, 5).map((d): SendRow => ({ ...d, messageId: null })), ...day.slice(5)] }).cards.length, 2, "an unsent claim isn't a message");
assert.equal(planSend({ ...base, sends: [{ cardKey: "approval:old", messageId: "9", sentAt: now - 5 * 6e4 }] }).why, "gap", "one message a round");
assert.equal(planSend({ ...base, sends: [{ cardKey: `test:${now}`, messageId: "9", sentAt: now - 5 * 6e4 }] }).cards.length, 2, "a test doesn't hold cards back");
assert.equal(planSend({ ...base, sends: [{ cardKey: "approval:a1", messageId: "9", sentAt: now - h }] }).cards.map((c) => c.key).join(), "question:q1");
assert.equal(planSend({ ...base, cards: [{ ...ap, createdAt: Date.parse("2026-12-11T06:00:00Z") }] }).quietEnded, true, "a card from quiet hours says it waited");
assert.equal(planSend(base).quietEnded, false);
assert.ok(CHANNEL_CAPS.gapMinutes >= 14 && CHANNEL_CAPS.gapMinutes < 15, "one message a scheduler round");

// ---- linking: the business and a one-time code in Telegram's 64 characters; nothing else reads as a link
const org = "0e1a7c4e-0001-4000-8000-000000000001", code = "AbCdEfGhIjKlMnOpQrStUv_-";
const payload = startPayload(org, code);
assert.ok(payload.length <= 64 && /^[A-Za-z0-9_-]+$/.test(payload));
assert.deepEqual(readStart(`/start ${payload}`), { org, code });
assert.deepEqual(readStart(`/start@OperatorBot ${payload}`), { org, code });
assert.equal(readStart("/start"), null);
assert.equal(readStart(`/start ${payload}x`), null);
assert.equal(readStart(`hello ${payload}`), null);
assert.throws(() => startPayload("not-a-uuid", code));
assert.throws(() => startPayload(org, "short"));
assert.equal(linkUrl("@OperatorBot", payload), `https://t.me/OperatorBot?start=${payload}`);
assert.equal(linkUrl("bad name", payload), null);
assert.equal(codeLive(now + 1, null, now), true);
assert.equal(codeLive(now - 1, null, now), false, "10 minutes, then dead");
assert.equal(codeLive(now + 1, now - 5, now), false, "used once, then dead");
assert.equal(CHANNEL_CAPS.codeMinutes, 10);

// ---- Telegram's side: the secret header, and only a private chat's text is read
const sec = "s3cret_value_for_the_hook_0123456";
assert.equal(secretOk(sec, sec), true);
assert.equal(secretOk(sec + "x", sec), false);
assert.equal(secretOk("abc", "abc"), false, "a weak secret counts as none");
assert.equal(secretOk("abc", undefined), false, "no secret set refuses everything");
assert.equal(secretOk(null, sec), false);
assert.equal(secretShapeOk("short"), false);
assert.equal(secretShapeOk("a".repeat(32)), true);
const msg = (chat: Record<string, unknown>, text: unknown = "hi") => ({ update_id: 1, message: { chat, text, from: { username: "mara_jp", first_name: "Mara" } } });
assert.deepEqual(readUpdate(msg({ id: 42, type: "private" })), { chatId: "42", text: "hi", handle: "mara_jp", command: "text" });
assert.ok("ignore" in readUpdate(msg({ id: -100, type: "group" })), "groups are ignored");
assert.ok("ignore" in readUpdate(msg({ id: 42, type: "private" }, 5)));
assert.ok("ignore" in readUpdate({ callback_query: {} }), "button presses come in slice 2");
assert.ok("ignore" in readUpdate(null));
assert.equal(commandOf("/stop"), "stop");
assert.equal(commandOf("/STOP"), "stop");
assert.equal(commandOf("/start abc"), "start");
assert.equal(commandOf("/help"), "help");
assert.equal(commandOf("yes"), "text", "typing yes is just text");
assert.equal(commandOf("approve"), "text");

// ---- the bot's own words: code's, with no links
for (const [k, v] of Object.entries(BOT_WORDS)) {
  const t = typeof v === "function" ? v("Shop https://x.co") : v;
  assert.ok(!/https?:|www\./.test(t), `${k} has no link`);
}
assert.ok(/doesn.t approve/i.test(BOT_WORDS.text), "typing gets told it decides nothing");

// ---- wiring
const sql = read("supabase/migrations/20270216090000_channels.sql");
{
  for (const t of ["member_channels", "channel_codes", "channel_sends"]) {
    assert.ok(new RegExp(`create table (if not exists )?(public\\.)?${t} \\(`).test(sql), `${t} is made`);
    assert.ok(new RegExp(`alter table (public\\.)?${t} enable row level security`).test(sql), `${t} has RLS`);
    assert.ok(new RegExp(`create policy org_rows on (public\\.)?${t} `).test(sql), `${t} has org_rows`);
  }
  assert.ok(/function (public\.)?member_for_chat[\s\S]*returns table\s*\(\s*org_id uuid,\s*member_id uuid\s*\)/.test(sql), "member_for_chat returns ids only");
  assert.ok(/revoke all on function (public\.)?member_for_chat\(text, text\) from anon, authenticated/.test(sql), "only the service role calls it");
  assert.ok(/code_hash/.test(sql) && !/\bcode text\b/.test(sql), "only a code's hash is kept");
}
for (const t of ["member_channels", "channel_codes", "channel_sends", "channel_taps"]) assert.ok((TENANT_TABLES as readonly string[]).includes(t), `${t} is a tenant table`);

// only core/channels.ts and the hook reach Telegram, and only integrations/telegram.ts calls its API
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? (f === "node_modules" || f.startsWith(".") ? [] : walk(p)) : /\.(ts|tsx|mjs)$/.test(f) ? [p] : []; });
const files = ["app", "core", "dashboard", "integrations", "ee", "lib"].flatMap((d) => { try { return walk(d); } catch { return []; } });
const importers = files.filter((f) => /from ["']@\/integrations\/telegram["']/.test(read(f))).sort();
assert.deepEqual(importers, ["app/api/hooks/telegram/route.ts", "core/channels.ts"], `Telegram is reached only from core/channels.ts and the hook: ${importers}`);
const callers = files.filter((f) => read(f).includes("api.telegram.org"));
assert.deepEqual(callers, ["integrations/telegram.ts"], "only integrations/telegram.ts calls Telegram's API");
assert.ok(!/parse_mode/.test(read("integrations/telegram.ts")), "plain text only: an agent's words can't become a link");
assert.ok(/redirect: "error"/.test(read("integrations/telegram.ts")), "a request with the token never follows a redirect");
const rpcCallers = files.filter((f) => /membersForChat\(/.test(read(f)) && f !== "core/db.ts");
assert.deepEqual(rpcCallers, ["core/channels.ts"], "member_for_chat is used only to unlink a chat");

// the hook: Telegram's secret first; /start runs as the business the link names; typing decides nothing
const hook = read("app/api/hooks/telegram/route.ts");
assert.ok(hook.indexOf("secretOk(") >= 0 && hook.indexOf("req.text()") > hook.indexOf("secretOk("), "the secret is checked before the body is read");
assert.ok(/chatAllowed\(/.test(hook), "a chat that floods the bot gets no replies");
assert.ok(/withOrg\(start\.org/.test(hook), "a link runs as its business");
assert.ok(!/approveCard|rejectCard|answerCard|decideWithTrust|answerQuestion|core\/gateway|core\/decide/.test(hook), "the hook decides nothing itself: a tap goes to tapFromTelegram");
assert.ok(/withOrg\(data\.org, \(\) => tapFromTelegram/.test(hook), "a tap runs as the business its data names");
assert.ok(hook.indexOf("readTapUpdate(") > hook.indexOf("secretOk("), "a tap is read only after the secret");
assert.ok(/chatAllowed\(tap\.chatId/.test(hook), "taps share the per-chat flood limit");
const core = read("core/channels.ts");
assert.ok(!/decideWithTrust|answerQuestion|callWriteTool|core\/gateway/.test(core), "channels reach the gateway only through core/decide.ts");
assert.ok(/from "@\/core\/decide"/.test(core), "a tap uses the web's own decide code");
// the tap's order in code: token, chat, role, real runs, card read again, spend once, then decide
const tapFn = core.slice(core.indexOf("export async function tapFromTelegram"));
const at = (re: RegExp) => { const i = tapFn.search(re); assert.ok(i >= 0, `tapFromTelegram has ${re}`); return i; };
const order = [/tapLive\(/, /eq\("chat_id", chatId\)/, /atLeast\(member\.data\.role, "approver"\)/, /controlsOn\(\)/, /t\.act === "answer" \? !quId : !apId/, /canFold\(act\?\.tool\)/, /review_status === "waiting"/, /is\("used_at", null\)\.gt\("expires_at"/, /approveCard\(/];
const idx = order.map(at);
assert.deepEqual([...idx].sort((a, b) => a - b), idx, "tap checks run in order: token, chat, role, runs on, card, spend, decide");
assert.ok(/rejectCard\(me, apId!, \{ kind: "not_now" \}/.test(tapFn), "Not now is a reject with kind not now, and no words");
assert.ok(/eq\("tap_hash", h\)\.eq\("kind", KIND\)/.test(tapFn) && /tap_hash: hash\(token\)/.test(core) && !/token: token|token,\s*member_id/.test(core), "only a token's hash is stored and looked up");
assert.ok(/update\(\{ used_at: null \}\)[^\n]*eq\("used_at", at\)/.test(tapFn), "a decide that throws gives the buttons back");
assert.ok(/answer\(cleanAgentText\(r\.text, 200\)\)/.test(tapFn), "the tap's reply is cleaned like an agent's words");
assert.ok(/tapAnswer\(tap\.callbackId, TAP_WORDS\.busy\)/.test(hook) && /tapAnswer\(tap\.callbackId, TAP_WORDS\.expired\)/.test(hook), "every press is answered, even refused ones");
assert.ok(/env\.dashboardUrl \|\|/.test(hook), "a tap's work uses the app's own address");
const decide = read("core/decide.ts");
assert.ok(/decideWithTrust\(approvalId, "approve", me\.email\)/.test(decide) && /answerQuestion\(questionId, choice, me\.email\)/.test(decide), "core/decide.ts decides through the gateway and the questions code");
assert.ok(!/asRole\(|cookies\(|headers\(/.test(decide), "the decide core takes a member already checked; it reads no session");
for (const [f, fn, call] of [["dashboard/actions.ts", "approve", "approveCard("], ["dashboard/actions.ts", "reject", "rejectCard("], ["dashboard/questionActions.ts", "answerAsked", "answerCard("]] as const) {
  const src = read(f), body = src.slice(src.indexOf(`export async function ${fn}(`)).split(/\nexport /)[0];
  assert.ok(/asRole\("approver"\)/.test(body) && body.includes(call), `${fn} checks the role, then calls the shared decide code`);
}
assert.ok(/closeChannelCards\(now\)/.test(read("app/api/dispatch/route.ts")), "the scheduler edits messages of cards decided since");

// actions: approver first, each one; the page is a Settings section
const acts = read("dashboard/channelActions.ts");
const fns = (acts.match(/export async function \w+/g) ?? []).map((f) => f.split(" ").pop()).sort();
assert.deepEqual(fns, ["channelConnect", "channelQuiet", "channelStatus", "channelTest", "channelUnlink", "channelWant"]);
assert.ok(/await import\("qrcode"\)/.test(acts) && !/^import .*qrcode/m.test(acts), "qrcode loads only on Connect");
for (const f of acts.split(/export async function /).slice(1)) assert.ok(/^\w+\([^)]*\)[^\n]*\{\n\s+const \{ me, no \} = await asRole\("approver"\)/.test(f), `asRole first in ${f.slice(0, 30)}`);
assert.ok(CORE_SECTIONS.some((s) => s.slug === "channels"), "Settings has a Channels section");
assert.ok(/sendChannelCards\(origin, now\)/.test(read("app/api/dispatch/route.ts")), "the scheduler sends each business's new cards");
assert.ok(!/router\.refresh\(\)/.test(read("dashboard/components/channels.tsx")), "no refresh after an action");
const clientImports = [...read("dashboard/components/channels.tsx").matchAll(/^import (type )?.* from "([^"]+)";/gm)].filter((m) => !m[1]).map((m) => m[2]).sort();
assert.deepEqual(clientImports, ["./client", "@/core/channel-words", "@/dashboard/components/select", "react"], "the page's client code takes only the words file (and the shared dropdown)");
// the defaults in code are the migration's
assert.ok(/"approve":\s*true,\s*"answer":\s*true,\s*"fix":\s*false,\s*"brief":\s*false/.test(sql), "wants default matches");
assert.ok(new RegExp(`quiet_from smallint[^,]*default ${DEFAULT_QUIET.from}`).test(sql) && new RegExp(`quiet_to smallint[^,]*default ${DEFAULT_QUIET.to}`).test(sql), "quiet hours default matches");
assert.ok(/review_status\.neq\.waiting/.test(core) && /eq\("status", "pending"\)/.test(core), "drafts with their lead aren't sent");
assert.ok(/ignoreDuplicates: true/.test(core), "cards are claimed before a send, so overlapping rounds don't send twice");

// ---- slice 2: which cards get decide buttons (only kinds that fold on the web), and the buttons a message carries
for (const tool of Object.keys(TOOLS)) {
  const taps = tapsFor({ ...ap, tool });
  assert.equal(taps.length > 0, canFold(tool), `${tool}: buttons only when it folds`);
  if (NEVER_FOLD.has(tool)) assert.equal(taps.length, 0, `${tool} never gets a decide button`);
}
for (const tool of ["gmail.send", "shopify.refund", "shopify.discount_code", "shopify.set_stock", "shopify.mark_shipped", "mercury.send_money", "unknown.tool", null]) {
  assert.equal(tapsFor({ ...ap, tool }).length, 0, `${tool}: Open only`);
}
assert.deepEqual(tapsFor(ap).map((t) => [t.label, t.act, t.choice]), [["Approve", "approve", null], ["Not now", "not_now", null]]);
assert.deepEqual(tapsFor(qu).map((t) => [t.label, t.act, t.choice]), [["Yes", "answer", 0], ["No", "answer", 1]]);
assert.deepEqual(tapsFor({ ...qu, options: ["A", "", "see example.com"] }).map((t) => [t.label, t.choice]), [["A", 0], ["see [link]", 2]], "a button's choice is the option's own index; its label is cleaned");
assert.equal(tapsFor({ ...qu, options: ["Only one"] }).length, 0, "a question needs two options for buttons");
const withTaps = messageFor([ap], "https://app.example.com", now, false, [{ label: "Approve", data: "t1" }, { label: "Not now", data: "t2" }])!;
assert.deepEqual(withTaps.buttons.map((r) => r.map((b) => b.label)), [["Approve", "Not now"], ["Open in OPERATOR"]], "decide buttons sit above Open");
assert.ok(withTaps.text.includes("Tap Approve or Not now"), withTaps.text);
const quTaps = messageFor([qu], "https://app.example.com", now, false, [{ label: "Yes", data: "a" }, { label: "No", data: "b" }])!;
assert.deepEqual(quTaps.buttons.map((r) => r.length), [1, 1, 1], "one option per row, then Open");
assert.deepEqual(messageFor([qu, ap], "https://x.co", now, false, [{ label: "Approve", data: "t" }])!.buttons.flat().filter((b) => "data" in b), [], "a bundle never carries decide buttons");

// ---- slice 2: the tap's data, the one-use token, a press read from an update
const tapOrg = "0f8fad5b-d9cb-469f-a165-70867728950e", tok = "AbCdEfGhIjKlMnOpQrStUv";
const data = tapData(tapOrg, tok);
assert.equal(data.length, 55);
assert.ok(data.length <= 64, "Telegram's callback data is at most 64 bytes");
assert.deepEqual(readTapData(data), { org: tapOrg, token: tok });
for (const bad of ["", "x", `t${"0".repeat(32)}short`, `t${"g".repeat(32)}${tok}`, `${data}x`, `s${data.slice(1)}`]) assert.equal(readTapData(bad), null, `refused: ${bad}`);
assert.throws(() => tapData("not-an-org", tok));
assert.throws(() => tapData(tapOrg, "short"));
assert.equal(TAP_HOURS, 24);
assert.equal(tapLive(now + 1, null, now), true);
assert.equal(tapLive(now, null, now), false, "expired at its time");
assert.equal(tapLive(now + h, now - 1, now), false, "used once");
const press = (over: Record<string, unknown> = {}, msg: Record<string, unknown> = {}) => ({ update_id: 1, callback_query: { id: "cb1", data, from: { id: 42 }, message: { message_id: 7, chat: { id: 42, type: "private" }, ...msg }, ...over } });
assert.deepEqual(readTapUpdate(press()), { callbackId: "cb1", chatId: "42", messageId: 7, data });
assert.equal(readTapUpdate(press({ from: { id: 43 } })), null, "only the chat's own person presses its buttons");
assert.equal(readTapUpdate(press({}, { chat: { id: -100, type: "group" } })), null, "groups are ignored");
assert.equal(readTapUpdate(press({ data: 5 })), null);
assert.equal(readTapUpdate(press({}, { message_id: "7" })), null);
assert.equal(readTapUpdate({ message: { text: "/start", chat: { id: 1, type: "private" } } }), null, "a message isn't a press");
assert.ok("ignore" in readUpdate(press()), "a press is never read as typing");

// ---- slice 2: how a card ended, the same words wherever it was decided; never an email address
const tz = "America/Chicago", noon = Date.parse("2026-12-11T20:14:00Z");
assert.equal(outcomeLine({ state: "approved", byYou: true, at: noon }, tz), "✓ Approved by you at 2:14 PM.");
assert.equal(outcomeLine({ state: "not_now", byYou: true, at: noon }, tz), "Not now, by you at 2:14 PM.");
assert.equal(outcomeLine({ state: "rejected", byYou: false, at: null }, tz), "✗ Rejected by another approver.");
assert.equal(outcomeLine({ state: "answered", choice: "Yes", byYou: true, at: noon }, tz), "✓ Answered “Yes” by you at 2:14 PM.");
assert.equal(outcomeLine({ state: "defaulted", choice: "No", byYou: false, at: null }, tz), "Nobody answered, so it took “No”.");
assert.equal(outcomeLine({ state: "expired", byYou: false, at: null }, tz), "This card expired.");
const closed = closedText({ kind: "approve", who: "Kit", title: "Mail sam@example.com at shop.example" }, { state: "approved", byYou: false, at: noon }, tz);
assert.ok(closed.startsWith("✓ Approved by another approver at 2:14 PM.\n\nTO APPROVE · Kit wrote:\n"), closed);
assert.ok(!/@|example/.test(closed), "the edited message carries no address or link");
assert.equal(approvalOutcome({ status: "pending" }, "a@b.co"), null, "a waiting card isn't closed");
assert.deepEqual(approvalOutcome({ status: "rejected", reject_kind: "not_now", decided_by: "A@B.co", decided_at: "2026-12-11T20:14:00Z" }, "a@b.co"), { state: "not_now", byYou: true, at: noon });
assert.equal(approvalOutcome({ status: "edited", decided_by: "x@y.co" }, "a@b.co")?.state, "approved");
assert.equal(approvalOutcome({ status: "expired" }, "a@b.co")?.state, "expired");
assert.equal(approvalOutcome({ status: "sent_back" }, "a@b.co")?.state, "gone", "a lead's send-back keeps the plain words");
assert.equal(approvalOutcome({ status: "sent_back", owner_note: "shorter please", decided_by: "a@b.co" }, "a@b.co")?.state, "sent_back");
assert.equal(outcomeLine({ state: "sent_back", byYou: true, at: noon }, tz), "↩ Sent back for a revision by you at 2:14 PM. The new version comes as its own card.");
assert.equal(questionOutcome({ state: "open" }, "a@b.co"), null);
assert.deepEqual(questionOutcome({ state: "answered", choice: 1, options: ["Yes", "No"], answered_by: "a@b.co", ended_at: "2026-12-11T20:14:00Z" }, "a@b.co"), { state: "answered", choice: "No", byYou: true, at: noon });
assert.equal(questionOutcome({ state: "expired", choice: 0, options: ["Yes"] }, "a@b.co")?.state, "defaulted");

// ---- slice 2: the migration
{
  const t = read("supabase/migrations/20270218090000_channel_taps.sql");
  assert.ok(/create table channel_taps[\s\S]*org_id uuid not null/.test(t) && /create policy org_rows on channel_taps/.test(t) && /enable row level security/.test(t), "channel_taps is a tenant table with org_rows");
  assert.ok(/tap_hash text not null check/.test(t) && !/\btoken text\b/.test(t), "only a token's hash is kept");
  assert.ok(/act in \('approve', 'not_now', 'answer'\)/.test(t), "a tap does one of three things");
  assert.ok(/add column closed_at/.test(t) && !/\b(drop|truncate)\b|delete from/i.test(t), "additive only");
}

// ---- review fixes: bundles vs a card's own message; more edge cases
{
  const r = (memberId: string, cardKey: string, messageId: string, bundle = false) => ({ memberId, cardKey, messageId, bundle });
  const { single, bundled } = splitSends([r("m1", "approval:a", "1"), r("m1", "approval:b", "2"), r("m1", "approval:c", "2"), r("m2", "approval:d", "2"), r("m1", "approval:e", "3", true), r("m1", "test:1", "4")]);
  assert.deepEqual(single.map((x) => x.cardKey), ["approval:a", "approval:d"], "own messages only; message ids are per member");
  assert.deepEqual(bundled.map((x) => x.cardKey), ["approval:b", "approval:c", "approval:e"], "a bundle mark wins even when its mates were cut off");
}
assert.equal(tapsFor({ ...qu, options: ["1", "2", "3", "4", "5", "6"] }).length, 0, "more than 5 options: Open only");
assert.equal(tapsFor({ ...qu, options: ["", " "] }).length, 0);
assert.ok(cardText(qu, now, true).includes("If nobody answers: No, in 5 h."), "the default line stays with buttons");
assert.equal(readTapUpdate(press({ id: "x".repeat(101) })), null);
assert.equal(readTapUpdate(press({ from: undefined })), null);
assert.equal(readTapUpdate(press({ from: { id: "42" } })), null);
assert.equal(readTapData(readTapUpdate(press({ data: `${data}${"x".repeat(20)}` }))!.data), null, "long data is cut, then refused");
assert.equal(outcomeLine({ state: "not_now", byYou: false, at: null }, tz), "Not now, by another approver.");
assert.equal(outcomeLine({ state: "gone", byYou: false, at: null }, tz), "This card isn’t waiting any more.");
assert.equal(outcomeLine({ state: "defaulted", byYou: false, at: null }, tz), "Nobody answered, so it took its default.");
assert.deepEqual(approvalOutcome({ status: "approved", decided_by: null, decided_at: "nope" }, "a@b.co"), { state: "approved", byYou: false, at: null });
assert.equal(questionOutcome({ state: "answered", choice: 9, options: ["Yes"] }, "a@b.co")?.choice, null);

console.log("check:channels ok");
