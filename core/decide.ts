import "server-only";
// The one decide path for cards (channels slice 2, decided 2026-12-11): Approve, Reject and an Answer, as a member who
// was already checked. The web's server actions (dashboard/actions.ts approve and reject, dashboard/questionActions.ts
// answerAsked) check the signed-in member with asRole and call these; a Telegram tap (core/channels.ts tapFromTelegram)
// reads the linked member's role again and calls the same ones. So every fresh check the gateway runs, every cap and the
// email floor hold the same way from both, and a card no longer pending is refused here, not by the caller.
//
// `later` runs work that may outlive the answer: next/server's after() from an action, or straight away from the hook,
// which is already answering in after(). `via` marks the audit line ("telegram"); nothing else changes with it.
import { applyApproved, ANNOTATE, decideWithTrust } from "@/core/gateway";
import { audit } from "@/core/audit";
import { withActor } from "@/core/actor";
import { saveReaction } from "@/core/reactions";
import { holdAfterRejection } from "@/core/playbook";
import { approvalDecided } from "@/core/chain";
import { loadFlow } from "@/core/flow";
import { loadCrew } from "@/agents/registry";
import { agentNames } from "@/core/org";
import { controlsOn } from "@/core/controls";
import { db } from "@/core/db";
import { orgId, withOrg } from "@/core/tenancy";
import { answerQuestion, settleAnswer } from "@/core/questions";
import type { RejectKind } from "@/core/trust-rules";

export interface Decided { ok: boolean; text: string; /** The card was decided by this call (false: refused, or already decided). */ decided: boolean }
export interface Decider { email: string }
export type Later = (fn: () => Promise<unknown>) => void;
export type Via = "telegram";

const viaOf = (via?: Via) => (via ? { via } : {});

/** Chains that start when an approval is decided (core/flow.ts), after the answer, as this org. */
export async function fireApprovalChains(origin: string, decision: "approve" | "reject", later: Later) {
  if (!origin) return;
  const org = await orgId();
  later(() => withOrg(org, async () => {
    try {
      const flow = await loadFlow(await loadCrew());
      const started = await approvalDecided(origin, flow.flow, ANNOTATE, decision);
      if (started.length) console.log(`[chains] approval ${decision} started ${started.join(", ")}`);
    } catch (e) { console.error("[chains] approval", e); }
  }));
}

/** Applies what was approved now, unless real runs are off on this OPERATOR. */
export async function applyNow(ids?: string[]): Promise<{ ok: boolean; text: string }> {
  if (!controlsOn()) return { ok: true, text: "Approved, not applied yet: real runs are switched off on this OPERATOR." };
  return applyApproved(ids);
}

/** Approves one card and applies it. */
export async function approveCard(me: Decider, approvalId: string, origin: string, later: Later, via?: Via): Promise<Decided> {
  const d = await decideWithTrust(approvalId, "approve", me.email);
  if (!d) return { ok: false, text: "That item was already decided or has expired.", decided: false };
  const res = await applyNow([d.actionId]);
  await fireApprovalChains(origin, "approve", later);
  await audit(me, "approve", approvalId, via ? viaOf(via) : undefined);
  return { ok: res.ok, text: `${res.text}${d.trust}`, decided: true };
}

/**
 * Rejects one card. A reason is the member's own words, so it is a reaction (docs/company-mode.md): it saves a rule for
 * the agent (or its department, or everyone) straight away. A tap's Not now has no reason, so it saves no rule.
 */
export async function rejectCard(
  me: Decider, approvalId: string, o: { reason?: string; scope?: string; keep?: string; replaces?: string | null; kind: RejectKind },
  origin: string, later: Later, via?: Via,
): Promise<Decided> {
  const why = String(o.reason ?? "").replace(/\s+/g, " ").trim().slice(0, 400);
  const d = await decideWithTrust(approvalId, "reject", me.email, why || undefined, o.kind);
  if (!d) return { ok: false, text: "That item was already decided or has expired.", decided: false };
  await fireApprovalChains(origin, "reject", later);
  let more = "";
  const { data: ap } = await db().from("approvals").select("agent_id, title").eq("id", approvalId).single();
  if (why && ap) {
    try {
      const name = (await agentNames([ap.agent_id]))[ap.agent_id] ?? ap.agent_id;
      more = ` ${await withActor(me.email, async () => saveReaction(ap.agent_id, name, { approvalId }, { verdict: "not", text: why, scope: o.scope, keep: o.keep, replaces: o.replaces }))}`;
    } catch (e) { more = ` Your words couldn’t be saved as a rule: ${e instanceof Error ? e.message : String(e)}`; }
  }
  // an agent on a playbook that proposed this goes back to needing approval for its next playbook
  try { if (ap && await holdAfterRejection(ap.agent_id, ap.title)) more += " Its next playbook will wait for your approval."; } catch { /* no playbook tables yet */ }
  await audit(me, "reject", approvalId, { ...(why ? { reason: why } : {}), kind: o.kind, ...viaOf(via) });
  return { ok: true, text: `${via && o.kind === "not_now" && !why ? "Not now." : "Rejected."}${more}${d.trust}`, decided: true };
}

/** Answers a question; the desk line and the one follow-up run come after the answer. Needs real runs on. */
export async function answerCard(me: Decider, questionId: string, choice: number, origin: string, later: Later, via?: Via): Promise<Decided> {
  if (!controlsOn()) return { ok: false, text: "Real runs are switched off on this OPERATOR, and an answer starts a run. Whoever runs it can turn them on.", decided: false };
  const r = await answerQuestion(questionId, choice, me.email);
  if (!r.ok || !r.q || r.choice == null) return { ok: false, text: r.text, decided: false };
  await audit(me, "answer_question", questionId, { choice, ...viaOf(via) });
  const org = await orgId(), q = r.q, c = r.choice;
  later(() => withOrg(org, () => settleAnswer(q, c, true, origin)));
  return { ok: true, text: r.text, decided: true };
}
