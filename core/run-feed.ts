// The run feed's one read (run feed slice 1, decided 2026-12-18): the tool calls of a run's step runs (run_steps), in one
// query inside the job page's read round. Only which tool and whether it worked are read, never a call's inputs or
// outputs, but for the one line code wrote about a do_math calculation (core/step-math-rules.ts). The feed itself is made from rows in code (core/run-feed-rules.ts).
import { db } from "@/core/db";
import { MATH } from "@/core/result-pages";
import type { FeedCall } from "@/core/run-feed-rules";

/** At most this many tool calls are read for one run's feed. */
const MAX_CALLS = 600;

/** Each step run's tool calls, in order, by agent run id. */
export async function feedCalls(agentRunIds: readonly string[]): Promise<Record<string, FeedCall[]>> {
  const ids = [...new Set(agentRunIds)].filter(Boolean).slice(0, 80);
  if (!ids.length) return {};
  const { data, error } = await db().from("run_steps").select("run_id, kind, tool, ok, said:input->>said").in("run_id", ids).eq("kind", "tool").order("idx").limit(MAX_CALLS);
  if (error) return {};
  const out: Record<string, FeedCall[]> = {};
  for (const r of (data ?? []) as { run_id: string; kind: string; tool: string | null; ok: boolean; said: string | null }[]) (out[r.run_id] ??= []).push({ kind: r.kind, tool: r.tool, ok: r.ok, ...(r.tool === MATH && r.ok && r.said ? { said: r.said } : {}) });
  return out;
}
