import "server-only";
// Did it help and the Monday card's week (docs/learning.md, slice 3): reads for kept lessons only (at most EFFECT.max), one
// query per table, and the week's counts. Kept apart from core/learning.ts, the evidence read, which runs only with a work run
// (docs/speed.md rule 16). The numbers are worked out in core/learning-rules.ts. core/gateway and integrations never import
// this file (lint): before → after is information for a person, never authority.
import { db } from "@/core/db";
import { orgTz } from "@/core/tz";
import { getGoals } from "@/core/goals";
import { readingsFor } from "@/core/goal-readings";
import { readScore } from "@/core/scoreboard-rules";
import { cardSpan, lessonEffect, type EffectView } from "@/core/learning-rules";
import { effectWindow, numberFor, ratingsAt, type KeptLesson } from "@/core/learning-effect-rules";

export type { KeptLesson } from "@/core/learning-effect-rules";

/** Row limits for the window's reads. Hitting one means the before → after can't be trusted, so it reads as unreadable. */
const ROWS = { drafts: 3000, ratings: 200, runs: 4000 } as const;

/**
 * Before → after for each kept lesson, by lesson id. Two rounds, one query per table: decided drafts, run ratings and the
 * agents' numbers, over one window (14 days before the oldest Keep to 14 days after the newest); then the rated runs'
 * start times, the counted numbers of agents whose number comes from runs, and the goals and readings of agents whose
 * number is a goal. Throws when a read fails or is cut off, so the card says "Can't be read right now" rather than
 * something wrong.
 */
export async function effectsFor(lessons: readonly KeptLesson[], now = Date.now()): Promise<Record<string, EffectView>> {
  const w = effectWindow(lessons, now);
  if (!w) return {};
  const agents = [...new Set(w.list.map((l) => l.by))];
  const [from, to] = [new Date(w.from).toISOString(), new Date(w.to).toISOString()];
  const [tz, drafts, rated, scores] = await Promise.all([
    orgTz(),
    db().from("approvals").select("agent_id, status, decided_at").in("agent_id", agents).in("status", ["approved", "edited", "rejected"]).gte("decided_at", from).lte("decided_at", to).order("decided_at", { ascending: false }).limit(ROWS.drafts),
    // a rating is given at or after its run, so ratings updated since the window opened cover every rated run inside it
    db().from("reactions").select("agent_id, verdict, run_id").in("agent_id", agents).is("item_id", null).not("run_id", "is", null).gte("updated_at", from).order("updated_at", { ascending: false }).limit(ROWS.ratings),
    db().from("agents").select("id, score").in("id", agents),
  ]);
  if (drafts.error || rated.error || scores.error) throw new Error("Did it help can't be read");
  if ((drafts.data ?? []).length >= ROWS.drafts) throw new Error("Did it help can't be read: too many drafts in the window");
  const scoreOf = new Map(((scores.data ?? []) as { id: string; score: unknown }[]).map((r) => [r.id, readScore(r.score)]));
  const runAgents = agents.filter((a) => scoreOf.get(a)?.source === "run");
  const goalIds = [...new Set([...scoreOf.values()].flatMap((s) => (s?.source === "goal" ? [s.goalId] : [])))];
  const ratedRows = (rated.data ?? []) as { agent_id: string; verdict: string; run_id: string | null }[];
  const runIds = [...new Set(ratedRows.flatMap((r) => (r.run_id ? [r.run_id] : [])))];
  const [ratedRuns, runs, goals, readings] = await Promise.all([
    runIds.length ? db().from("agent_runs").select("id, started_at").in("id", runIds) : Promise.resolve({ data: [], error: null }),
    runAgents.length ? db().from("agent_runs").select("agent_id, started_at, trigger, status, metrics").in("agent_id", runAgents).eq("status", "ok").gte("started_at", from).lte("started_at", to).order("started_at", { ascending: false }).limit(ROWS.runs) : Promise.resolve({ data: [], error: null }),
    getGoals(goalIds),
    readingsFor(goalIds, from.slice(0, 10), { toDay: to.slice(0, 10), perGoal: 100 }),
  ]);
  if (ratedRuns.error || runs.error) throw new Error("Did it help can't be read");
  const runStart = new Map(((ratedRuns.data ?? []) as { id: string; started_at: string }[]).map((r) => [r.id, r.started_at]));
  const ratings = ratingsAt(ratedRows, runStart);
  const runRows = (runs.data ?? []) as Parameters<typeof numberFor>[1]["runs"];
  const goalById = new Map(goals.map((g) => [g.id, g]));
  const draftRows = ((drafts.data ?? []) as { agent_id: string; status: string; decided_at: string | null }[]).filter((d) => d.decided_at);
  const out: Record<string, EffectView> = {};
  for (const l of w.list) {
    const s = scoreOf.get(l.by) ?? null;
    const goal = s?.source === "goal" ? goalById.get(s.goalId) ?? null : null;
    out[l.id] = lessonEffect({
      keptAt: l.keptAt, now, tz,
      drafts: draftRows.filter((d) => d.agent_id === l.by).map((d) => ({ status: d.status, at: d.decided_at! })),
      ratings: ratings.filter((r) => r.agent_id === l.by),
      number: numberFor(s, { agentId: l.by, runs: runRows, goal, readings: goal ? readings[goal.id] ?? [] : [] }),
    });
  }
  return out;
}

/** The card's week in counts (runs finished, runs rated, drafts decided), each null when its table can't be read. */
export async function weekCounts(start: number, tz = "UTC"): Promise<{ runs: number | null; rated: number | null; decided: number | null }> {
  const { from, to } = cardSpan(start, tz);
  const [a, b] = [new Date(from).toISOString(), new Date(to).toISOString()];
  const [runs, rated, decided] = await Promise.all([
    db().from("agent_runs").select("id", { count: "exact", head: true }).eq("status", "ok").gte("started_at", a).lt("started_at", b),
    db().from("reactions").select("id", { count: "exact", head: true }).is("item_id", null).not("run_id", "is", null).gte("updated_at", a).lt("updated_at", b),
    db().from("approvals").select("id", { count: "exact", head: true }).in("status", ["approved", "edited", "rejected"]).gte("decided_at", a).lt("decided_at", b),
  ]);
  return { runs: runs.error ? null : runs.count ?? 0, rated: rated.error ? null : rated.count ?? 0, decided: decided.error ? null : decided.count ?? 0 };
}
