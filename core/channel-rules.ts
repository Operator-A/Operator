// Channels (docs/channels.md, slice 1, decided 2026-12-11): a member links a Telegram chat to themselves in one business,
// and OPERATOR sends that chat their own new Approve and Answer cards with an Open in OPERATOR button. Pure: no
// database, no env, no network, so `npm run check:channels` can test every rule here.
//
// The words a message carries are written by code. A card's title and draft are an agent's words: they are labelled
// as such, stripped of links, email addresses and phone numbers, and cut short. Nothing typed in Telegram is ever an
// approval, and nothing in a message picks a recipient, URL, product or category.
import { createHash, timingSafeEqual } from "node:crypto";
import { kindName } from "@/core/kind-labels";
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
  /** "approval:<id>", "question:<id>" or "step:<id>", what channel_sends keeps. */
  key: string;
  /** A step is a job's step waiting on a person (jobs slice 3): it goes to those who want questions. */
  kind: "approve" | "answer" | "step";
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

export type CardSource = "approval" | "question" | "step";
export const cardKey = (source: CardSource, id: string) => `${source}:${id}`;

/** "in 71 h", "in 25 min", or "soon", worked out in code. */
export function leftWords(expiresAt: number | null, now: number): string | null {
  if (expiresAt == null || !Number.isFinite(expiresAt)) return null;
  const ms = expiresAt - now;
  if (ms <= 0) return "soon";
  const h = Math.floor(ms / 36e5);
  return h >= 1 ? `in ${h} h` : `in ${Math.max(1, Math.floor(ms / 6e4))} min`;
}

/** The text of one card's message: a heading line, the agent's words labelled as theirs, and when it expires. */
export function cardText(c: ChannelCard, now: number): string {
  const head = `${c.kind === "approve" ? "TO APPROVE" : c.kind === "step" ? "YOUR STEP" : "QUESTION"}${c.dept ? ` · ${cleanAgentText(c.dept, 40)}` : ""}`;
  const who = cleanAgentText(c.who, 40) || "An agent";
  const left = leftWords(c.expiresAt, now);
  const lines: string[] = [head];
  if (c.kind === "approve") {
    lines.push(`${who} wants to make a change: ${kindName(c.tool)}`, "", `${who} wrote:`, cleanAgentText(c.title, 200));
    if (c.draft) lines.push("", c.draft);
    lines.push("", left ? `Expires ${left}. Open it in OPERATOR to decide.` : "Open it in OPERATOR to decide.");
  } else if (c.kind === "step") {
    // who is the job's title, title the step's: the owner's own words, still cleaned like an agent's
    lines.push(`The job ${who} is waiting on you:`, cleanAgentText(c.title, 200));
    if (c.draft) lines.push("", "A model wrote:", c.draft);
    // a pick's choices: typed into the map or an earlier step's words, cleaned like an agent's (decided 2026-12-15)
    const picks = (c.options ?? []).map((o) => cleanAgentText(o, 160)).filter(Boolean);
    if (picks.length) lines.push("", "Pick one:", ...picks.map((o) => `· ${o}`));
    lines.push("", "Open it in OPERATOR to go on.");
  } else {
    lines.push(`${who} asks:`, cleanAgentText(c.title, 200));
    const opts = (c.options ?? []).map((o) => cleanAgentText(o, 40)).filter(Boolean);
    if (opts.length) lines.push("", ...opts.map((o) => `· ${o}`));
    const takes = c.takes ? cleanAgentText(c.takes, 40) : "";
    lines.push("", takes && left ? `If nobody answers: ${takes}, ${left}.` : "Open it in OPERATOR to answer.");
  }
  return lines.join("\n").slice(0, CHANNEL_CAPS.messageMax);
}

/** Several new cards in one message: counted, the first few named, oldest first. */
export function bundleText(cards: readonly ChannelCard[], quietEnded: boolean): string {
  const n = cards.length;
  const approve = cards.filter((c) => c.kind === "approve").length, step = cards.filter((c) => c.kind === "step").length, answer = n - approve - step;
  const what = [approve ? `${approve} to approve` : null, answer ? `${answer} ${answer === 1 ? "question" : "questions"}` : null,
    step ? `${step} job ${step === 1 ? "step" : "steps"} for you` : null].filter(Boolean).join(" and ");
  const lines = [`${n} new cards came in: ${what}.`];
  if (quietEnded) lines.push("They waited for your quiet hours to end.");
  lines.push("");
  for (const c of cards.slice(0, CHANNEL_CAPS.bundleList)) lines.push(`· ${cleanAgentText(c.who, 40) || "An agent"}: ${cleanAgentText(c.title, 80)}`);
  if (n > CHANNEL_CAPS.bundleList) lines.push(`· and ${n - CHANNEL_CAPS.bundleList} more`);
  return lines.join("\n").slice(0, CHANNEL_CAPS.messageMax);
}

export interface ChannelMessage { text: string; button: { label: string; url: string } | null }

/**
 * The one message a member gets this round: the card itself when there is one, else a bundle that opens the Inbox.
 * The button is a link to this site only, and only over https (Telegram refuses other buttons).
 */
export function messageFor(cards: readonly ChannelCard[], base: string | null | undefined, now: number, quietEnded = false): ChannelMessage | null {
  if (!cards.length) return null;
  const site = siteBase(base);
  if (cards.length === 1) {
    const c = cards[0];
    return { text: cardText(c, now), button: site && safePath(c.open) ? { label: "Open in OPERATOR", url: `${site}${c.open}` } : null };
  }
  return { text: bundleText(cards, quietEnded), button: site ? { label: "Open the Inbox", url: `${site}/inbox` } : null };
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
export const openPath = (source: CardSource, id: string) => `/inbox?open=${encodeURIComponent(`${source === "approval" ? "ap" : source === "step" ? "js" : "qu"}_${id}`)}`;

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
 * button presses (slice 2) are ignored, and nothing else of the update is kept.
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
