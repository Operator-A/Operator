import "server-only";
// The learning loop's reads (docs/learning.md, slice 1): what happened to an agent's work since its previous work
// run, gathered in one parallel round (one query per table) beside loadMemory, never on a page load. The words are
// written in code by core/learning-rules.ts. Only work runs (cron, manual, chain, event, project) get it.
// core/gateway and integrations never import this file (lint): evidence is information for the agent, never authority.
import { db } from "@/core/db";
import { orgTz } from "@/core/tz";
import { listGoals } from "@/core/goals";
import { readingsFor } from "@/core/goal-readings";
import { measureOf } from "@/core/goal-rules";
import { goalNumberView, readScore, runNumberView, type RunRow } from "@/core/scoreboard-rules";
import { WORK_TRIGGERS, evidenceSince, gatherEvidence, type Evidence, type EvidenceIn } from "@/core/learning-rules";

const WORK = [...WORK_TRIGGERS];

/** Its number's latest reading in code's words, or null with no number, no reading or a read that failed. */
async function numberNow(agentId: string, runs: readonly RunRow[], tz: string, now: number): Promise<EvidenceIn["number"]> {
  const { data, error } = await db().from("agents").select("score").eq("id", agentId).maybeSingle();
  if (error || !data) return null;
  const s = readScore((data as { score?: unknown }).score);
  if (!s) return null;
  if (s.source === "run") {
    const v = runNumberView(s, runs, tz, now);
    const last = runs.find((r) => r.status === "ok" && r.metrics && typeof r.metrics === "object" && s.key in (r.metrics as Record<string, unknown>));
    return v.value != null && last ? { label: v.label, value: v.value, word: v.word, at: last.at } : null;
  }
  const g = (await listGoals())?.find((x) => x.id === s.goalId) ?? null;
  if (!g) return null;
  const readings = (await readingsFor([g.id], new Date(now - 31 * 864e5).toISOString().slice(0, 10)))[g.id] ?? [];
  const v = goalNumberView(s, { title: g.title, target: g.target, unit: measureOf(g.measure)?.unit ?? "count", paused: g.state === "paused" }, readings, tz, now);
  const last = readings[readings.length - 1];
  return v.value != null && last ? { label: v.label, value: v.value, word: v.word, at: `${last.day}T12:00:00Z` } : null;
}

/**
 * What happened since this agent's previous finished work run (the run now starting is still running, so it never
 * counts), newest first, capped in code. Throws when a table can't be read; loadMemory leaves the block out then.
 */
export async function evidenceFor(agentId: string, now = Date.now()): Promise<Evidence[]> {
  const [tz, prev] = await Promise.all([
    orgTz(),
    db().from("agent_runs").select("started_at").eq("agent_id", agentId).in("trigger", WORK).in("status", ["ok", "failed"]).lt("started_at", new Date(now).toISOString())
      .order("started_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (prev.error) throw new Error("runs can't be read");
  const since = evidenceSince((prev.data as { started_at?: string } | null)?.started_at ?? null, now);
  // a number counted from runs needs 30 days of them; drafts, ratings and failures only since the previous work run
  const month = new Date(now - 31 * 864e5).toISOString();
  const [drafts, rated, runs] = await Promise.all([
    db().from("approvals").select("id, title, status, reject_reason, decided_at").eq("agent_id", agentId).in("status", ["approved", "edited", "rejected", "expired"]).gte("decided_at", since).order("decided_at", { ascending: false }).limit(20),
    db().from("reactions").select("run_id, verdict, text, updated_at").eq("agent_id", agentId).is("item_id", null).gte("updated_at", since).order("updated_at", { ascending: false }).limit(20),
    db().from("agent_runs").select("id, trigger, status, started_at, error, cost_usd, metrics").eq("agent_id", agentId).gte("started_at", month).order("started_at", { ascending: false }).limit(400),
  ]);
  if (drafts.error || rated.error || runs.error) throw new Error("evidence can't be read");
  const runRows = (runs.data ?? []) as { id: string; trigger: string; status: string; started_at: string; error: string | null; cost_usd: number | null; metrics: unknown }[];
  const asRunRows: RunRow[] = runRows.map((r) => ({ at: r.started_at, trigger: r.trigger, status: r.status, costUsd: Number(r.cost_usd ?? 0), metrics: r.metrics }));
  const number = await numberNow(agentId, asRunRows, tz, now).catch(() => null);
  return gatherEvidence({
    now, tz,
    drafts: (drafts.data ?? []).map((d) => ({ id: String(d.id), title: (d.title as string | null) ?? null, status: String(d.status), reason: (d.reject_reason as string | null) ?? null, at: (d.decided_at as string | null) ?? null })),
    ratings: (rated.data ?? []).map((r) => ({ runId: (r.run_id as string | null) ?? null, verdict: String(r.verdict), text: (r.text as string | null) ?? null, at: String(r.updated_at) })),
    // its number's latest reading shows even when it is older than the previous run: it is where the number stands now
    number,
    failed: runRows.filter((r) => r.status === "failed" && WORK_TRIGGERS.has(r.trigger) && r.started_at >= since).map((r) => ({ id: r.id, at: r.started_at, error: r.error })),
  });
}
