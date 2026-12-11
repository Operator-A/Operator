import { NextResponse, after } from "next/server";
import { env } from "@/core/env";
import { BOT_WORDS, TAP_WORDS, readStart, readTapData, readTapUpdate, readUpdate, secretOk } from "@/core/channel-rules";
import { businessName, linkFromStart, tapAnswer, tapFromTelegram, unlinkChat } from "@/core/channels";
import { withOrg } from "@/core/tenancy";
import { sendMessage } from "@/integrations/telegram";

export const maxDuration = 30;

// Channels (docs/channels.md, slice 1): the OPERATOR bot's webhook. Telegram sends the secret set with setWebhook in
// X-Telegram-Bot-Api-Secret-Token; anything without it is refused and nothing is read. Only a text message in a
// private chat is read (core/channel-rules.ts readUpdate), and it is answered at once; the reply is sent afterwards.
//
// - /start <business><code>: runs as the business the link names (withOrg) and links the chat to the member who made
//   the code, once, within 10 minutes. A wrong or used code links nothing.
// - /stop: unlinks the chat everywhere (member_for_chat returns ids only).
// - anything else typed gets a fixed reply: typing never approves or answers a card.
// - a decide button (slice 2): its data names the business and a one-use token; it runs as that business (withOrg) and
//   core/channels.ts tapFromTelegram checks the chat, the member's role and the card again before the same decide code
//   the web uses decides it.
const MAX_BODY = 64_000;

// per chat, on this server: at most 6 updates a minute, and one reply an hour to plain typing (best effort; Telegram's
// own limits stand behind it)
const seen = new Map<string, { n: number; since: number; texted: number }>();
function chatAllowed(chat: string, command: string, now = Date.now()): boolean {
  if (seen.size > 5000) seen.clear();
  const s = seen.get(chat) ?? { n: 0, since: now, texted: 0 };
  if (now - s.since > 6e4) { s.n = 0; s.since = now; }
  s.n++;
  seen.set(chat, s);
  if (s.n > 6) return false;
  if (command === "text") { if (now - s.texted < 36e5) return false; s.texted = now; }
  return true;
}

export async function POST(req: Request) {
  if (!secretOk(req.headers.get("x-telegram-bot-api-secret-token"), env.telegramSecret)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX_BODY) return NextResponse.json({ error: "Too large" }, { status: 413 });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ error: "Too large" }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ ok: true, ignored: "not json" }); }
  const tap = readTapUpdate(body);
  if (tap) {
    // every press gets an answer, so its spinner stops; a chat pressing too fast gets a short one and nothing else
    if (!chatAllowed(tap.chatId, "tap")) { after(() => tapAnswer(tap.callbackId, TAP_WORDS.busy)); return NextResponse.json({ ok: true, ignored: "too many" }); }
    const data = readTapData(tap.data);
    if (!data) { after(() => tapAnswer(tap.callbackId, TAP_WORDS.expired)); return NextResponse.json({ ok: true, ignored: "not a tap" }); }
    // the app's own address for the work a decision starts, not the request's Host
    const origin = env.dashboardUrl || new URL(req.url).origin;
    after(async () => {
      let answered = false;
      const answer = async (text: string) => { if (answered) return; answered = true; await tapAnswer(tap.callbackId, text); };
      try { await withOrg(data.org, () => tapFromTelegram(data.token, tap.chatId, tap.messageId, origin, answer)); }
      catch (e) { console.error("[telegram] tap", e instanceof Error ? e.message : e); }
      await answer(TAP_WORDS.busy);
    });
    return NextResponse.json({ ok: true });
  }
  const m = readUpdate(body);
  if ("ignore" in m) return NextResponse.json({ ok: true, ignored: m.ignore });
  // a chat that floods the bot gets no more replies for a while, so it can't spend the bot's sending for everyone
  if (!chatAllowed(m.chatId, m.command)) return NextResponse.json({ ok: true, ignored: "too many" });
  const reply = (text: string) => sendMessage(m.chatId, text).catch((e) => console.error("[telegram] reply", e instanceof Error ? e.message : e));
  after(async () => {
    try {
      if (m.command === "start") {
        const start = readStart(m.text);
        if (!start) { await reply(BOT_WORDS.notLinked); return; }
        const r = await withOrg(start.org, async () => {
          const { res } = await linkFromStart(start.code, m.chatId, m.handle);
          return { res, name: res === "linked" ? await businessName() : "" };
        });
        await reply(r.res === "linked" ? BOT_WORDS.linked(r.name) : r.res === "taken" ? BOT_WORDS.taken : BOT_WORDS.badCode);
      } else if (m.command === "stop") {
        const n = await unlinkChat(m.chatId).catch((e) => { console.error("[telegram] stop", e instanceof Error ? e.message : e); return -1; });
        await reply(n < 0 ? BOT_WORDS.stopFailed : n ? BOT_WORDS.stopped : BOT_WORDS.notLinked);
      } else if (m.command === "help") {
        await reply(BOT_WORDS.help);
      } else {
        await reply(BOT_WORDS.text);
      }
    } catch (e) { console.error("[telegram] hook", e instanceof Error ? e.message : e); }
  });
  return NextResponse.json({ ok: true });
}
