import "server-only";
// Telegram (docs/channels.md, slices 1 and 2): the only file that calls Telegram's Bot API. It sends plain text messages
// (no formatting, so an agent's words can't become a link) to a chat a member linked to themselves, with link buttons
// back to OPERATOR and, from slice 2, one-use decide buttons; it edits a message once its card is decided and answers a
// button press. Only core/channels.ts and the hook import it (check:channels). The bot's token is the
// app's own (TELEGRAM_BOT_TOKEN), never a business's, and never shown: errors carry Telegram's words, not the address.
import { env } from "@/core/env";

export const hasTelegram = () => !!(env.telegramToken && env.telegramBot);

export class TelegramError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
  /** The member blocked the bot or deleted the chat: the link is gone. */
  get gone() { return this.status === 403 || (this.status === 400 && /chat not found/i.test(this.message)); }
}

export type TgButton = { label: string; url: string } | { label: string; data: string };

/** Telegram's inline keyboard: link buttons over https only, tap buttons with their callback data, at most 8 rows. */
function keyboard(rows: readonly (readonly TgButton[])[]): { inline_keyboard: Record<string, string>[][] } | undefined {
  const out = rows.slice(0, 8).map((r) => r.slice(0, 3).flatMap((b): Record<string, string>[] => {
    if ("url" in b) return b.url.startsWith("https://") ? [{ text: b.label.slice(0, 40), url: b.url }] : [];
    return b.data.length <= 64 ? [{ text: b.label.slice(0, 40), callback_data: b.data }] : [];
  })).filter((r) => r.length);
  return out.length ? { inline_keyboard: out } : undefined;
}

/** One Bot API call; never follows a redirect, 4 seconds at most. */
async function call(method: string, body: Record<string, unknown>): Promise<Record<string, unknown> | true> {
  if (!env.telegramToken) throw new TelegramError("TELEGRAM_BOT_TOKEN is not set", 0);
  let res: Response;
  try {
    res = await fetch(`https://api.telegram.org/bot${env.telegramToken}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(4_000),
    });
  } catch (e) {
    // a fetch error can name the address, which holds the token: say only what kind of failure it was
    throw new TelegramError(`Telegram unreachable (${e instanceof Error ? e.name : "error"})`, 0);
  }
  const j = (await res.json().catch(() => null)) as { ok?: boolean; description?: unknown; result?: unknown } | null;
  if (!res.ok || !j?.ok) throw new TelegramError(`Telegram ${res.status}: ${String(j?.description ?? "").slice(0, 200)}`, res.status);
  return j.result && typeof j.result === "object" ? (j.result as Record<string, unknown>) : true;
}

const chatOk = (chatId: string) => /^-?\d{1,20}$/.test(chatId);

/** Sends one message and returns Telegram's message id. */
export async function sendMessage(chatId: string, text: string, buttons: readonly (readonly TgButton[])[] = []): Promise<number> {
  if (!chatOk(chatId)) throw new TelegramError("Bad chat", 0);
  const body: Record<string, unknown> = { chat_id: chatId, text: text.slice(0, 4096), link_preview_options: { is_disabled: true } };
  const kb = keyboard(buttons);
  if (kb) body.reply_markup = kb;
  const r = await call("sendMessage", body);
  const id = Number(r === true ? NaN : r.message_id);
  if (!Number.isSafeInteger(id)) throw new TelegramError("Telegram sent no message id", 200);
  return id;
}

/** Changes a message the bot sent: new plain text, and its buttons taken away (or replaced). */
export async function editMessage(chatId: string, messageId: number, text: string, buttons: readonly (readonly TgButton[])[] = []): Promise<void> {
  if (!chatOk(chatId) || !Number.isSafeInteger(messageId)) throw new TelegramError("Bad message", 0);
  try {
    await call("editMessageText", { chat_id: chatId, message_id: messageId, text: text.slice(0, 4096), link_preview_options: { is_disabled: true }, reply_markup: keyboard(buttons) ?? { inline_keyboard: [] } });
  } catch (e) {
    // already showing that text is not a failure
    if (e instanceof TelegramError && e.status === 400 && /not modified/i.test(e.message)) return;
    throw e;
  }
}

/** Answers a button press, so its spinner stops; the words show for a moment over the chat. */
export async function answerTap(callbackId: string, text: string): Promise<void> {
  if (!callbackId || callbackId.length > 100) return;
  await call("answerCallbackQuery", { callback_query_id: callbackId, text: text.slice(0, 200) });
}
