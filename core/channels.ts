import "server-only";
// Channels (docs/channels.md, slice 1, decided 2026-12-11): a member's own Telegram chat gets their new Approve and
// Answer cards, each with an Open in OPERATOR button. Linking is a one-time code (only its hash is kept, 10 minutes)
// carried by a t.me link to the bot's Start. Every read and write goes through db(), so it is the current business's
// rows only; the hook runs as the business the link names (withOrg), and /stop finds a chat's links through
// member_for_chat(), which returns ids only.
//
// Nothing here decides a card, sends anything outside the business, or lets a message pick a recipient, URL, product
// or category: the only recipient is the chat the member linked to themselves, and the only link is back to OPERATOR.
import { createHash, randomBytes } from "node:crypto";
import { db, membersForChat } from "@/core/db";
import { env } from "@/core/env";
import { loadBusiness } from "@/core/business";
import { loadOrg, agentNames } from "@/core/org";
import { deptOf } from "@/core/org-rules";
import { atLeast, isRole } from "@/core/roles";
import { withOrg } from "@/core/tenancy";
import { orgTz } from "@/core/tz";
import {
  BOT_WORDS, CHANNEL_CAPS, DEFAULT_QUIET, cardKey, codeLive, draftOf, inQuiet, isHour, linkUrl, localHour, messageFor, openPath,
  pickCards, readWants, startPayload, underDailyCap, type ChannelCard, type ChannelKind, type WantKey, type Wants,
} from "@/core/channel-rules";
import { hasTelegram, sendMessage, TelegramError } from "@/integrations/telegram";

export const CHANNELS_MISSING = "Channels aren’t set up yet: apply the migration 20270216090000_channels.sql.";
const missing = (m: string) => (/member_channels|channel_codes|channel_sends|schema cache|does not exist/.test(m) ? CHANNELS_MISSING : m);
const KIND: ChannelKind = "telegram";
const hash = (code: string) => createHash("sha256").update(code).digest("hex");
const DAY = 864e5;

export interface ChannelLink { handle: string | null; wants: Wants; quietFrom: number; quietTo: number; linkedAt: string }
export interface ChannelState {
  /** The app has a bot (TELEGRAM_BOT_TOKEN and TELEGRAM_BOT_USERNAME). */
  ready: boolean;
  /** Why the page can't link yet, in an owner's words, or null. */
  problem: string | null;
  link: ChannelLink | null;
  sentToday: number;
}

const linkOf = (r: Record<string, unknown>): ChannelLink => ({
  handle: typeof r.handle === "string" && r.handle ? r.handle : null,
  wants: readWants(r.wants),
  quietFrom: isHour(r.quiet_from) ? r.quiet_from : DEFAULT_QUIET.from,
  quietTo: isHour(r.quiet_to) ? r.quiet_to : DEFAULT_QUIET.to,
  linkedAt: String(r.linked_at),
});

/** Messages a member got in the last 24 hours (one message can carry several cards). */
async function sentSince(memberId: string, now: number): Promise<{ count: number }> {
  const { data, error } = await db().from("channel_sends").select("message_id").eq("member_id", memberId).eq("kind", KIND)
    .gte("sent_at", new Date(now - DAY).toISOString()).limit(500);
  if (error) throw new Error(missing(error.message));
  const ids = new Set((data ?? []).map((r) => String(r.message_id)));
  return { count: ids.size };
}

/** What Settings › Channels shows a member: their own link only. */
export async function channelState(memberId: string, now = Date.now()): Promise<ChannelState> {
  const ready = hasTelegram();
  const { data, error } = await db().from("member_channels").select("handle, wants, quiet_from, quiet_to, linked_at").eq("member_id", memberId).eq("kind", KIND).maybeSingle();
  if (error) return { ready, problem: missing(error.message), link: null, sentToday: 0 };
  const sent = data ? await sentSince(memberId, now).catch(() => ({ count: 0 })) : { count: 0 };
  return {
    ready,
    problem: ready ? null : "Telegram isn’t set up on this OPERATOR yet (TELEGRAM_BOT_TOKEN and TELEGRAM_BOT_USERNAME).",
    link: data ? linkOf(data as Record<string, unknown>) : null,
    sentToday: sent.count,
  };
}

