"use server";
// Hand-offs (docs/handoffs.md, slice 1): Go and Not now on an Ask me plan (an approver's tap), and the Can do row
// "Hand out work" (owner only, logged on Audit). Each checks the member's role first with asRole. Go makes real
// model calls, so it also needs real runs on. The client never refreshes the page itself: revalidatePath redraws the chat.
import { revalidatePath } from "next/cache";
import { audit } from "@/core/audit";
import { goAsk, handUse, setHandUse, skipAsk } from "@/core/handoffs";
import { USE_WORDS, isOwnerUse } from "@/core/trust-rules";
import { handNeedsConfirm } from "@/core/handoff-rules";
import { companySeat, loadOrg } from "@/core/org";
import { asRole } from "./data";
import { controlsOn } from "./session";
import { selfOrigin } from "./aiConnect";

interface Result { ok: boolean; text: string }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (e: unknown): Result => ({ ok: false, text: e instanceof Error ? e.message : String(e) });

/** Go: the plan's hand-offs start, each as its agent's own run. */
export async function goPlan(askId: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (typeof askId !== "string" || !UUID.test(askId)) return { ok: false, text: "Unknown plan." };
  if (!controlsOn()) return { ok: false, text: "Real runs are switched off on this OPERATOR. Whoever runs it can turn them on." };
  try {
    const r = await goAsk(askId, me.email, await selfOrigin());
    if (r.ok) await audit(me, "handoff_go", askId);
    revalidatePath("/", "layout");
    return r;
  } catch (e) { return fail(e); }
}

/** Not now: nothing runs. */
export async function skipPlan(askId: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (typeof askId !== "string" || !UUID.test(askId)) return { ok: false, text: "Unknown plan." };
  try {
    const r = await skipAsk(askId, me.email);
    if (r.ok) await audit(me, "handoff_skip", askId);
    revalidatePath("/", "layout");
    return r;
  } catch (e) { return fail(e); }
}

/**
 * The Can do row "Hand out work": Off, Ask me or Allow. Owner only. Allow lets the agent do more, so it asks a confirm
 * first. Slice 1: only the agent in the company seat hands out work.
 */
export async function setHandOut(agentId: string, use: string, confirmed: boolean): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (typeof agentId !== "string" || !/^[a-z0-9_]{1,60}$/.test(agentId) || !isOwnerUse(use)) return { ok: false, text: "Unknown setting." };
  try {
    const org = await loadOrg();
    const seat = org ? companySeat(org) : null;
    if (!seat || seat.holder !== "agent" || seat.agentId !== agentId) return { ok: false, text: "Only the agent in the company seat hands out work for now." };
    const now = await handUse(agentId);
    if (now === use) return { ok: true, text: `Already ${USE_WORDS[use]}.` };
    if (handNeedsConfirm(now, use) && !confirmed) return { ok: false, text: "Confirm first: this lets it hand work to the heads under it without asking you. Each ask still stops at its budget and 30 minutes, each agent keeps its own tools and budget, and anything that sends, pays or posts still comes to you as a card." };
    await setHandUse(agentId, use, me.email);
    await audit(me, "set_hand_out", agentId, { from: now, to: use });
    revalidatePath("/", "layout");
    return { ok: true, text: `Hand out work is ${USE_WORDS[use]}.` };
  } catch (e) { return fail(e); }
}
