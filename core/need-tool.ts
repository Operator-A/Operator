// Needs a tool (docs/needs.md, slice 1): the agent's `need_tool`, built for one run. Each call is checked in code against
// the menu (core/need-rules.ts) and held; nothing is written during the run. After a run that finishes, code saves the
// needs on the run (agent_runs.needs), and the caller (core/projects.ts) sends a project task back to To do with them.
// Not a gateway action: it sends nothing and gives nothing. Its name and inputs never change between runs.
import type { ToolDef } from "@/core/tools/types";
import { NEED_CAPS, NEED_TOOL, checkNeed, readNeeds, type Need } from "@/core/need-rules";
import { db } from "@/core/db";

export interface HeldNeeds { needs: Need[] }

export function needTool(menu: ReadonlySet<string>, held: HeldNeeds): ToolDef {
  return {
    id: NEED_TOOL, label: "Name a tool you need",
    detail: `Names one tool you need and don't have, exactly as listed in your rules, or none when nothing listed can do it, with one line on what you would do with it. At most ${NEED_CAPS.perRun}. The owner sees it and can give it to you; it gives you nothing by itself`,
    kind: "report", group: "desk", trusted: true, needs: [], costUsd: 0,
    params: [
      { name: "tool", type: "text", maxLength: 60, description: "The tool's name exactly as listed, or none." },
      { name: "why", type: "text", maxLength: NEED_CAPS.whyChars, description: `What you would do with it, in one line of at most ${NEED_CAPS.whyChars} characters.` },
    ],
    collect: (input, h) => { const r = checkNeed(input, menu, h); return "row" in r ? { row: { tool: r.row.tool, why: r.row.why } } : r; },
    deliver: async (o, ctx) => {
      held.needs = readNeeds(o.rows);
      if (!held.needs.length || !ctx.runId) return held.needs.length ? "" : "no need";
      const { error } = await db().from("agent_runs").update({ needs: held.needs }).eq("id", ctx.runId);
      // before the migration the needs still move the task (core/projects.ts); only the run's copy is missing
      return error ? `needs not saved on the run: ${error.message.slice(0, 80)}` : `${held.needs.length} named`;
    },
  };
}
