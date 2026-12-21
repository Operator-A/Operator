"use server";
// The thinking model switcher's one action (docs/thinking-model.md, decided 2026-12-21): the owner picks the model and the
// effort OPERATOR thinks with. Owner only, checked first; a model on the list whose maker has a working key; logged on Audit.
// It grants nothing and changes no step, level, tool or cap.
import { revalidatePath } from "next/cache";
import { audit } from "@/core/audit";
import { readyModelIds, saveThinking } from "@/core/thinking";
import { effortOf, thinkingProblem, type Effort } from "@/core/thinking-rules";
import { MODEL_LIST, modelDef } from "@/integrations/models";
import type { ActionResult } from "./actions";
import { asRole } from "./data";

export async function thinkingSet(model: string, effort: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    const problem = thinkingProblem(model, effort, MODEL_LIST.map((m) => m.id), await readyModelIds());
    if (problem) return { ok: false, text: problem };
    await saveThinking({ model, effort: effort as Effort, by: me.email });
    await audit(me, "thinking_model", model, { effort });
    revalidatePath("/", "layout");
    return { ok: true, text: `OPERATOR thinks with ${modelDef(model)?.label ?? model}, ${effortOf(effort as Effort).label}, from the next reply.` };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : String(e) };
  }
}