/** A one-time link to the bot for this member: the code's hash is kept for 10 minutes, at most 5 an hour. */
export async function startLink(memberId: string, org: string, now = Date.now()): Promise<{ url: string; expiresAt: string }> {
  if (!hasTelegram() || !env.telegramBot) throw new Error("Telegram isn’t set up on this OPERATOR yet.");
  const recent = await db().from("channel_codes").select("code_hash", { count: "exact", head: true }).eq("member_id", memberId)
    .gte("created_at", new Date(now - 36e5).toISOString());
  if (recent.error) throw new Error(missing(recent.error.message));
  if ((recent.count ?? 0) >= CHANNEL_CAPS.codesPerHour) throw new Error("Too many tries this hour. Wait a little and press Connect again.");
  const code = randomBytes(18).toString("base64url");
  const url = linkUrl(env.telegramBot, startPayload(org, code));
  if (!url) throw new Error("TELEGRAM_BOT_USERNAME isn’t a bot username.");
  const expiresAt = new Date(now + CHANNEL_CAPS.codeMinutes * 6e4).toISOString();
  const { error } = await db().from("channel_codes").insert({ code_hash: hash(code), member_id: memberId, kind: KIND, expires_at: expiresAt });
  if (error) throw new Error(missing(error.message));
  return { url, expiresAt };
}

/**
 * The bot's Start with a code, run as the business the link named (withOrg in the hook). The code is used once:
 * marked used only while still unused, then the chat is linked to the member who made it.
 */
export async function linkFromStart(code: string, chatId: string, handle: string | null, now = Date.now()): Promise<"linked" | "bad" | "taken"> {
  const h = hash(code);
  const found = await db().from("channel_codes").select("member_id, expires_at, used_at").eq("code_hash", h).eq("kind", KIND).maybeSingle();
  if (found.error || !found.data) return "bad";
  if (!codeLive(Date.parse(String(found.data.expires_at)), found.data.used_at ? Date.parse(String(found.data.used_at)) : null, now)) return "bad";
  const used = await db().from("channel_codes").update({ used_at: new Date(now).toISOString() }).eq("code_hash", h).is("used_at", null).select("member_id");
  if (used.error || !used.data?.length) return "bad";
  const memberId = String(found.data.member_id);
  const member = await db().from("members").select("id, role").eq("id", memberId).maybeSingle();
  if (member.error || !member.data || !isRole(member.data.role) || !atLeast(member.data.role, "approver")) return "bad";
  const other = await db().from("member_channels").select("member_id").eq("kind", KIND).eq("chat_id", chatId).neq("member_id", memberId).limit(1);
  if (other.error) return "bad";
  if (other.data?.length) return "taken";
  const { error } = await db().from("member_channels").upsert(
    { member_id: memberId, kind: KIND, chat_id: chatId, handle, linked_at: new Date(now).toISOString() },
    { onConflict: "member_id,kind" },
  );
  if (error) { console.error("[channels] link", missing(error.message)); return "bad"; }
  return "linked";
}

/** The business's name for the bot's replies. */
export const businessName = async () => (await loadBusiness().catch(() => null))?.name ?? "";

/** A member unlinks their own chat. Their cards stay in the Inbox. */
export async function unlink(memberId: string): Promise<void> {
  const { error } = await db().from("member_channels").delete().eq("member_id", memberId).eq("kind", KIND);
  if (error) throw new Error(missing(error.message));
}

/** /stop in Telegram: the chat is unlinked from every member and business it was linked to. */
export async function unlinkChat(chatId: string): Promise<number> {
  const links = await membersForChat(KIND, chatId);
  for (const l of links) {
    await withOrg(l.org, async () => {
      const { error } = await db().from("member_channels").delete().eq("member_id", l.member).eq("kind", KIND).eq("chat_id", chatId);
      if (error) console.error("[channels] stop", error.message);
    });
  }
  return links.length;
}

