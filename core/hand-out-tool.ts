// Hand out work (docs/handoffs.md): the chat and hand-off tool that holds a plan. Code checks the plan against the
// chart and the caps after the run finishes (core/handoffs.ts); the tool itself starts nothing. Kept apart from
// core/avery-chat.ts so a hand-off run (core/handoffs.ts) can offer it to a head without an import cycle.
import type { ToolDef } from "@/core/tools/types";
import { HANDOFF_CAPS, HAND_OUT_CHAT_TOOL } from "@/core/handoff-rules";

export interface HeldPlan { rows: { agent: string; task: string }[] }

/** The tool: one call per agent directly under the caller, at most HANDOFF_CAPS.perRun. `heads` words it for the company seat. */
export function handOutTool(held: HeldPlan, reach: readonly { name: string }[], heads = true): ToolDef {
  const who = heads ? "a head directly under you on the org chart" : "an agent directly under you on the org chart";
  return {
    id: HAND_OUT_CHAT_TOOL, label: "Hand out work", detail: `Hands one task to ${who} (${reach.map((r) => r.name).join(", ") || "nobody yet"}). One call per agent, at most ${HANDOFF_CAPS.perRun}. Code checks each after you finish, then starts it or shows the person the plan`,
    kind: "report", group: "agents", trusted: true, needs: [], costUsd: 0,
    params: [
      { name: "agent", type: "text", maxLength: 60, description: "The agent's name, exactly as listed." },
      { name: "task", type: "text", maxLength: HANDOFF_CAPS.taskChars, multiline: true, description: "What to do, in plain words: what to look at and what to report back. Never an address, recipient or product to act on." },
    ],
    collect: (input, h) => {
      if (h.length >= HANDOFF_CAPS.perRun) return { problem: `at most ${HANDOFF_CAPS.perRun} hand-offs from one run` };
      if (!String(input.task ?? "").trim()) return { problem: "the task is empty" };
      return { row: input };
    },
    // the plan is saved after the run, with its cost known, so nothing is noted here
    deliver: async (o) => { held.rows = o.rows.map((r) => ({ agent: String(r.agent ?? ""), task: String(r.task ?? "") })); return ""; },
  };
}
