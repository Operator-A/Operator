// Answer cards (docs/inbox.md, inbox slice 2): the agent's two tools, built for one run of an agent whose Can do row
// "Ask you questions" is Allow (core/built.ts). Not gateway actions: neither sends anything outside the business.
// Each call is checked in code and held; code saves them only after a run that finishes (core/questions.ts), where
// the caps are checked again against the database. Their names, words and inputs never change between runs or a long
// run's hops (the model's tool list must stay the same); only what `collect` checks against comes from this run.
import type { ToolDef } from "@/core/tools/types";
import { ASK_TOOL, QUESTION_CAPS, WITHDRAW_TOOL, cleanQuestion, sameText, shortId, type QuestionRow } from "@/core/question-rules";
import { saveQuestions, withdrawQuestions } from "@/core/questions";

type Open = readonly Pick<QuestionRow, "id" | "question">[];

/** Ask the owner: one question per call, at most QUESTION_CAPS.perRun a run, and refused at once when it can't be saved. */
export function askOwnerTool(open: Open): ToolDef {
  return {
    id: ASK_TOOL, label: "Ask the owner", detail: `Asks the owner one short question with ${QUESTION_CAPS.minOptions} to ${QUESTION_CAPS.maxOptions} options and the one you take if nobody answers in time. Saved after you finish; their answer (or your default) starts one more run of you. Never for approving a send, never naming an address, link or product to act on`,
    // the desk group: it is the agent's own working tool, never a report filed for the owner
    kind: "report", group: "desk", trusted: true, needs: [], costUsd: 0,
    params: [
      { name: "question", type: "text", maxLength: QUESTION_CAPS.questionChars, description: `The question, at most ${QUESTION_CAPS.questionChars} characters, so it reads on a phone.` },
      { name: "options", type: "text", maxLength: QUESTION_CAPS.maxOptions * (QUESTION_CAPS.optionChars + 3), description: `${QUESTION_CAPS.minOptions} to ${QUESTION_CAPS.maxOptions} short answers split with |, each at most ${QUESTION_CAPS.optionChars} characters, like: Restock now | Wait for January` },
      { name: "default", type: "int", min: 1, max: QUESTION_CAPS.maxOptions, default: 1, description: "The number of the option you take if nobody answers, counting from 1." },
      { name: "hours", type: "int", min: QUESTION_CAPS.minHours, max: QUESTION_CAPS.maxHours, default: QUESTION_CAPS.startHours, description: "How long to wait for an answer, in hours." },
      { name: "why", type: "text", maxLength: QUESTION_CAPS.whyChars, optional: true, description: "What the owner needs to know to answer, in a sentence or two." },
    ],
    collect: (input, held) => {
      if (held.length >= QUESTION_CAPS.perRun) return { problem: `at most ${QUESTION_CAPS.perRun} questions a run` };
      const q = cleanQuestion(input);
      if ("problem" in q) return q;
      if (open.some((o) => sameText(o.question, q.question)) || held.some((h) => sameText(String(h.question), q.question))) return { problem: "you already asked this and it is still open" };
      if (open.length + held.length >= QUESTION_CAPS.openPerAgent) return { problem: `you have ${open.length} questions open, the most at once with this one; withdraw one first or wait for an answer` };
      return { row: questionRow(q) };
    },
    deliver: async (o, ctx) => (o.rows.length ? saveQuestions(ctx.agentId, ctx.runId ?? null, o.rows) : "no question"),
  };
}

/** The held row, in the shape cleanQuestion reads again when it is saved. */
export const questionRow = (q: { question: string; why: string | null; options: string[]; dflt: number; hours: number }) =>
  ({ question: q.question, why: q.why ?? "", options: q.options.join("|"), default: q.dflt + 1, hours: q.hours });

/** Withdraw one of its own open questions, named by the short id shown in its rules. Offered whenever Ask the owner is. */
export function withdrawTool(open: Open): ToolDef {
  return {
    id: WITHDRAW_TOOL, label: "Withdraw a question", detail: "Takes back one of your own open questions to the owner when you no longer need the answer, by the short id shown in brackets with it. Done after you finish",
    kind: "report", group: "desk", trusted: true, needs: [], costUsd: 0,
    params: [{ name: "question", type: "text", maxLength: 8, description: "The question's short id, as shown in brackets." }],
    collect: (input, held) => {
      const id = String(input.question ?? "").replace(/[[\]\s]/g, "");
      if (!open.some((q) => shortId(q.id) === id)) return { problem: open.length ? "that isn't one of your open questions" : "you have no open questions" };
      if (held.some((h) => h.question === id)) return { problem: "already withdrawn this run" };
      return { row: { question: id } };
    },
    deliver: async (o, ctx) => (o.rows.length ? withdrawQuestions(ctx.agentId, o.rows.map((r) => String(r.question))) : "no question withdrawn"),
  };
}
