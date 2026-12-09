"use server";
// Hand-offs (docs/handoffs.md): Go, Not now and Stop on an ask (an approver's tap), the Can do row "Hand out work"
// (owner only, logged on Audit) and the ask's budget on Settings > Limits (owner only). Each checks the member's role
// first with asRole. Go makes real model calls, so it also needs real runs on, and so does raising the budget. The
// client never refreshes the page itself: revalidatePath redraws the chat.
import { revalidatePath } from "next/cache";
import { audit } from "@/core/audit";
import { askBudgetNow, goAsk, handUse, reachOf, saveAskBudget, setHandUse, skipAsk, stopAsk } from "@/core/handoffs";
import { USE_WORDS, isOwnerUse } from "@/core/trust-rules";
import { HANDOFF_CAPS, askBudgetChange, handNeedsConfirm, usd } from "@/core/handoff-rules";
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
    const r = await skipAsk(askId, me.email, await selfOrigin());
    if (r.ok) await audit(me, "handoff_skip", askId);
    revalidatePath("/", "layout");
    return r;
  } catch (e) { return fail(e); }
}

/** Stop on the work card: what is open stops, and the answer is written from what came back. */
export async function stopPlan(askId: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (typeof askId !== "string" || !UUID.test(askId)) return { ok: false, text: "Unknown ask." };
  try {
    const r = await stopAsk(askId, me.email, await selfOrigin());
    if (r.ok) await audit(me, "handoff_stop", askId);
    revalidatePath("/", "layout");
    return r;
  } catch (e) { return fail(e); }
}

/**
 * The Can do row "Hand out work": Off, Ask me or Allow. Owner only. Allow lets the agent do more, so it asks a confirm
 * first. Only an agent with someone directly under its seat on the chart has the row.
 */
export async function setHandOut(agentId: string, use: string, confirmed: boolean): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (typeof agentId !== "string" || !/^[a-z0-9_]{1,60}$/.test(agentId) || !isOwnerUse(use)) return { ok: false, text: "Unknown setting." };
  try {
    const org = await loadOrg();
    const reach = await reachOf(agentId, org);
    if (!reach.length) return { ok: false, text: "Nobody sits directly under this agent on the org chart, so it has no one to hand work to." };
    const company = org ? companySeat(org) : null;
    const whom = company?.holder === "agent" && company.agentId === agentId ? "the heads under it" : "the agents directly under it";
    const now = await handUse(agentId);
    if (now === use) return { ok: true, text: `Already ${USE_WORDS[use]}.` };
    if (handNeedsConfirm(now, use) && !confirmed) return { ok: false, text: `Confirm first: this lets it hand work to ${whom} without asking you. Each ask still stops at its budget and 30 minutes, each agent keeps its own tools and budget, and anything that sends, pays or posts still comes to you as a card.` };
    await setHandUse(agentId, use, me.email);
    await audit(me, "set_hand_out", agentId, { from: now, to: use });
    revalidatePath("/", "layout");
    return { ok: true, text: `Hand out work is ${USE_WORDS[use]}.` };
  } catch (e) { return fail(e); }
}

/** Settings > Limits: the most one ask may spend (start $1, at most $5 in code). Owner only; raising needs a confirm and real runs on. */
export async function setAskBudget(_key: string, value: number, confirmed: boolean): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    const now = await askBudgetNow();
    const v = Number(value);
    const ch = askBudgetChange(now.value, v);
    if ("refuse" in ch) return { ok: false, text: ch.refuse };
    if (ch.raise && !controlsOn()) return { ok: false, text: "Real runs are switched off on this OPERATOR, so the budget can only go down. Whoever runs it can turn them on." };
    if (ch.raise && !confirmed) return { ok: false, text: `Confirm first: each ask from ${usd(now.value)} to ${usd(v)}, at most ${usd(HANDOFF_CAPS.maxBudgetUsd)}.` };
    await saveAskBudget(v, now.saved ? now.value : null, me.email);
    await audit(me, "set_ask_budget", "ask_budget_usd", { from: now.value, to: v });
    revalidatePath("/", "layout");
    return { ok: true, text: `Each ask may spend up to ${usd(v)} from the next one.` };
  } catch (e) { return fail(e); }
}
