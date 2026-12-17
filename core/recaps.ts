import "server-only";
// Run recaps (docs/run-recaps.md, slice 1): what a run's recap is made from, read in one parallel round: each step's run
// metrics (the numbers code copied from tools) and the approval cards its tool steps made. The recap itself is worked out
// in core/recap-rules.ts. Reads only, through db(), so only this business's rows.
import { db } from "@/core/db";
import { isUuid } from "@/core/job-rules";

/** Metrics by agent run id, and cards by action id, for a run's step rows. Empty parts when a read fails. */
export async function recapReads(rows: readonly { agent_run_id: string | null; action_ids: readonly string[] }[]): Promise<{
  metrics: Record<string, unknown>;
  cards: Record<string, { title: string; preview: unknown; status: string }>;
}> {
  const runIds = [...new Set(rows.flatMap((r) => (r.agent_run_id && isUuid(r.agent_run_id) ? [r.agent_run_id] : [])))];
  const actionIds = [...new Set(rows.flatMap((r) => r.action_ids.filter(isUuid)))].slice(0, 300);
  const [m, a] = await Promise.all([
    runIds.length ? db().from("agent_runs").select("id, metrics").in("id", runIds) : Promise.resolve({ data: [], error: null }),
    actionIds.length ? db().from("agent_actions").select("id, status, approvals(title, preview)").in("id", actionIds) : Promise.resolve({ data: [], error: null }),
  ]);
  const metrics: Record<string, unknown> = {};
  for (const r of (m.error ? [] : m.data ?? []) as { id: string; metrics: unknown }[]) metrics[r.id] = r.metrics;
  const cards: Record<string, { title: string; preview: unknown; status: string }> = {};
  for (const r of (a.error ? [] : a.data ?? []) as { id: string; status: string; approvals: unknown }[]) {
    const ap = (Array.isArray(r.approvals) ? r.approvals[0] : r.approvals) as { title?: string; preview?: unknown } | null;
    cards[r.id] = { title: ap?.title ?? "A card", preview: ap?.preview ?? null, status: r.status };
  }
  return { metrics, cards };
}
