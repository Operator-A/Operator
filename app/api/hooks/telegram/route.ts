import { NextResponse, after } from "next/server";
import { env } from "@/core/env";
import { BOT_WORDS, readStart, readUpdate, secretOk } from "@/core/channel-rules";
import { businessName, linkFromStart, unlinkChat } from "@/core/channels";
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
const MAX_BODY = 64_000;

export async function POST(req: Request) {
  if (!secretOk(req.headers.get("x-telegram-bot-api-secret-token"), env.telegramSecret)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX_BODY) return NextResponse.json({ error: "Too large" }, { status: 413 });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ error: "Too large" }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ ok: true, ignored: "not json" }); }
  const m = readUpdate(body);
  if ("ignore" in m) return NextResponse.json({ ok: true, ignored: m.ignore });
  const reply = (text: string) => sendMessage(m.chatId, text).catch((e) => console.error("[telegram] reply", e instanceof Error ? e.message : e));
  after(async () => {
    try {
      if (m.command === "start") {
        const start = readStart(m.text);
        if (!start) { await reply(BOT_WORDS.notLinked); return; }
        const r = await withOrg(start.org, async () => {
          const res = await linkFromStart(start.code, m.chatId, m.handle);
          return { res, name: res === "linked" ? await businessName() : "" };
        });
        await reply(r.res === "linked" ? BOT_WORDS.linked(r.name) : r.res === "taken" ? BOT_WORDS.taken : BOT_WORDS.badCode);
      } else if (m.command === "stop") {
        const n = await unlinkChat(m.chatId);
        await reply(n ? BOT_WORDS.stopped : BOT_WORDS.notLinked);
      } else if (m.command === "help") {
        await reply(BOT_WORDS.help);
      } else {
        await reply(BOT_WORDS.text);
      }
    } catch (e) { console.error("[telegram] hook", e instanceof Error ? e.message : e); }
  });
  return NextResponse.json({ ok: true });
}
