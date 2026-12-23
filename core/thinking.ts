import "server-only";
// The business's thinking model (docs/thinking-model.md, decided 2026-12-21): its policies row, read and saved through
// db(), and what OPERATOR's own thinking runs on now. The rules are in core/thinking-rules.ts.
import { db } from "@/core/db";
import { modelReady, NO_MODEL_KEYS } from "@/core/agent-spec";
import { DRAFT_MODELS } from "@/core/job-draft-rules";
import { THINKING_KEY, THINKING_START, effortOf, readThinking, thinkingOrder, type Thinking } from "@/core/thinking-rules";
import { modelKeysReady } from "@/integrations/mcp";
import { MODEL_LIST } from "@/integrations/models";

/** The saved setting; the start when nothing is saved or the row can't be read. */
export async function thinkingSetting(): Promise<Thinking> {
  const { data, error } = await db().from("policies").select("value_json").eq("key", THINKING_KEY).maybeSingle();
  if (error) return THINKING_START;
  return readThinking((data as { value_json?: unknown } | null)?.value_json);
}

/** Saves the owner's pick. The caller has checked the owner and the pick (thinkingProblem). */
export async function saveThinking(s: Thinking): Promise<void> {
  const value = { model: s.model, effort: s.effort, at: new Date().toISOString(), by: s.by ?? "" };
  const { error } = await db().from("policies").upsert({ key: THINKING_KEY, value_json: value, updated_at: value.at });
  if (error) throw new Error(error.message);
}

/** Listed models whose maker has a key saved and not paused (Claude counts as ready; its key is checked at the turn). */
export async function readyModelIds(): Promise<string[]> {
  const keys = await modelKeysReady().catch(() => NO_MODEL_KEYS);
  return MODEL_LIST.filter((m) => modelReady(m.id, keys)).map((m) => m.id);
}

export interface ThinkingNow {
  setting: Thinking;
  /** Ready models in the order OPERATOR's own thinking tries them, the pick first. */
  order: string[];
  /** The model OPERATOR thinks with now, or null when none is ready. */
  model: string | null;
  /** The effort sent to the model. */
  wire: "low" | "medium" | "high";
}

/** The setting and what it means now. `ready` may be passed when the caller already read it. */
export async function thinkingNow(ready?: readonly string[]): Promise<ThinkingNow> {
  const [setting, r] = await Promise.all([thinkingSetting().catch(() => THINKING_START), ready ? Promise.resolve([...ready]) : readyModelIds()]);
  const order = thinkingOrder(setting, r, DRAFT_MODELS);
  return { setting, order, model: order[0] ?? null, wire: effortOf(setting.effort).wire };
}
