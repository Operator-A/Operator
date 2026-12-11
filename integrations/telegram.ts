import "server-only";
// Telegram (docs/channels.md, slice 1): the only file that calls Telegram's Bot API. It sends one plain text message
// (no formatting, so an agent's words can't become a link) with at most one button, a link back to OPERATOR, to a chat
// a member linked to themselves. Only core/channels.ts and the hook import it (check:channels). The bot's token is the
// app's own (TELEGRAM_BOT_TOKEN), never a business's, and never shown: errors carry Telegram's words, not the address.
import { env } from "@/core/env";

export const hasTelegram = () => !!(env.telegramToken && env.telegramBot);

export class TelegramError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
  /** The member blocked the bot or deleted the chat: the link is gone. */
  get gone() { return this.status === 403 || (this.status === 400 && /chat not found/i.test(this.message)); }
}

/** Sends one message and returns Telegram's message id. */
export async function sendMessage(chatId: string, text: string, button?: { label: string; url: string } | null): Promise<number> {
  if (!env.telegramToken) throw new TelegramError("TELEGRAM_BOT_TOKEN is not set", 0);
  if (!/^-?\d{1,20}$/.test(chatId)) throw new TelegramError("Bad chat", 0);
  const body: Record<string, unknown> = { chat_id: chatId, text: text.slice(0, 4096), link_preview_options: { is_disabled: true } };
  if (button && button.url.startsWith("https://")) body.reply_markup = { inline_keyboard: [[{ text: button.label.slice(0, 40), url: button.url }]] };
  let res: Response;
  try {
    res = await fetch(`https://api.telegram.org/bot${env.telegramToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    // a fetch error can name the address, which holds the token: say only what kind of failure it was
    throw new TelegramError(`Telegram unreachable (${e instanceof Error ? e.name : "error"})`, 0);
  }
  const j = (await res.json().catch(() => null)) as { ok?: boolean; description?: unknown; result?: { message_id?: unknown } } | null;
  if (!res.ok || !j?.ok) throw new TelegramError(`Telegram ${res.status}: ${String(j?.description ?? "").slice(0, 200)}`, res.status);
  const id = Number(j.result?.message_id);
  if (!Number.isSafeInteger(id)) throw new TelegramError("Telegram sent no message id", res.status);
  return id;
}
