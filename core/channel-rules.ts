// Channels (docs/channels.md, slice 1, decided 2026-12-11): a member links a Telegram chat to themselves in one business,
// and OPERATOR sends that chat their own new Approve and Answer cards with an Open in OPERATOR button. Pure: no
// database, no env, no network, so `npm run check:channels` can test every rule here.
//
// The words a message carries are written by code. A card's title and draft are an agent's words: they are labelled
// as such, stripped of links, email addresses and phone numbers, and cut short. Nothing typed in Telegram is ever an
// approval, and nothing in a message picks a recipient, URL, product or category.
import { createHash, timingSafeEqual } from "node:crypto";
import { kindName } from "@/core/kind-labels";
import { canFold } from "@/dashboard/inbox-rules";
import { CHANNEL_CAPS, DEFAULT_WANTS, WANT_KEYS, isHour, type Wants } from "@/core/channel-words";

export * from "@/core/channel-words";

export function readWants(raw: unknown): Wants {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return Object.fromEntries(WANT_KEYS.map((k) => [k, typeof o[k] === "boolean" ? o[k] : DEFAULT_WANTS[k]])) as Wants;
}

/** True when `hour` is inside quiet hours that run from `from` to `to` (wrapping past midnight); equal ends = none. */
export function inQuiet(hour: number, from: number, to: number): boolean {
  if (from === to) return false;
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

/** The hour of the day (0 to 23) at `now` in a time zone; UTC when the zone is unknown. */
export function localHour(now: number, tz: string): number {
  try {
    const h = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(new Date(now));
    const n = Number(h);
    return isHour(n) ? n : new Date(now).getUTCHours();
  } catch { return new Date(now).getUTCHours(); }
}

// --- An agent's words, made safe to show ---------------------------------------------------------------------

// Telegram turns any domain, @name or scheme into a tappable link even in plain text, so every link-like token goes,
// whatever its ending (a list of endings would let bit.ly or a new one through)
const URL_RE = /\b[a-z][a-z0-9+.-]*:\/\/\S*/gi;
const DOMAIN_RE = /(?<![\p{L}\p{N}_-])[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*\.[\p{L}][\p{L}\p{N}-]{1,62}(?![\p{L}\p{N}_-])(?:[/?#]\S*)?/giu;
const EMAIL_RE = /[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+/g;
const MENTION_RE = /(^|[^\p{L}\p{N}_])@([A-Za-z0-9_]{3,})/gu;
const PHONE_RE = /(?:\+?\d[\d ().-]{7,}\d)/g;
const DATE_RE = /^\d{4}-\d{2}-\d{2}/;

/** Text an agent wrote, with links, email addresses and phone numbers taken out, whitespace folded, cut to `max`. */
export function cleanAgentText(raw: unknown, max: number): string {
  const s = String(raw ?? "")
    .replace(EMAIL_RE, "[address]")
    .replace(URL_RE, "[link]")
    .replace(DOMAIN_RE, "[link]")
    .replace(MENTION_RE, "$1[name]")
    .replace(PHONE_RE, (m) => (m.replace(/\D/g, "").length >= 9 && !DATE_RE.test(m.trim()) ? "[number]" : m))
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return s.length > max ? `${s.slice(0, Math.max(0, max - 1)).trimEnd()}…` : s;
}

/** The fields of an approval's preview that hold an agent's own words, in the order they are shown. */
const DRAFT_FIELDS: readonly [string, string | null][] = [["subject", "Subject"], ["caption", null], ["body", null], ["text", null], ["description", null], ["note", "Note"]];

/** The draft's words from an approval's preview (known text fields only), cleaned; empty when there are none. */
export function draftOf(preview: unknown, max: number = CHANNEL_CAPS.agentText): string {
  const p = preview && typeof preview === "object" && !Array.isArray(preview) ? (preview as Record<string, unknown>) : {};
  const parts = DRAFT_FIELDS.filter(([k]) => typeof p[k] === "string" && (p[k] as string).trim()).map(([k, label]) => (label ? `${label}: ${String(p[k]).trim()}` : String(p[k]).trim()));
  return cleanAgentText(parts.join("\n"), max);
}

// --- Cards and messages ---------------------------------------------------------------------------------------

/** One card as a channel sees it: words from the card's own row, worked out in code. */
export interface ChannelCard {
  /** "approval:<id>" or "question:<id>", what channel_sends keeps. */
  key: string;
  kind: "approve" | "answer";
  /** The agent's name. */
  who: string;
  dept: string | null;
  /** The gateway action type, for an approval. */
  tool?: string | null;
  /** The card's title (an approval) or question: an agent's words. */
  title: string;
  /** The draft's words (an approval), from draftOf. */
  draft?: string;
  /** A question's options and the one it takes if nobody answers: an agent's words. */
  options?: string[];
  takes?: string | null;
  createdAt: number;
  expiresAt: number | null;
  /** The Inbox address that opens this card, a path on this site. */
  open: string;
}

export const cardKey = (source: "approval" | "question", id: string) => `${source}:${id}`;

/** "in 71 h", "in 25 min", or "soon", worked out in code. */
export function leftWords(expiresAt: number | null, now: number): string | null {
  if (expiresAt == null || !Number.isFinite(expiresAt)) return null;
  const ms = expiresAt - now;
  if (ms <= 0) return "soon";
  const h = Math.floor(ms / 36e5);
  return h >= 1 ? `in ${h} h` : `in ${Math.max(1, Math.floor(ms / 6e4))} min`;
}

/** The text of one card's message: a heading line, the agent's words labelled as theirs, and when it expires. */
export function cardText(c: ChannelCard, now: number, taps = false): string {
  const head = `${c.kind === "approve" ? "TO APPROVE" : "QUESTION"}${c.dept ? ` · ${cleanAgentText(c.dept, 40)}` : ""}`;
  const who = cleanAgentText(c.who, 40) || "An agent";
  const left = leftWords(c.expiresAt, now);
  const lines: string[] = [head];
  if (c.kind === "approve") {
    lines.push(`${who} wants to make a change: ${kindName(c.tool)}`, "", `${who} wrote:`, cleanAgentText(c.title, 200));
    if (c.draft) lines.push("", c.draft);
    const how = taps ? "Tap Approve or Not now, or open it in OPERATOR to look closer." : "Open it in OPERATOR to decide.";
    lines.push("", left ? `Expires ${left}. ${how}` : how);
  } else {
    lines.push(`${who} asks:`, cleanAgentText(c.title, 200));
    const opts = (c.options ?? []).map((o) => cleanAgentText(o, 40)).filter(Boolean);
    if (opts.length) lines.push("", ...opts.map((o) => `· ${o}`));
    const takes = c.takes ? cleanAgentText(c.takes, 40) : "";
    lines.push("", takes && left ? `If nobody answers: ${takes}, ${left}.` : taps ? "Tap an answer, or open it in OPERATOR." : "Open it in OPERATOR to answer.");
  }
  return lines.join("\n").slice(0, CHANNEL_CAPS.messageMax);
}

/** Several new cards in one message: counted, the first few named, oldest first. */
export function bundleText(cards: readonly ChannelCard[], quietEnded: boolean): string {
  const n = cards.length;
  const approve = cards.filter((c) => c.kind === "approve").length, answer = n - approve;
  const what = [approve ? `${approve} to approve` : null, answer ? `${answer} ${answer === 1 ? "question" : "questions"}` : null].filter(Boolean).join(" and ");
  const lines = [`${n} new cards came in: ${what}.`];
  if (quietEnded) lines.push("They waited for your quiet hours to end.");
  lines.push("");
  for (const c of cards.slice(0, CHANNEL_CAPS.bundleList)) lines.push(`· ${cleanAgentText(c.who, 40) || "An agent"}: ${cleanAgentText(c.title, 80)}`);
  if (n > CHANNEL_CAPS.bundleList) lines.push(`· and ${n - CHANNEL_CAPS.bundleList} more`);
  return lines.join("\n").slice(0, CHANNEL_CAPS.messageMax);
}

/** A button under a message: a link back to this site, or a tap that comes back to the hook (slice 2). */
export type TgButton = { label: string; url: string } | { label: string; data: string };
export interface ChannelMessage { text: string; buttons: TgButton[][] }

/**
 * The one message a member gets this round: the card itself when there is one, else a bundle that opens the Inbox.
 * A link button goes to this site only, and only over https (Telegram refuses other buttons). `taps` are the decide
 * buttons code minted for a one-card message (tapsFor), above its Open button; a bundle never has any.
 */
export function messageFor(cards: readonly ChannelCard[], base: string | null | undefined, now: number, quietEnded = false, taps: readonly TgButton[] = []): ChannelMessage | null {
  if (!cards.length) return null;
  const site = siteBase(base);
  if (cards.length === 1) {
    const c = cards[0];
    const open: TgButton[] = site && safePath(c.open) ? [{ label: "Open in OPERATOR", url: `${site}${c.open}` }] : [];
    const tapRows: TgButton[][] = c.kind === "approve" ? (taps.length ? [taps.slice(0, 2)] : []) : taps.map((t) => [t]);
    return { text: cardText(c, now, taps.length > 0), buttons: [...tapRows, ...(open.length ? [open] : [])] };
  }
  return { text: bundleText(cards, quietEnded), buttons: site ? [[{ label: "Open the Inbox", url: `${site}/inbox` }]] : [] };
}

/** The site's address for buttons: an https origin with no path, or null. */
export function siteBase(base: string | null | undefined): string | null {
  try {
    const u = new URL(String(base ?? ""));
    return u.protocol === "https:" && !u.username && !u.password ? u.origin : null;
  } catch { return null; }
}
const safePath = (p: string) => p.startsWith("/") && !p.startsWith("//") && !p.includes("\\");

/** The Inbox address for a card (dashboard/inbox-rules.ts card ids: ap_ and qu_). */
export const openPath = (source: "approval" | "question", id: string) => `/inbox?open=${encodeURIComponent(`${source === "approval" ? "ap" : "qu"}_${id}`)}`;

/**
 * Which of a member's cards go out this round: the kinds they want, made after they linked and in the last day, not
 * sent before; oldest first.
 */
export function pickCards(cards: readonly ChannelCard[], o: { wants: Wants; linkedAt: number; sent: ReadonlySet<string>; now: number }): ChannelCard[] {
  const floor = Math.max(o.linkedAt, o.now - CHANNEL_CAPS.lookbackHours * 36e5);
  return cards
    .filter((c) => (c.kind === "approve" ? o.wants.approve : o.wants.answer) && c.createdAt >= floor && !o.sent.has(c.key))
    .sort((a, b) => a.createdAt - b.createdAt);
}

/** Whether a member may get one more message: under the day's cap. */
export const underDailyCap = (messagesToday: number) => messagesToday < CHANNEL_CAPS.perDay;

/** A row of channel_sends as the scheduler reads it: what went to one member in the last day. */
export interface SendRow { cardKey: string; messageId: string | null; sentAt: number }
const isTest = (key: string) => key.startsWith("test:");

/**
 * What one linked member gets this round, worked out in code: nothing for a viewer, in quiet hours, past the day's
 * cap or within 14 minutes of their last card message (a test doesn't hold cards back, but counts toward the cap);
 * else the cards they want that weren't sent, and whether some waited for quiet hours to end.
 */
export function planSend(o: {
  approver: boolean; wants: Wants; linkedAt: number; quietFrom: number; quietTo: number; tz: string; now: number;
  sends: readonly SendRow[]; cards: readonly ChannelCard[];
}): { cards: ChannelCard[]; quietEnded: boolean; why?: "viewer" | "quiet" | "cap" | "gap" | "none" } {
  if (!o.approver) return { cards: [], quietEnded: false, why: "viewer" };
  if (inQuiet(localHour(o.now, o.tz), o.quietFrom, o.quietTo)) return { cards: [], quietEnded: false, why: "quiet" };
  const messages = new Set(o.sends.filter((s) => s.messageId != null).map((s) => s.messageId)).size;
  if (!underDailyCap(messages)) return { cards: [], quietEnded: false, why: "cap" };
  const last = o.sends.filter((s) => !isTest(s.cardKey)).reduce((m, s) => Math.max(m, s.sentAt || 0), 0);
  if (o.now - last < CHANNEL_CAPS.gapMinutes * 6e4) return { cards: [], quietEnded: false, why: "gap" };
  const cards = pickCards(o.cards, { wants: o.wants, linkedAt: o.linkedAt, sent: new Set(o.sends.map((s) => s.cardKey)), now: o.now });
  if (!cards.length) return { cards, quietEnded: false, why: "none" };
  return { cards, quietEnded: cards.some((c) => inQuiet(localHour(c.createdAt, o.tz), o.quietFrom, o.quietTo)) };
}

// --- Linking ---------------------------------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CODE_RE = /^[A-Za-z0-9_-]{24}$/;

/**
 * What the t.me link carries to the bot's Start: the business's id (no dashes) and the one-time code, 56 characters
 * of letters, digits, _ and - (Telegram allows 64). The code alone links nothing: only its hash is kept, once, 10 minutes.
 */
export function startPayload(orgId: string, code: string): string {
  if (!UUID.test(orgId) || !CODE_RE.test(code)) throw new Error("Bad link");
  return `${orgId.replace(/-/g, "")}${code}`;
}

/** The business and code from a "/start <payload>" message, or null. */
export function readStart(text: string): { org: string; code: string } | null {
  const m = /^\/start(?:@[A-Za-z0-9_]{1,64})?\s+([0-9a-f]{32})([A-Za-z0-9_-]{24})\s*$/.exec(text.trim());
  if (!m) return null;
  const h = m[1];
  return { org: `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`, code: m[2] };
}

/** The t.me address that opens the bot with the payload. */
export function linkUrl(bot: string, payload: string): string | null {
  const name = bot.replace(/^@/, "");
  return /^[A-Za-z0-9_]{5,64}$/.test(name) ? `https://t.me/${name}?start=${payload}` : null;
}

/** A link code's expiry check. */
export const codeLive = (expiresAt: number, usedAt: number | null, now: number) => usedAt == null && now < expiresAt;

// --- Telegram's side -------------------------------------------------------------------------------------------

/** Telegram's secret header against ours, in constant time; false when ours isn't set. */
export function secretOk(got: string | null | undefined, want: string | null | undefined): boolean {
  // a weak secret counts as none: a guessable one would let anyone send the hook a /start or /stop for any chat
  if (!want || !got || !secretShapeOk(want)) return false;
  const a = createHash("sha256").update(got).digest(), b = createHash("sha256").update(want).digest();
  return timingSafeEqual(a, b);
}

/** A webhook secret Telegram accepts: 1 to 256 letters, digits, _ and -. */
export const secretShapeOk = (s: string | null | undefined) => !!s && /^[A-Za-z0-9_-]{16,256}$/.test(s);

export type Command = "start" | "stop" | "help" | "text";

export interface ChatMessage { chatId: string; text: string; handle: string | null; command: Command }

/**
 * The named fields of a Telegram update: a text message in a private chat. Groups, channels, edits, files and
 * button presses (readTapUpdate) are left out, and nothing else of the update is kept.
 */
export function readUpdate(raw: unknown): ChatMessage | { ignore: string } {
  const u = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  const m = u?.message && typeof u.message === "object" ? (u.message as Record<string, unknown>) : null;
  if (!m) return { ignore: "not a message" };
  const chat = m.chat && typeof m.chat === "object" ? (m.chat as Record<string, unknown>) : null;
  if (!chat || chat.type !== "private") return { ignore: "not a private chat" };
  if (typeof chat.id !== "number" || !Number.isSafeInteger(chat.id)) return { ignore: "no chat" };
  if (typeof m.text !== "string" || !m.text.trim()) return { ignore: "no text" };
  const text = m.text.slice(0, 4096);
  const from = m.from && typeof m.from === "object" ? (m.from as Record<string, unknown>) : null;
  const handle = typeof from?.username === "string" && /^[A-Za-z0-9_]{1,64}$/.test(from.username) ? from.username : null;
  return { chatId: String(chat.id), text, handle, command: commandOf(text) };
}

export function commandOf(text: string): Command {
  const t = text.trim().toLowerCase();
  if (/^\/start(@\w+)?(\s|$)/.test(t)) return "start";
  if (/^\/stop(@\w+)?$/.test(t)) return "stop";
  if (/^\/help(@\w+)?$/.test(t)) return "help";
  return "text";
}

/** The bot's own replies, written by code. */
export const BOT_WORDS = {
  linked: (business: string) => `Linked to ${cleanAgentText(business, 60) || "your business"}. New cards to approve and questions from your agents will come here. To decide one, open it in OPERATOR.\n\nSend /stop to unlink.`,
  badCode: "That link didn’t work. It works once, for 10 minutes. Open Settings › Channels in OPERATOR and press Connect Telegram again.",
  taken: "This chat is already linked to someone else in that business. Each person links their own chat.",
  stopFailed: "Couldn’t unlink right now. Try /stop again in a minute, or press Unlink on Settings › Channels.",
  stopped: "Unlinked. Nothing more comes to this chat. You can link again from Settings › Channels.",
  help: "This chat gets your cards from OPERATOR. Open a card to decide it there. Send /stop to unlink.",
  notLinked: "This chat isn’t linked to OPERATOR. Open Settings › Channels and press Connect Telegram.",
  // typing is never an approval (decision 8); talking to your team from here comes in slice 3
  text: "Typing doesn’t approve or answer anything. Open the card in OPERATOR to decide it.",
  test: (business: string) => `Test from ${cleanAgentText(business, 60) || "OPERATOR"}. Your cards will look like this.`,
} as const;

// --- Deciding from a chat (slice 2, decided 2026-12-11) -------------------------------------------------------------

/** What one tap does: approve or Not now on an approval, or one option of a question. */
export type TapAct = "approve" | "not_now" | "answer";
export const TAP_ACTS: readonly TapAct[] = ["approve", "not_now", "answer"];
export const isTapAct = (v: unknown): v is TapAct => (TAP_ACTS as readonly unknown[]).includes(v);
export interface TapPlan { label: string; act: TapAct; choice: number | null }

/**
 * The decide buttons a card gets, in code: Approve and Not now only for an approval of a kind the Inbox approves all at
 * once (canFold: never money, first emails, stock, shipping, discounts, refunds or anything the gateway doesn't know);
 * one button per option on a question (its index in the question's own list). Anything else only opens OPERATOR.
 */
export function tapsFor(c: ChannelCard): TapPlan[] {
  if (c.kind === "approve") return canFold(c.tool ?? undefined) ? [{ label: "Approve", act: "approve", choice: null }, { label: "Not now", act: "not_now", choice: null }] : [];
  const opts = c.options ?? [];
  if (opts.length < 2 || opts.length > 5) return [];
  return opts.flatMap((o, i) => { const label = cleanAgentText(o, 40); return label ? [{ label, act: "answer" as const, choice: i }] : []; });
}

const TAP_TOKEN = /^[A-Za-z0-9_-]{22}$/;
/** A tap's callback data: "t", the business's id (no dashes) and the one-use token, 55 characters (Telegram allows 64). */
export function tapData(orgId: string, token: string): string {
  if (!UUID.test(orgId) || !TAP_TOKEN.test(token)) throw new Error("Bad tap");
  return `t${orgId.replace(/-/g, "")}${token}`;
}
export function readTapData(data: string): { org: string; token: string } | null {
  const m = /^t([0-9a-f]{32})([A-Za-z0-9_-]{22})$/.exec(data);
  if (!m) return null;
  const h = m[1];
  return { org: `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`, token: m[2] };
}
/** A tap token is good once, for 24 hours, and only for the member it was made for. */
export const TAP_HOURS = 24;
export const tapLive = (expiresAt: number, usedAt: number | null, now: number) => usedAt == null && now < expiresAt;

export interface TapUpdate { callbackId: string; chatId: string; messageId: number; data: string }
/**
 * The named fields of a button press: only in a private chat, pressed by that chat's own person (in a private chat the
 * chat's id is the person's id), on a message with an id. Nothing else of the update is kept.
 */
export function readTapUpdate(raw: unknown): TapUpdate | null {
  const u = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  const q = u?.callback_query && typeof u.callback_query === "object" ? (u.callback_query as Record<string, unknown>) : null;
  if (!q || typeof q.id !== "string" || !q.id || q.id.length > 100 || typeof q.data !== "string") return null;
  const m = q.message && typeof q.message === "object" ? (q.message as Record<string, unknown>) : null;
  const chat = m?.chat && typeof m.chat === "object" ? (m.chat as Record<string, unknown>) : null;
  const from = q.from && typeof q.from === "object" ? (q.from as Record<string, unknown>) : null;
  if (!m || !chat || chat.type !== "private" || typeof chat.id !== "number" || !Number.isSafeInteger(chat.id)) return null;
  if (!from || from.id !== chat.id) return null;
  if (typeof m.message_id !== "number" || !Number.isSafeInteger(m.message_id)) return null;
  return { callbackId: q.id, chatId: String(chat.id), messageId: m.message_id, data: q.data.slice(0, 64) };
}

/** A sent row the scheduler may edit: one card's own message, or part of a bundle (which only opens the Inbox). */
export interface SentRow { memberId: string; cardKey: string; messageId: string; bundle: boolean }
/**
 * Which sent rows are a card's own message: not a test, not marked a bundle, and the only row with its message id (a
 * row from before the bundle mark, or one whose bundle mates were cut off by a limit, can only be told by the mark).
 */
export function splitSends(rows: readonly SentRow[]): { single: SentRow[]; bundled: SentRow[] } {
  const n = new Map<string, number>();
  for (const r of rows) n.set(`${r.memberId}:${r.messageId}`, (n.get(`${r.memberId}:${r.messageId}`) ?? 0) + 1);
  const single: SentRow[] = [], bundled: SentRow[] = [];
  for (const r of rows) {
    if (r.cardKey.startsWith("test:")) continue;
    (r.bundle || (n.get(`${r.memberId}:${r.messageId}`) ?? 0) > 1 ? bundled : single).push(r);
  }
  return { single, bundled };
}

/** How a card ended, as the edited message says it. */
export interface Outcome {
  state: "approved" | "rejected" | "not_now" | "expired" | "answered" | "defaulted" | "sent_back" | "gone";
  /** The option picked or taken, for a question (an agent's words). */
  choice?: string | null;
  byYou: boolean;
  at: number | null;
}

/** "2:14 PM" in the business's time zone, worked out in code. */
export function clockWords(at: number, tz: string): string {
  try { return new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(at)); }
  catch { return new Date(at).toISOString().slice(11, 16); }
}

/** The outcome line a decided card's message changes to, wherever it was decided; no email address, only "you" or not. */
export function outcomeLine(o: Outcome, tz: string): string {
  const by = o.byYou ? " by you" : " by another approver";
  const at = o.at != null && Number.isFinite(o.at) ? ` at ${clockWords(o.at, tz)}` : "";
  const pick = o.choice ? cleanAgentText(o.choice, 40) : "";
  switch (o.state) {
    case "approved": return `✓ Approved${by}${at}.`;
    case "rejected": return `✗ Rejected${by}${at}.`;
    case "not_now": return `Not now${by.replace(" by", ", by")}${at}.`;
    case "answered": return `✓ Answered${pick ? ` “${pick}”` : ""}${by}${at}.`;
    case "defaulted": return `Nobody answered, so it took${pick ? ` “${pick}”` : " its default"}.`;
    case "sent_back": return `↩ Sent back for a revision${by}${at}. The new version comes as its own card.`;
    case "expired": return "This card expired.";
    default: return "This card isn’t waiting any more.";
  }
}

/** The edited message: the outcome first, then the card's own heading and the agent's words, no buttons. */
export function closedText(c: Pick<ChannelCard, "kind" | "who" | "title">, o: Outcome, tz: string): string {
  const who = cleanAgentText(c.who, 40) || "An agent";
  return [outcomeLine(o, tz), "", `${c.kind === "approve" ? "TO APPROVE" : "QUESTION"} · ${who} wrote:`, cleanAgentText(c.title, 200)].join("\n").slice(0, CHANNEL_CAPS.messageMax);
}

/** How an approval row ended, from its own status and who decided it. */
export function approvalOutcome(r: { status: string; reject_kind?: string | null; decided_by?: string | null; decided_at?: string | null; owner_note?: string | null }, viewer: string): Outcome | null {
  if (r.status === "pending") return null;
  const byYou = !!r.decided_by && r.decided_by.toLowerCase() === viewer.toLowerCase();
  const at = r.decided_at ? Date.parse(r.decided_at) : null;
  const state: Outcome["state"] = r.status === "approved" || r.status === "edited" ? "approved" : r.status === "expired" ? "expired"
    : r.status === "rejected" ? (r.reject_kind === "not_now" ? "not_now" : "rejected")
    // an approver's send-back carries their note (approval cards slice 2); a lead's send-back keeps the plain words
    : r.status === "sent_back" && r.owner_note ? "sent_back" : "gone";
  return { state, byYou, at: Number.isFinite(at) ? at : null };
}

/** How a question ended, from its own state, pick and who answered. */
export function questionOutcome(r: { state: string; choice?: number | null; options?: unknown; answered_by?: string | null; ended_at?: string | null }, viewer: string): Outcome | null {
  if (r.state === "open") return null;
  const opts = Array.isArray(r.options) ? r.options.map((o) => String(o ?? "")) : [];
  const choice = typeof r.choice === "number" ? opts[r.choice] ?? null : null;
  const at = r.ended_at ? Date.parse(r.ended_at) : null;
  const byYou = !!r.answered_by && r.answered_by.toLowerCase() === viewer.toLowerCase();
  const state: Outcome["state"] = r.state === "answered" ? "answered" : r.state === "expired" ? "defaulted" : "gone";
  return { state, choice, byYou, at: Number.isFinite(at) ? at : null };
}

/** The bot's short answers to a tap (Telegram shows them for a moment over the chat). */
export const TAP_WORDS = {
  expired: "That button has expired or was used. Open the card in OPERATOR.",
  notYours: "This chat isn’t linked to that card’s approver. Open OPERATOR to decide it.",
  role: "Only an approver can decide cards.",
  runsOff: "Real runs are switched off on this OPERATOR. Open it in OPERATOR.",
  needsLook: "This kind of card needs its own look. Open it in OPERATOR.",
  withLead: "This one is still with its lead. Open it in OPERATOR.",
  busy: "Couldn’t do that right now. Open it in OPERATOR.",
} as const;
