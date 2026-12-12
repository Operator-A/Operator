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
import { audit } from "@/core/audit";
import { db, membersForChat } from "@/core/db";
import { env } from "@/core/env";
import { loadBusiness } from "@/core/business";
import { loadOrg, agentNames } from "@/core/org";
import { deptOf } from "@/core/org-rules";
import { atLeast, isRole } from "@/core/roles";
import { orgId, withOrg } from "@/core/tenancy";
import { orgTz } from "@/core/tz";
import {
  BOT_WORDS, CHANNEL_CAPS, DEFAULT_QUIET, TAP_HOURS, TAP_WORDS, approvalOutcome, cardKey, cleanAgentText, closedText, codeLive, splitSends, draftOf, isHour, isTapAct,
  linkUrl, messageFor, openPath, planSend, questionOutcome, readWants, startPayload, tapData, tapLive, tapsFor, underDailyCap,
  type ChannelCard, type ChannelKind, type Outcome, type SendRow, type TgButton, type WantKey, type Wants,
} from "@/core/channel-rules";
import { canFold } from "@/dashboard/inbox-rules";
import { controlsOn } from "@/core/controls";
import { answerCard, approveCard, rejectCard } from "@/core/decide";
import { answerTap, editMessage, hasTelegram, sendMessage, TelegramError } from "@/integrations/telegram";

export const CHANNELS_MISSING = "Channels aren’t set up yet: apply the migration 20270216090000_channels.sql.";
const missing = (m: string) => (/member_channels|channel_codes|channel_sends|channel_taps|closed_at|schema cache|does not exist/.test(m) ? CHANNELS_MISSING : m);
const KIND: ChannelKind = "telegram";
const hash = (code: string) => createHash("sha256").update(code).digest("hex");
const DAY = 864e5;
/** How long one business's round may spend sending. */
const SEND_BUDGET_MS = 15_000;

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
  const ids = new Set((data ?? []).filter((r) => r.message_id != null).map((r) => String(r.message_id)));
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
export async function linkFromStart(code: string, chatId: string, handle: string | null, now = Date.now()): Promise<{ res: "linked" | "bad" | "taken"; email?: string }> {
  const h = hash(code);
  const found = await db().from("channel_codes").select("member_id, expires_at, used_at").eq("code_hash", h).eq("kind", KIND).maybeSingle();
  if (found.error || !found.data) return { res: "bad" };
  if (!codeLive(Date.parse(String(found.data.expires_at)), found.data.used_at ? Date.parse(String(found.data.used_at)) : null, now)) return { res: "bad" };
  const memberId = String(found.data.member_id);
  // the checks that can be fixed come before the code is spent, so fixing them doesn't need a new code
  const [member, other] = await Promise.all([
    db().from("members").select("id, email, role").eq("id", memberId).maybeSingle(),
    db().from("member_channels").select("member_id").eq("kind", KIND).eq("chat_id", chatId).neq("member_id", memberId).limit(1),
  ]);
  if (member.error || !member.data || !isRole(member.data.role) || !atLeast(member.data.role, "approver")) return { res: "bad" };
  if (other.error) return { res: "bad" };
  if (other.data?.length) return { res: "taken" };
  // the one-time gate: spent only while still unused and live
  const used = await db().from("channel_codes").update({ used_at: new Date(now).toISOString() }).eq("code_hash", h).is("used_at", null)
    .gt("expires_at", new Date(now).toISOString()).select("member_id");
  if (used.error || !used.data?.length) return { res: "bad" };
  const { error } = await db().from("member_channels").upsert(
    { member_id: memberId, kind: KIND, chat_id: chatId, handle, linked_at: new Date(now).toISOString() },
    { onConflict: "member_id,kind" },
  );
  if (error) { console.error("[channels] link", missing(error.message)); return { res: "bad" }; }
  // who linked which chat, on Audit: a link code is a bearer token for 10 minutes
  await audit({ email: String(member.data.email) }, "channel_linked", "telegram", { handle, chat: `…${chatId.slice(-4)}` }).catch(() => {});
  return { res: "linked", email: String(member.data.email) };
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
  const id = await sendOrForget(memberId, String(row.data.chat_id), BOT_WORDS.test(await businessName()), []);
  const kept = await db().from("channel_sends").insert({ member_id: memberId, kind: KIND, card_key: `test:${now}`, message_id: id, sent_at: new Date(now).toISOString() });
  if (kept.error) console.error("[channels] record test", kept.error.message);
  return row.data.handle ? String(row.data.handle) : null;
}

