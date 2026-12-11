"use server";
// Settings › Channels (docs/channels.md, slice 1): each approver links their own Telegram chat and sets what comes to
// it. Every action checks the role again (approver: the people who decide cards) and touches only the signed-in
// member's own link; each change is logged on Audit.
import { revalidatePath } from "next/cache";
import { audit } from "@/core/audit";
import { channelState, sendTest, setQuiet, setWant, startLink, unlink, type ChannelState } from "@/core/channels";
import { WANT_KEYS, WANT_WORDS, isHour, type WantKey } from "@/core/channel-rules";
import { orgId } from "@/core/tenancy";
import type { ActionResult } from "./actions";
import { asRole } from "./data";

const fail = (e: unknown): ActionResult => ({ ok: false, text: e instanceof Error ? e.message : String(e) });
const done = (text: string): ActionResult => { revalidatePath("/settings/channels"); return { ok: true, text }; };

/** Connect Telegram: a one-time t.me link (10 minutes) and its QR code for a phone. */
export async function channelConnect(): Promise<ActionResult & { url?: string; qr?: string; expiresAt?: string }> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try {
    const { url, expiresAt } = await startLink(me.id, await orgId());
    // loaded only on Connect, so the page itself starts without it
    const QRCode = (await import("qrcode")).default;
    const qr = await QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#111114", light: "#ffffff" } });
    await audit(me, "channel_link_started", "telegram");
    return { ok: true, text: "Waiting for you in Telegram…", url, qr, expiresAt };
  } catch (e) { return fail(e); }
}

/** The page asks every few seconds while it waits for Start. Reads only. */
export async function channelStatus(): Promise<ChannelState | null> {
  const { me, no } = await asRole("approver"); if (no) return null;
  return channelState(me.id).catch(() => null);
}

export async function channelUnlink(): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try { await unlink(me.id); await audit(me, "channel_unlinked", "telegram"); return done("Unlinked. Nothing more goes to Telegram."); } catch (e) { return fail(e); }
}

export async function channelWant(key: string, on: boolean): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (!(WANT_KEYS as readonly string[]).includes(key) || WANT_WORDS[key as WantKey].later) return { ok: false, text: "That one comes later." };
  try { await setWant(me.id, key as WantKey, !!on); await audit(me, "channel_wants", "telegram", { [key]: !!on }); return done(on ? `${WANT_WORDS[key as WantKey].name} come to Telegram.` : `${WANT_WORDS[key as WantKey].name} stay in the Inbox.`); } catch (e) { return fail(e); }
}

export async function channelQuiet(from: number, to: number): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (!isHour(from) || !isHour(to)) return { ok: false, text: "Pick an hour." };
  try { await setQuiet(me.id, from, to); await audit(me, "channel_quiet", "telegram", { from, to }); return done("Quiet hours saved."); } catch (e) { return fail(e); }
}

export async function channelTest(): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try { const handle = await sendTest(me.id); await audit(me, "channel_test", "telegram"); return done(handle ? `Sent a test message to @${handle}.` : "Sent a test message."); } catch (e) { return fail(e); }
}
