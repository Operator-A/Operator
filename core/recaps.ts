import "server-only";
// Run recaps (docs/run-recaps.md, slices 1 and 2): what a run's recap is made from, read in one parallel round: each step's run
// metrics (the numbers code copied from tools) and the approval cards its tool steps made. The recap itself is worked out
// in core/recap-rules.ts. Reads only, through db(), so only this business's rows.
import { db } from "@/core/db";
import { isUuid } from "@/core/job-rules";
import { runNumbers, type RunNumber } from "@/core/recap-rules";
import { TREND } from "@/core/recap-layout-rules";
import type { JobStep } from "@/core/jobmap-rules";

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

/**
 * A job's ended runs before `before` (or its latest), newest last, at most `limit`, each with the numbers it has (run recaps
 * slice 2: trends and "vs last run" compare the same keys). Three reads, each one query for every run at once; empty when one
 * fails, so a recap still shows without its trends.
 */
export async function runsNumbers(jobId: string, x: { before?: string; limit: number }): Promise<{ at: string; numbers: RunNumber[] }[]> {
  if (!isUuid(jobId)) return [];
  let q = db().from("job_map_runs").select("id, steps, started_at").eq("job_id", jobId).neq("state", "running").order("started_at", { ascending: false }).limit(Math.max(1, Math.min(x.limit, TREND.runs)));
  if (x.before) q = q.lt("started_at", x.before);
  const { data: runs, error } = await q;
  if (error || !runs?.length) return [];
  const list = runs as { id: string; steps: JobStep[]; started_at: string }[];
  const { data: rows, error: e2 } = await db().from("job_map_steps").select("run_id, key, state, value, agent_run_id").in("run_id", list.map((r) => r.id));
  if (e2) return [];
  const steps = (rows ?? []) as { run_id: string; key: string; state: string; value: number | null; agent_run_id: string | null }[];
  const agentIds = [...new Set(steps.flatMap((r) => (r.agent_run_id && isUuid(r.agent_run_id) ? [r.agent_run_id] : [])))];
  const { data: ms, error: e3 } = agentIds.length ? await db().from("agent_runs").select("id, metrics").in("id", agentIds) : { data: [], error: null };
  if (e3) return [];
  const metrics: Record<string, unknown> = Object.fromEntries(((ms ?? []) as { id: string; metrics: unknown }[]).map((m) => [m.id, m.metrics]));
  return list.reverse().map((r) => ({ at: r.started_at, numbers: runNumbers(Array.isArray(r.steps) ? r.steps : [], steps.filter((s) => s.run_id === r.id), metrics) }));
}