/** Sends one message; a chat that blocked the bot or is gone is unlinked. */
async function sendOrForget(memberId: string, chatId: string, text: string, buttons: TgButton[][]): Promise<number> {
  try { return await sendMessage(chatId, text, buttons); } catch (e) {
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
    // drafts still with their lead aren't the approver's yet (the Inbox shows them as an FYI); newest first, so a busy day
    // never pushes new cards past the limit
    db().from("approvals").select("id, agent_id, title, preview, department_id, created_at, agent_actions(tool)").eq("status", "pending").gte("created_at", since)
      .or("review_status.is.null,review_status.neq.waiting").order("created_at", { ascending: false }).limit(100),
    db().from("questions").select("id, agent_id, question, options, default_choice, expires_at, created_at").eq("state", "open").gte("created_at", since).order("created_at", { ascending: false }).limit(60),
    db().from("policies").select("value_json").eq("key", "approval_expiry_hours").maybeSingle(),
    db().from("departments").select("id, name"),
  ]);
  if (ap.error) console.error("[channels] approvals", ap.error.message);
  const hours = Math.max(1, Number(pol.data?.value_json) || 72);
  const deptName = new Map((deps.data ?? []).map((d) => [String(d.id), String(d.name)]));
  const aps = ap.data ?? [];
  const qus = qu.error ? [] : (qu.data ?? []);
  if (!aps.length && !qus.length) return [];
  const ids = [...new Set([...aps, ...qus].map((r) => String(r.agent_id)).filter(Boolean))];
  const [named, org] = await Promise.all([agentNames(ids).catch(() => ({} as Record<string, string>)), qus.length ? loadOrg().catch(() => null) : null]);
  // agentNames falls back to the id; a message says "An agent" instead
  const names: Record<string, string> = Object.fromEntries(Object.entries(named).filter(([id, n]) => n && n !== id));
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
    // the question's own list, in its order: a button's choice is the index into it
    const options = Array.isArray(q.options) ? q.options.map((o: unknown) => String(o ?? "")) : [];
    const d = org ? deptOf(org, String(q.agent_id)) : null;
    cards.push({
      key: cardKey("question", String(q.id)), kind: "answer", who: names[String(q.agent_id)] ?? "An agent", dept: d?.name ?? null, title: String(q.question ?? ""),
      options, takes: options[Number(q.default_choice)] || null, createdAt: Date.parse(String(q.created_at)), expiresAt: Date.parse(String(q.expires_at)), open: openPath("question", String(q.id)),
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
  const ids = links.data.map((l) => String(l.member_id));
  const [cards, members, sends, tz] = await Promise.all([
    recentCards(now),
    db().from("members").select("id, role").in("id", ids),
    db().from("channel_sends").select("member_id, card_key, message_id, sent_at").eq("kind", KIND).in("member_id", ids)
      .gte("sent_at", new Date(now - DAY).toISOString()).order("sent_at", { ascending: false }).limit(5000),
    orgTz(),
  ]);
  if (!cards.length) return 0;
  if (members.error || sends.error) throw new Error(missing((members.error ?? sends.error)!.message));
  const approver = new Set((members.data ?? []).filter((m) => isRole(m.role) && atLeast(m.role, "approver")).map((m) => String(m.id)));
  const started = Date.now();
  let sent = 0;
  for (const l of links.data) {
    // a slow Telegram never holds up the scheduler's other work: a time budget for the round
    if (Date.now() - started > SEND_BUDGET_MS) break;
    const memberId = String(l.member_id);
    const link = linkOf(l as Record<string, unknown>);
    const mine: SendRow[] = (sends.data ?? []).filter((x) => String(x.member_id) === memberId)
      .map((x) => ({ cardKey: String(x.card_key), messageId: x.message_id == null ? null : String(x.message_id), sentAt: Date.parse(String(x.sent_at)) }));
    const plan = planSend({ approver: approver.has(memberId), wants: link.wants, linkedAt: Date.parse(link.linkedAt), quietFrom: link.quietFrom, quietTo: link.quietTo, tz, now, sends: mine, cards });
    if (!plan.cards.length) continue;
    // claim the cards first, so two scheduler runs that overlap never send the same card twice
    const at = new Date(now).toISOString();
    const claim = await db().from("channel_sends").upsert(plan.cards.map((c) => ({ member_id: memberId, kind: KIND, card_key: c.key, message_id: null, sent_at: at })),
      { onConflict: "member_id,kind,card_key", ignoreDuplicates: true }).select("card_key");
    if (claim.error) { console.error("[channels] claim", claim.error.message); continue; }
    const mineNow = new Set((claim.data ?? []).map((r) => String(r.card_key)));
    const claimed = plan.cards.filter((c) => mineNow.has(c.key));
    // one card on its own gets its decide buttons (slice 2), each a one-use token for this member and this card
    const taps = claimed.length === 1 ? await mintTaps(claimed[0], memberId, now) : [];
    const msg = messageFor(claimed, origin, now, plan.quietEnded, taps);
    if (!msg) continue;
    const keys = claimed.map((c) => c.key);
    try {
      const id = await sendOrForget(memberId, String(l.chat_id), msg.text, msg.buttons);
      const { error } = await db().from("channel_sends").update({ message_id: id, ...(keys.length > 1 ? { bundle: true } : {}) }).eq("member_id", memberId).eq("kind", KIND).in("card_key", keys);
      if (error) console.error("[channels] record", error.message);
      sent++;
    } catch (e) {
      // not sent: let the cards go again next round
      await db().from("channel_sends").delete().eq("member_id", memberId).eq("kind", KIND).in("card_key", keys).is("message_id", null);
      console.error("[channels] send", e instanceof Error ? e.message : e);
      if (e instanceof TelegramError && e.status === 0) break; // Telegram is unreachable: stop for this round
    }
  }
  return sent;
}

// --- Deciding from a chat (slice 2, decided 2026-12-11) -------------------------------------------------------------

/**
 * The decide buttons for one card to one member: a random token per button, only its hash kept in channel_taps with
 * the card, the member, what it does and when it expires (24 hours). None before the migration: the card keeps Open.
 */
async function mintTaps(card: ChannelCard, memberId: string, now: number): Promise<TgButton[]> {
  const plans = tapsFor(card);
  if (!plans.length) return [];
  const org = await orgId();
  const made = plans.map((p) => ({ p, token: randomBytes(16).toString("base64url") }));
  const expires = new Date(now + TAP_HOURS * 36e5).toISOString();
  const { error } = await db().from("channel_taps").insert(made.map(({ p, token }) => ({
    tap_hash: hash(token), member_id: memberId, kind: KIND, card_key: card.key, act: p.act, choice: p.choice, expires_at: expires,
  })));
  if (error) { console.error("[channels] taps", missing(error.message)); return []; }
  return made.map(({ p, token }) => ({ label: p.label, data: tapData(org, token) }));
}

const idOf = (key: string, source: "approval" | "question") => (key.startsWith(`${source}:`) ? key.slice(source.length + 1) : null);

type CardEnd = { card: Pick<ChannelCard, "kind" | "who" | "title">; outcome: Outcome };

/**
 * How each of these cards ended, read again from their own rows in one round (one read per table, one for names), for
 * one viewer each. A card still waiting, or one whose row couldn't be read, is left out (tried again next round); only a
 * row that is gone counts as gone.
 */
async function cardEnds(rows: readonly { key: string; viewer: string }[]): Promise<Map<string, CardEnd>> {
  const apIds = [...new Set(rows.map((r) => idOf(r.key, "approval")).filter((x): x is string => !!x))];
  const quIds = [...new Set(rows.map((r) => idOf(r.key, "question")).filter((x): x is string => !!x))];
  const [ap, qu] = await Promise.all([
    // with an approver's send-back note (approval cards slice 2), or the older shape until that migration is applied
    apIds.length ? db().from("approvals").select("id, agent_id, title, status, reject_kind, decided_by, decided_at, owner_note").in("id", apIds)
      .then((r) => (r.error ? db().from("approvals").select("id, agent_id, title, status, reject_kind, decided_by, decided_at").in("id", apIds) : r)) : null,
    quIds.length ? db().from("questions").select("id, agent_id, question, state, choice, options, answered_by, ended_at").in("id", quIds) : null,
  ]);
  const apRows = ap && !ap.error ? new Map((ap.data ?? []).map((r) => [String(r.id), r])) : null;
  const quRows = qu && !qu.error ? new Map((qu.data ?? []).map((r) => [String(r.id), r])) : null;
  const agents = [...new Set([...(apRows?.values() ?? []), ...(quRows?.values() ?? [])].map((r) => String(r.agent_id)))];
  const named = agents.length ? await agentNames(agents).catch(() => ({} as Record<string, string>)) : {};
  const nameOf = (id: string) => (named[id] && named[id] !== id ? named[id] : "An agent");
  const out = new Map<string, CardEnd>();
  for (const { key, viewer } of rows) {
    const apId = idOf(key, "approval"), quId = idOf(key, "question");
    if (apId && apRows) {
      const r = apRows.get(apId);
      const o = r ? approvalOutcome(r as { status: string }, viewer) : { state: "gone" as const, byYou: false, at: null };
      if (o) out.set(`${viewer}|${key}`, { card: { kind: "approve", who: r ? nameOf(String(r.agent_id)) : "", title: String(r?.title ?? "") }, outcome: o });
    } else if (quId && quRows) {
      const r = quRows.get(quId);
      const o = r ? questionOutcome(r as { state: string }, viewer) : { state: "gone" as const, byYou: false, at: null };
      if (o) out.set(`${viewer}|${key}`, { card: { kind: "answer", who: r ? nameOf(String(r.agent_id)) : "", title: String(r?.question ?? "") }, outcome: o });
    }
  }
  return out;
}

/** Telegram refused the edit for good (the message is gone or can't be edited): stop trying. A 429 or 5xx is tried again. */
const editGone = (e: unknown) => e instanceof TelegramError && (e.status === 403 || (e.status === 400 && /not found|can't be edited|cannot be edited|MESSAGE_ID_INVALID/i.test(e.message)));

/** Edits one sent card's message to how it ended and marks it closed; a failed edit is tried again next round. */
async function closeOne(memberId: string, chatId: string, key: string, messageId: number, end: CardEnd, tz: string, now: number): Promise<void> {
  try { await editMessage(chatId, messageId, closedText(end.card, end.outcome, tz)); }
  catch (e) { if (!editGone(e)) throw e; }
  await db().from("channel_sends").update({ closed_at: new Date(now).toISOString() }).eq("member_id", memberId).eq("kind", KIND).eq("card_key", key);
}

/**
 * The scheduler, as each business: a card sent on its own and decided since, anywhere (the web, another approver,
 * Telegram, or expired), gets its message changed to how it ended, with its buttons taken away. A bundle only ever
 * opens the Inbox, so it is left as it is. At most 20 edits a round, of cards that ended, inside the round's time budget.
 */
export async function closeChannelCards(now = Date.now()): Promise<number> {
  if (!hasTelegram()) return 0;
  const { data, error } = await db().from("channel_sends").select("member_id, card_key, message_id, bundle").eq("kind", KIND).is("closed_at", null)
    .not("message_id", "is", null).gte("sent_at", new Date(now - 5 * DAY).toISOString()).order("sent_at", { ascending: false }).limit(500);
  if (error || !data?.length) return 0;
  const { single, bundled } = splitSends(data.map((r) => ({ memberId: String(r.member_id), cardKey: String(r.card_key), messageId: String(r.message_id), bundle: r.bundle === true })));
  // a bundle's rows are closed without an edit, so they aren't read again
  const byMember = new Map<string, string[]>();
  for (const r of bundled) byMember.set(r.memberId, [...(byMember.get(r.memberId) ?? []), r.cardKey]);
  await Promise.all([...byMember].map(([m, keys]) => db().from("channel_sends").update({ closed_at: new Date(now).toISOString() }).eq("member_id", m).eq("kind", KIND).in("card_key", keys).is("closed_at", null)));
  if (!single.length) return 0;
  const ids = [...new Set(single.map((r) => r.memberId))];
  const [links, members, tz] = await Promise.all([
    db().from("member_channels").select("member_id, chat_id").eq("kind", KIND).in("member_id", ids),
    db().from("members").select("id, email").in("id", ids),
    orgTz(),
  ]);
  const chat = new Map((links.data ?? []).map((l) => [String(l.member_id), String(l.chat_id)]));
  const email = new Map((members.data ?? []).map((m) => [String(m.id), String(m.email)]));
  const linked = single.filter((r) => chat.has(r.memberId)); // unlinked: nothing to edit
  const ends = await cardEnds(linked.map((r) => ({ key: r.cardKey, viewer: email.get(r.memberId) ?? "" })));
  const ended = linked.filter((r) => ends.has(`${email.get(r.memberId) ?? ""}|${r.cardKey}`)).slice(0, 20);
  const started = Date.now();
  let edited = 0;
  for (const r of ended) {
    if (Date.now() - started > SEND_BUDGET_MS) break;
    try { await closeOne(r.memberId, chat.get(r.memberId)!, r.cardKey, Number(r.messageId), ends.get(`${email.get(r.memberId) ?? ""}|${r.cardKey}`)!, tz, now); edited++; }
    catch (e) {
      console.error("[channels] close", e instanceof Error ? e.message : e);
      if (e instanceof TelegramError && (e.status === 0 || e.status === 429)) break;
    }
  }
  return edited;
}

/**
 * A decide button pressed in Telegram, run as the business its data names (withOrg in the hook). In order: the token is
 * live and unused; the chat pressing it is the one its member linked; that member is still an approver; real runs are
 * on; for an approval, it is still a kind that folds and not with its lead. Then the token is spent (once, while live),
 * along with the card's other buttons for that member, and the same decide code the web uses decides it, reading the
 * card again and refusing one no longer pending. `answer` gets the words for the tap as soon as it is decided; then the
 * message changes to how the card ended, and the work the web leaves for after its answer (chains, an answer's desk line
 * and follow-up job) runs and is waited for.
 */
export async function tapFromTelegram(token: string, chatId: string, messageId: number, origin: string, answer: (text: string) => Promise<unknown>, now = Date.now()): Promise<void> {
  const h = hash(token);
  const found = await db().from("channel_taps").select("member_id, card_key, act, choice, expires_at, used_at").eq("tap_hash", h).eq("kind", KIND).maybeSingle();
  if (found.error || !found.data) { await answer(TAP_WORDS.expired); return; }
  const t = found.data;
  if (!tapLive(Date.parse(String(t.expires_at)), t.used_at ? Date.parse(String(t.used_at)) : null, now) || !isTapAct(t.act)) { await answer(TAP_WORDS.expired); return; }
  const memberId = String(t.member_id), key = String(t.card_key);
  const [link, member, tz] = await Promise.all([
    db().from("member_channels").select("member_id").eq("member_id", memberId).eq("kind", KIND).eq("chat_id", chatId).maybeSingle(),
    db().from("members").select("id, email, role").eq("id", memberId).maybeSingle(),
    orgTz(),
  ]);
  if (link.error || !link.data) { await answer(TAP_WORDS.notYours); return; }
  if (member.error || !member.data || !isRole(member.data.role) || !atLeast(member.data.role, "approver")) { await answer(TAP_WORDS.role); return; }
  if (!controlsOn()) { await answer(TAP_WORDS.runsOff); return; }
  const apId = idOf(key, "approval"), quId = idOf(key, "question");
  if (t.act === "answer" ? !quId : !apId) { await answer(TAP_WORDS.expired); return; }
  if (apId) {
    // read again at the tap: a kind that needs its own look, or a draft still with its lead, only opens OPERATOR
    const ap = await db().from("approvals").select("review_status, agent_actions(tool)").eq("id", apId).maybeSingle();
    const act = (Array.isArray(ap.data?.agent_actions) ? ap.data?.agent_actions[0] : ap.data?.agent_actions) as { tool?: string } | null | undefined;
    if (ap.error || !ap.data) { await answer(TAP_WORDS.expired); return; }
    if (!canFold(act?.tool)) { await answer(TAP_WORDS.needsLook); return; }
    if (ap.data.review_status === "waiting") { await answer(TAP_WORDS.withLead); return; }
  }
  // the one-use gate: this token, only while unused and live; then the card's other buttons for this member go too
  const at = new Date(now).toISOString();
  const spent = await db().from("channel_taps").update({ used_at: at }).eq("tap_hash", h).is("used_at", null).gt("expires_at", at).select("card_key");
  if (spent.error || !spent.data?.length) { await answer(TAP_WORDS.expired); return; }
  await db().from("channel_taps").update({ used_at: at }).eq("member_id", memberId).eq("kind", KIND).eq("card_key", key).is("used_at", null);
  const me = { email: String(member.data.email) };
  // the hook already answered Telegram's request, so work the web leaves for after its answer runs here, waited for
  const pending: (() => Promise<unknown>)[] = [];
  const later = (fn: () => Promise<unknown>) => { pending.push(fn); };
  let r: { text: string; decided: boolean };
  try {
    r = t.act === "approve" ? await approveCard(me, apId!, origin, later, "telegram")
      : t.act === "not_now" ? await rejectCard(me, apId!, { kind: "not_now" }, origin, later, "telegram")
      : await answerCard(me, quId!, Number(t.choice), origin, later, "telegram");
  } catch (e) {
    // nothing was decided: give this member's buttons for the card back, so a press can try again
    await db().from("channel_taps").update({ used_at: null }).eq("member_id", memberId).eq("kind", KIND).eq("card_key", key).eq("used_at", at);
    throw e;
  }
  // the reply quotes an option an agent wrote, so it is cleaned like every other agent word in a chat
  await answer(cleanAgentText(r.text, 200));
  // the message shows how the card ended, whoever decided it
  const end = (await cardEnds([{ key, viewer: me.email }])).get(`${me.email}|${key}`);
  if (end) await closeOne(memberId, chatId, key, messageId, end, tz, now).catch((e) => console.error("[channels] close tap", e instanceof Error ? e.message : e));
  for (const fn of pending) await fn().catch((e) => console.error("[channels] after tap", e instanceof Error ? e.message : e));
}

/** Answers a button press (its spinner stops). */
export const tapAnswer = (callbackId: string, text: string) => answerTap(callbackId, text).catch((e) => console.error("[telegram] tap answer", e instanceof Error ? e.message : e));
