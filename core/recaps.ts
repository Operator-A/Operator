import "server-only";
// Run recaps (docs/run-recaps.md, slices 1 to 3): what a run's recap is made from, read in one parallel round: each step's run
// metrics (the numbers code copied from tools) and the approval cards its tool steps made. The recap itself is worked out
// in core/recap-rules.ts. Reads only, through db(), so only this business's rows.
import { db } from "@/core/db";
import { isUuid } from "@/core/job-rules";
import { hasRecap, recapCard, recapOf, runNumbers, type RecapCard, type RecapInput, type RunNumber } from "@/core/recap-rules";
import { TREND, type RecapLayout } from "@/core/recap-layout-rules";
import { fileLinks } from "@/core/job-files";
import type { JobStep } from "@/core/jobmap-rules";

/** Metrics by agent run id, and cards by action id, for a run's step rows. Empty parts when a read fails. */
export async function recapReads(rows: readonly { agent_run_id: string | null; action_ids: readonly string[] }[]): Promise<{
  metrics: Record<string, unknown>;
  /** Claude task artifacts by agent run id, from the same read (Claude task artifacts slice 2). */
  artifacts: Record<string, unknown>;
  cards: Record<string, { title: string; preview: unknown; status: string }>;
}> {
  const runIds = [...new Set(rows.flatMap((r) => (r.agent_run_id && isUuid(r.agent_run_id) ? [r.agent_run_id] : [])))];
  const actionIds = [...new Set(rows.flatMap((r) => r.action_ids.filter(isUuid)))].slice(0, 300);
  const [m, a] = await Promise.all([
    runIds.length ? db().from("agent_runs").select("id, metrics, artifacts:claude_session->artifacts").in("id", runIds) : Promise.resolve({ data: [], error: null }),
    actionIds.length ? db().from("agent_actions").select("id, status, approvals(title, preview)").in("id", actionIds) : Promise.resolve({ data: [], error: null }),
  ]);
  const metrics: Record<string, unknown> = {};
  const artifacts: Record<string, unknown> = {};
  for (const r of (m.error ? [] : m.data ?? []) as { id: string; metrics: unknown; artifacts?: unknown }[]) {
    metrics[r.id] = r.metrics;
    if (r.artifacts != null) artifacts[r.id] = r.artifacts;
  }
  const cards: Record<string, { title: string; preview: unknown; status: string }> = {};
  for (const r of (a.error ? [] : a.data ?? []) as { id: string; status: string; approvals: unknown }[]) {
    const ap = (Array.isArray(r.approvals) ? r.approvals[0] : r.approvals) as { title?: string; preview?: unknown } | null;
    cards[r.id] = { title: ap?.title ?? "A card", preview: ap?.preview ?? null, status: r.status };
  }
  return { metrics, artifacts, cards };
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

type StepIn = RecapInput["rows"][number] & { run_id: string };
interface RunIn { id: string; job_id: string; practice: boolean; state: string; steps: JobStep[]; spent_usd: number; started_at: string; ended_at: string | null; summary?: unknown }
const STEP_COLS = "run_id, key, idx, state, output, value, previews, action_ids, agent_run_id, cost_usd, started_at, ended_at";
const MAX_CARDS = 100;

/**
 * The recap of many ended runs as one row each (slice 3: the runs list and the Overview): headline and thumbnail. Steps
 * (unless the caller already read them), metrics, cards and files are each one query for every run at once, then one batch
 * of signed links for the pictures shown. Trends are left out (a row shows no chart). Empty when a read fails.
 */
export async function recapCards(runs: readonly RunIn[], layouts: Readonly<Record<string, RecapLayout | null>>, have?: ReadonlyMap<string, readonly StepIn[]>): Promise<Record<string, RecapCard>> {
  const ended = runs.filter((r) => hasRecap(r) && isUuid(r.id)).slice(0, MAX_CARDS);
  if (!ended.length) return {};
  const ids = ended.map((r) => r.id);
  let rows: StepIn[];
  if (have && ids.every((id) => have.has(id))) rows = ids.flatMap((id) => [...(have.get(id) ?? [])]);
  else {
    const { data, error } = await db().from("job_map_steps").select(STEP_COLS).in("run_id", ids);
    if (error) return {};
    rows = ((data ?? []) as Record<string, unknown>[]).map((x) => ({ ...(x as unknown as StepIn), action_ids: Array.isArray(x.action_ids) ? (x.action_ids as string[]) : [], cost_usd: Number(x.cost_usd ?? 0) || 0 }));
  }
  const [reads, f] = await Promise.all([
    recapReads(rows),
    db().from("job_files").select("id, run_id, step_key, path, name, kind").in("run_id", ids).order("created_at").limit(2000),
  ]);
  // before the job_files migration a run simply has no files
  const fileRows = (f.error ? [] : f.data ?? []) as { id: string; run_id: string; step_key: string; path: string; name: string; kind: string }[];
  const out: Record<string, RecapCard> = {};
  for (const run of ended) {
    const files: Record<string, { id: string; name: string; kind: string; url: string | null }[]> = {};
    for (const x of fileRows) if (x.run_id === run.id) (files[x.step_key] ??= []).push({ id: x.id, name: x.name, kind: x.kind, url: null });
    const recap = recapOf({ map: Array.isArray(run.steps) ? run.steps : [], rows: rows.filter((r) => r.run_id === run.id), practice: run.practice, spentUsd: run.spent_usd, startedAt: run.started_at, endedAt: run.ended_at,
      metrics: reads.metrics, artifacts: reads.artifacts, cards: reads.cards, files, layout: layouts[run.job_id] ?? null, summary: run.summary });
    out[run.id] = recapCard(recap);
  }
  // one batch of short links, only for the pictures a row shows
  const path = new Map(fileRows.map((x) => [x.id, x.path]));
  const shown = Object.values(out).flatMap((c) => (c.thumb?.kind === "picture" && path.has(c.thumb.id) ? [path.get(c.thumb.id)!] : []));
  const links = shown.length ? await fileLinks(shown).catch(() => new Map<string, string | null>()) : new Map<string, string | null>();
  for (const c of Object.values(out)) if (c.thumb?.kind === "picture") c.thumb.url = links.get(path.get(c.thumb.id) ?? "") ?? null;
  return out;
}