export async function setWant(memberId: string, key: WantKey, on: boolean): Promise<void> {
  const cur = await db().from("member_channels").select("wants").eq("member_id", memberId).eq("kind", KIND).maybeSingle();
  if (cur.error) throw new Error(missing(cur.error.message));
  if (!cur.data) throw new Error("Link Telegram first.");
  const { error } = await db().from("member_channels").update({ wants: { ...readWants(cur.data.wants), [key]: on } }).eq("member_id", memberId).eq("kind", KIND);
  if (error) throw new Error(missing(error.message));
}

export async function setQuiet(memberId: string, from: number, to: number): Promise<void> {
  if (!isHour(from) || !isHour(to)) throw new Error("Pick an hour.");
  const { error } = await db().from("member_channels").update({ quiet_from: from, quiet_to: to }).eq("member_id", memberId).eq("kind", KIND);
  if (error) throw new Error(missing(error.message));
}

/** Sends the member's own chat a test message (it counts toward the day's 20). */
export async function sendTest(memberId: string, now = Date.now()): Promise<string | null> {
  const row = await db().from("member_channels").select("chat_id, handle").eq("member_id", memberId).eq("kind", KIND).maybeSingle();
  if (row.error) throw new Error(missing(row.error.message));
  if (!row.data) throw new Error("Link Telegram first.");
  if (!underDailyCap((await sentSince(memberId, now)).count)) throw new Error(`That’s ${CHANNEL_CAPS.perDay} messages today. Try again tomorrow.`);
  const id = await sendOrForget(memberId, String(row.data.chat_id), BOT_WORDS.test(await businessName()), null);
  await db().from("channel_sends").insert({ member_id: memberId, kind: KIND, card_key: `test:${now}`, message_id: id, sent_at: new Date(now).toISOString() });
  return row.data.handle ? String(row.data.handle) : null;
}

/** Sends one message; a chat that blocked the bot or is gone is unlinked. */
async function sendOrForget(memberId: string, chatId: string, text: string, button: { label: string; url: string } | null): Promise<number> {
  try { return await sendMessage(chatId, text, button); } catch (e) {
    if (e instanceof TelegramError && e.gone) {
      await db().from("member_channels").delete().eq("member_id", memberId).eq("kind", KIND).eq("chat_id", chatId);
      throw new Error("Telegram says that chat is gone, so it’s unlinked. Connect again from Settings › Channels.");
    }
    throw e;
  }
}

/** The business's waiting Approve and Answer cards made in the last day, in the words a channel shows. */
async function recentCards(now: number): Promise<ChannelCard[]> {
  const since = new Date(now - CHANNEL_CAPS.lookbackHours * 36e5).toISOString();
  const [ap, qu, pol, deps] = await Promise.all([
    db().from("approvals").select("id, agent_id, title, preview, department_id, review_status, created_at, agent_actions(tool)").eq("status", "pending").gte("created_at", since).order("created_at").limit(100),
    db().from("questions").select("id, agent_id, question, options, default_choice, expires_at, created_at").eq("state", "open").gte("created_at", since).order("created_at").limit(60),
    db().from("policies").select("value_json").eq("key", "approval_expiry_hours").maybeSingle(),
    db().from("departments").select("id, name"),
  ]);
  if (ap.error) console.error("[channels] approvals", ap.error.message);
  const hours = Number(pol.data?.value_json) || 72;
  const deptName = new Map((deps.data ?? []).map((d) => [String(d.id), String(d.name)]));
  // drafts still with their lead aren't the approver's yet (the Inbox shows them as an FYI)
  const aps = (ap.data ?? []).filter((r) => r.review_status !== "waiting");
  const qus = qu.error ? [] : (qu.data ?? []);
  if (!aps.length && !qus.length) return [];
  const ids = [...new Set([...aps, ...qus].map((r) => String(r.agent_id)).filter(Boolean))];
  const [names, org] = await Promise.all([agentNames(ids).catch(() => ({} as Record<string, string>)), qus.length ? loadOrg().catch(() => null) : null]);
  const cards: ChannelCard[] = [];
  for (const r of aps) {
    const act = (Array.isArray(r.agent_actions) ? r.agent_actions[0] : r.agent_actions) as { tool?: string } | null;
    const created = Date.parse(String(r.created_at));
    cards.push({
      key: cardKey("approval", String(r.id)), kind: "approve", who: names[String(r.agent_id)] ?? "An agent", dept: r.department_id ? deptName.get(String(r.department_id)) ?? null : null,
      tool: act?.tool ?? null, title: String(r.title ?? ""), draft: draftOf(r.preview), createdAt: created, expiresAt: created + hours * 36e5, open: openPath("approval", String(r.id)),
    });
  }
  for (const q of qus) {
    const options = Array.isArray(q.options) ? q.options.map((o: unknown) => String(o ?? "")).filter(Boolean) : [];
    const d = org ? deptOf(org, String(q.agent_id)) : null;
    cards.push({
      key: cardKey("question", String(q.id)), kind: "answer", who: names[String(q.agent_id)] ?? "An agent", dept: d?.name ?? null, title: String(q.question ?? ""),
      options, takes: options[Number(q.default_choice)] ?? null, createdAt: Date.parse(String(q.created_at)), expiresAt: Date.parse(String(q.expires_at)), open: openPath("question", String(q.id)),
    });
  }
  return cards;
}

