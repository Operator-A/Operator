"use server";
// Goal actions (docs/company-mode.md). Each checks the login again. Since goals from connector numbers slice 2 the owner
// and approvers set and change goals on the goal form, and pause, finish or remove one on its page, in place of asking
// in the department's chat. A head's goal proposal opens the same form filled in, and saving it closes the proposal.
// Ticking a job from a head's plan stays here too. Nothing here runs, sends or spends; numbers are counted in code.
import { revalidatePath } from "next/cache";
import { audit } from "@/core/audit";
import { setJobDone } from "@/core/plans";
import { createGoal, editGoal, getGoal, setGoalState } from "@/core/goals";
import { closeGoalProposal } from "@/core/proposals";
import { sampleBuiltinNumbers } from "@/core/builtin-numbers";
import { refreshOwnNumbers } from "@/core/tools/custom";
import type { GoalState } from "@/core/goal-rules";
import type { ActionResult } from "./actions";
import { asRole } from "./data";
import { tabHref } from "./dept-rules";

const fail = (e: unknown): ActionResult => ({ ok: false, text: e instanceof Error ? e.message : String(e) });
const done = (text: string): ActionResult => { revalidatePath("/", "layout"); return { ok: true, text }; };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What the goal form sends. Every part is checked again by planGoal (core/goal-rules.ts). */
export interface GoalFormInput { measure: string | null; shape: string | null; target: string | number | null; dueOn: string | null; title: string }

/**
 * Save on the goal form, owner or approver: a new goal for `deptId`, or a change to `goalId`. `from` is the head's goal
 * proposal the form was opened from; it closes as accepted once the goal is saved. Returns the goal's page.
 */
export async function saveGoal(deptId: string | null, goalId: string | null, input: GoalFormInput, from: string | null): Promise<ActionResult & { href?: string }> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (goalId != null && !UUID.test(String(goalId))) return { ok: false, text: "Unknown goal." };
  if (from != null && !UUID.test(String(from))) return { ok: false, text: "Unknown proposal." };
  const i = { measure: input?.measure ?? null, shape: input?.shape ?? null, target: input?.target ?? null, dueOn: input?.dueOn ?? null, title: String(input?.title ?? "") };
  try {
    let id: string, dept: string;
    if (goalId) {
      const g = await getGoal(goalId);
      if (!g) return { ok: false, text: "That goal isn’t there any more." };
      await editGoal(goalId, i);
      id = goalId; dept = g.department_id;
    } else {
      dept = String(deptId ?? "");
      id = await createGoal(dept, i);
    }
    if (from) await closeGoalProposal(from, dept, id, i.title.trim());
    await audit(me, "save_goal", id, { dept, measure: i.measure, shape: i.shape, target: i.target, due: i.dueOn, ...(from ? { proposal: from } : {}) });
    return { ...done(goalId ? "Goal saved." : "Goal set. Its head plans around it from the next run."), href: `/goals/${id}` };
  } catch (e) { return fail(e); }
}

/**
 * Refresh numbers on the goal form (slice 3), owner or approver: code looks again at the tools agents hold (built-in
 * connectors and hosted extras, default inputs, no model) and at servers you added whose numbers are a day old. Reads only.
 */
export async function refreshGoalNumbers(): Promise<ActionResult> {
  const { no } = await asRole("approver"); if (no) return no;
  try {
    const [b] = await Promise.all([sampleBuiltinNumbers(true), refreshOwnNumbers().catch(() => undefined)]);
    return done(b.tools ? `Found ${b.numbers} number${b.numbers === 1 ? "" : "s"} in ${b.tools} tool${b.tools === 1 ? "" : "s"}.` : "Nothing new to look at. Tools looked at in the last two minutes wait.");
  } catch (e) { return fail(e); }
}

const STATE_WORDS: Partial<Record<GoalState, string>> = { paused: "Paused.", active: "Back on.", done: "Marked done.", dropped: "Removed. Its history stays." };

/** Pause, Resume, Mark done and Remove on a goal's page, owner or approver. Remove drops it; its readings stay. */
export async function setGoal(goalId: string, state: GoalState): Promise<ActionResult & { href?: string }> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (!UUID.test(String(goalId)) || !STATE_WORDS[state]) return { ok: false, text: "Unknown goal." };
  try {
    const g = await getGoal(goalId);
    if (!g) return { ok: false, text: "That goal isn’t there any more." };
    await setGoalState(goalId, state);
    await audit(me, "set_goal", goalId, { state });
    // a removed goal has no page any more: back to its department's Goals tab
    return { ...done(STATE_WORDS[state]!), ...(state === "dropped" ? { href: tabHref(g.department_id, "goals") } : {}) };
  } catch (e) { return fail(e); }
}

/** A person's job from a head's plan (slice 4): the owner marks it done, or not done. */
export async function planJobDone(planId: string, n: number, isDone: boolean): Promise<ActionResult> {
  const { no } = await asRole("approver"); if (no) return no;
  if (!UUID.test(String(planId)) || !Number.isInteger(n)) return { ok: false, text: "Unknown job." };
  try { await setJobDone(planId, n, isDone); return done(isDone ? "Marked done." : "Back on your list."); } catch (e) { return fail(e); }
}
