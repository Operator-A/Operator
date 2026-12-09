import "server-only";
// Answer cards (docs/inbox.md, inbox slice 2): the one follow-up run after a question is answered or takes its
// default. A run of the agent that asked, through withRun (trigger "answer"), so it is skipped while the agent is off
// duty, retired or past its daily or department budget. It starts from the answer, written by code and marked as data
// (core/question-rules.ts answerNote); anything it then wants to send still goes through the gateway at its level.
// Kept apart from core/questions.ts because the run needs core/built.ts, which offers the question tools.
import { db } from "@/core/db";
import { withRun } from "@/core/runs";
import { runBuilt } from "@/core/built";
import { runsOn } from "@/core/claude-agents";
import { questionById } from "@/core/questions";
import { ANSWER_TRIGGER, answerNote, followUpGate } from "@/core/question-rules";
import { orgOn } from "@/core/org-switch";
import { controlsOn } from "@/core/controls";

/** Runs one `answer` job (app/api/jobs): at most one follow-up run per question. */
export async function runAnswerJob(p: { questionId: string }, origin = ""): Promise<{ failed?: boolean; outcome: string; runId?: string }> {
  const q = await questionById(p.questionId);
  if (!q) return { failed: true, outcome: "That question is gone." };
  const [on, claude] = await Promise.all([orgOn().catch(() => false), runsOn(q.agent_id).then((r) => r.on === "claude")]);
  const gate = followUpGate(q, { claude, orgOn: on, controls: controlsOn() });
  if (!gate.run || q.choice == null) return { outcome: gate.run ? "Already followed up." : gate.why };
  const byOwner = q.state === "answered";
  const note = answerNote(q, q.choice, byOwner);
  try {
    const res = await withRun(q.agent_id, ANSWER_TRIGGER, async (runId, memory) => {
      // claimed once: a second job for the same question finds follow_run set and stops here
      const { data } = await db().from("questions").update({ follow_run: runId }).eq("id", q.id).is("follow_run", null).select("id");
      if (!data?.length) return { status: "skipped", summary: "Already followed up." };
      return runBuilt(q.agent_id, { runId, memory, origin, answer: { from: "the owner", note }, askable: gate.askable });
    }, q.run_id ? { parent: q.run_id } : {});
    return { outcome: res.summary.slice(0, 900), runId: res.runId };
  } catch (e) {
    return { failed: true, outcome: (e instanceof Error ? e.message : String(e)).slice(0, 900) };
  }
}