/**
 * The scheduler, every 15 minutes, as each business: each linked approver gets at most one message with their new
 * cards (the card itself, or a bundle that opens the Inbox), outside their quiet hours and under 20 a day. Nothing
 * happens without a bot, a link or a new card. Returns how many messages went out.
 */
export async function sendChannelCards(origin: string, now = Date.now()): Promise<number> {
  if (!hasTelegram()) return 0;
  const links = await db().from("member_channels").select("member_id, chat_id, wants, quiet_from, quiet_to, linked_at").eq("kind", KIND);
  if (links.error || !links.data?.length) return 0;
  const cards = await recentCards(now);
  if (!cards.length) return 0;
  const [members, sends, tz] = await Promise.all([
    db().from("members").select("id, role").in("id", links.data.map((l) => String(l.member_id))),
    db().from("channel_sends").select("member_id, card_key, message_id, sent_at").eq("kind", KIND).gte("sent_at", new Date(now - DAY).toISOString()).limit(5000),
    orgTz(),
  ]);
  if (members.error || sends.error) throw new Error(missing((members.error ?? sends.error)!.message));
  const approver = new Set((members.data ?? []).filter((m) => isRole(m.role) && atLeast(m.role, "approver")).map((m) => String(m.id)));
  const hour = localHour(now, tz);
  let sent = 0;
  for (const l of links.data) {
    const memberId = String(l.member_id);
    if (!approver.has(memberId)) continue;
    const link = linkOf(l as Record<string, unknown>);
    if (inQuiet(hour, link.quietFrom, link.quietTo)) continue;
    const mine = (sends.data ?? []).filter((s) => String(s.member_id) === memberId);
    const messages = new Set(mine.map((s) => String(s.message_id))).size;
    const last = mine.reduce((m, s) => Math.max(m, Date.parse(String(s.sent_at)) || 0), 0);
    // one message a round: a scheduler run started early (or by hand) doesn't send twice in 15 minutes
    if (!underDailyCap(messages) || now - last < CHANNEL_CAPS.gapMinutes * 6e4) continue;
    const picked = pickCards(cards, { wants: link.wants, linkedAt: Date.parse(link.linkedAt), sent: new Set(mine.map((s) => String(s.card_key))), now });
    if (!picked.length) continue;
    const quietEnded = picked.some((c) => inQuiet(localHour(c.createdAt, tz), link.quietFrom, link.quietTo));
    const msg = messageFor(picked, origin, now, quietEnded);
    if (!msg) continue;
    try {
      const id = await sendOrForget(memberId, String(l.chat_id), msg.text, msg.button);
      const at = new Date(now).toISOString();
      const { error } = await db().from("channel_sends").insert(picked.map((c) => ({ member_id: memberId, kind: KIND, card_key: c.key, message_id: id, sent_at: at })));
      if (error) console.error("[channels] record", error.message);
      sent++;
    } catch (e) { console.error("[channels] send", e instanceof Error ? e.message : e); }
  }
  return sent;
}
