import "server-only";
// The learning loop's reads (docs/learning.md, slice 1): what happened to an agent's work since its previous work
// run, read in one parallel round (one query per table)
// beside loadMemory, never on a page load. The words are written in code by core/learning-rules.ts. Only work runs
// (EVIDENCE_TRIGGERS) get it. core/gateway and integrations never import this file (lint): evidence is information for
// the agent, never authority.
import { db } from "@/core/db";
import { orgTz } from "@/core/tz";
import { readScore, runNumberView, type RunRow } from "@/core/scoreboard-rules";
import { MAX_LOOK_DAYS, evidenceSince, failedWorkRuns, gatherEvidence, previousWorkRun, type Evidence, type EvidenceIn, type RunSeen } from "@/core/learning-rules";
import { editSummary, readDiff } from "@/core/edit-rules";

/** Runs read at most, as the agent page reads for its number (dashboard/agentPage.ts). */
const RUN_CAP = 1000;

/** Its number's latest reading in code's words, or null with no number, no reading or a read that failed. */
async function numberNow(score: unknown, runs: readonly RunRow[], tz: string, now: number): Promise<EvidenceIn["number"]> {
  const s = readScore(score);
  if (!s) return null;
  const v = runNumberView(s, runs, tz, now);
  const last = runs.find((r) => r.status === "ok" && r.metrics && typeof r.metrics === "object" && s.key in (r.metrics as Record<string, unknown>));
  return v.value != null && last ? { label: v.label, value: v.value, word: v.word, at: last.at } : null;
}

/**
 * What happened since this agent's previous finished work run (the run now starting is still running, so it never
 * counts), newest first, capped in code. Throws when a table can't be read; loadMemory leaves the block out then.
 */
export async function evidenceFor(agentId: string, now = Date.now()): Promise<Evidence[]> {
  // the furthest back it ever looks; rows are filtered to the previous work run in code, so it's one round
  const floor = new Date(now - MAX_LOOK_DAYS * 864e5).toISOString();
  // a number counted from runs needs 30 days of them
  const month = new Date(now - 31 * 864e5).toISOString();
  const [tz, drafts, rated, runs, agent] = await Promise.all([
    orgTz(),
    db().from("approvals").select("id, title, status, reject_reason, decided_at, edit_diff").eq("agent_id", agentId).in("status", ["approved", "edited", "rejected", "expired", "sent_back"]).gte("decided_at", floor).lte("decided_at", new Date(now).toISOString()).order("decided_at", { ascending: false }).limit(40),
    // a run's own rating only: a Reject with words is a reaction on the card (no run), already counted as the turned-down draft
    db().from("reactions").select("run_id, verdict, text, updated_at").eq("agent_id", agentId).is("item_id", null).not("run_id", "is", null).gte("updated_at", floor).lte("updated_at", new Date(now).toISOString()).order("updated_at", { ascending: false }).limit(40),
    // mem: whether the run loaded memory, which only the agent doing its job does (never a chain's Ask a model step)
    db().from("agent_runs").select("id, trigger, status, started_at, error, cost_usd, metrics, mem:memory_json->>budget").eq("agent_id", agentId).gte("started_at", month).order("started_at", { ascending: false }).limit(RUN_CAP),
    db().from("agents").select("score").eq("id", agentId).maybeSingle(),
  ]);
  if (drafts.error || rated.error || runs.error) throw new Error("evidence can't be read");
  const runRows = (runs.data ?? []) as unknown as (RunSeen & { cost_usd: number | null; metrics: unknown })[];
  const since = evidenceSince(previousWorkRun(runRows, now), now);
  const asRunRows: RunRow[] = runRows.map((r) => ({ at: r.started_at, trigger: r.trigger, status: r.status, costUsd: Number(r.cost_usd ?? 0), metrics: r.metrics }));
  const number = agent.error ? null : await numberNow((agent.data as { score?: unknown } | null)?.score, asRunRows, tz, now).catch(() => null);
  const from = Date.parse(since);
  const after = (at: string | null) => !!at && Date.parse(at) >= from;
  return gatherEvidence({
    now, tz,
    drafts: (drafts.data ?? []).filter((d) => after(d.decided_at as string | null)).map((d) => ({ id: String(d.id), title: (d.title as string | null) ?? null, status: String(d.status), reason: (d.reject_reason as string | null) ?? null, at: (d.decided_at as string | null) ?? null, edit: d.status === "edited" ? editSummary(readDiff(d.edit_diff)) || null : null })),
    ratings: (rated.data ?? []).filter((r) => after(r.updated_at as string)).map((r) => ({ runId: (r.run_id as string | null) ?? null, verdict: String(r.verdict), text: (r.text as string | null) ?? null, at: String(r.updated_at) })),
    // its number's latest reading shows even when it is older than the previous run: it is where the number stands now
    number,
    failed: failedWorkRuns(runRows, since),
  });
}
