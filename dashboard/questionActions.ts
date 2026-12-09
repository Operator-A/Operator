"use server";
// Answer cards (docs/inbox.md, inbox slice 2): an approver's answer on the Inbox card, and the Can do row "Ask you
// questions" (owner only, logged on Audit). Each checks the member's role first with asRole. An answer starts one
// follow-up run (real model calls), so it needs real runs on, like Go on a plan. The client never refreshes the page
// itself: revalidatePath redraws the Inbox.
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { orgId, withOrg } from "@/core/tenancy";
import { audit } from "@/core/audit";
import { answerQuestion, askUse, setAskUse, settleAnswer } from "@/core/questions";
import { db } from "@/core/db";
import { askNeedsConfirm, isAskUse } from "@/core/question-rules";
import { asRole } from "./data";
import { controlsOn } from "./session";
import { selfOrigin } from "./aiConnect";

interface Result { ok: boolean; text: string }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (e: unknown): Result => ({ ok: false, text: e instanceof Error ? e.message : String(e) });

/** Send answer: the picked option (by its index) goes to the agent's desk and starts one follow-up run. */
export async function answerAsked(questionId: string, choice: number): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (typeof questionId !== "string" || !UUID.test(questionId) || typeof choice !== "number") return { ok: false, text: "Unknown question." };
  if (!controlsOn()) return { ok: false, text: "Real runs are switched off on this OPERATOR, and an answer starts a run. Whoever runs it can turn them on." };
  try {
    const r = await answerQuestion(questionId, choice, me.email);
    if (r.ok && r.q && r.choice != null) {
      await audit(me, "answer_question", questionId, { choice });
      // the desk line and the follow-up job outlive this request: the tap is answered first, carrying the org with it
      const org = await orgId(), origin = await selfOrigin(), q = r.q, c = r.choice;
      after(() => withOrg(org, () => settleAnswer(q, c, true, origin)));
    }
    revalidatePath("/", "layout");
    return { ok: r.ok, text: r.text };
  } catch (e) { return fail(e); }
}

/** The Can do row "Ask you questions": Off or Allow. Owner only; turning it back on asks a confirm first. */
export async function setAskYou(agentId: string, use: string, confirmed: boolean): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (typeof agentId !== "string" || !/^[a-z0-9_]{1,60}$/.test(agentId) || !isAskUse(use)) return { ok: false, text: "Unknown setting." };
  try {
    const now = await askUse(agentId);
    if (now == null) return { ok: false, text: "Questions aren’t set up yet: apply the migration 20270207090000_questions.sql." };
    if (now === use) return { ok: true, text: `Already ${use === "off" ? "Off" : "Allow"}.` };
    const { data: agent } = await db().from("agents").select("id").eq("id", agentId).maybeSingle();
    if (!agent) return { ok: false, text: "That agent isn’t in this business." };
    if (askNeedsConfirm(now, use) && !controlsOn()) return { ok: false, text: "Real runs are switched off on this OPERATOR, and turning this on lets it start runs. Whoever runs it can turn them on." };
    if (askNeedsConfirm(now, use) && !confirmed) return { ok: false, text: "Confirm first: this lets it ask you questions again. At most 3 open at once and 10 a day for the business, and an answer only starts one more run of it." };
    await setAskUse(agentId, use, me.email);
    await audit(me, "set_ask_you", agentId, { from: now, to: use });
    revalidatePath("/", "layout");
    return { ok: true, text: `Ask you questions is ${use === "off" ? "Off" : "Allow"}.` };
  } catch (e) { return fail(e); }
}
