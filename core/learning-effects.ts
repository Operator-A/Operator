import "server-only";
// Did it help and the Monday card's week (docs/learning.md, slice 3): reads for kept lessons only (at most EFFECT.max), one
// query per table, and the week's counts. Kept apart from core/learning.ts, the evidence read, which runs only with a work run
// (docs/speed.md rule 16). The numbers are worked out in core/learning-rules.ts. core/gateway and integrations never import
// this file (lint): before → after is information for a person, never authority.
import { db } from "@/core/db";
import { orgTz } from "@/core/tz";
import { getGoal } from "@/core/goals";
import { readingsFor } from "@/core/goal-readings";
import { fmt, goalShape, measureOf } from "@/core/goal-rules";
import { goalLight, light, readScore, workRun } from "@/core/scoreboard-rules";
import { metricWord } from "@/core/widget-rules";
import { EFFECT, cardSpan, lessonEffect, type EffectIn, type EffectView } from "@/core/learning-rules";

/** A kept lesson to weigh: whose work it is measured on (the agent that suggested it) and when a person kept it. */
export interface KeptLesson { id: string; by: string; keptAt: number }

/**
 * Before → after for each kept lesson, by lesson id. One round: decided drafts, run ratings and the numbers of the agents
 * involved, from 14 days before the oldest Keep; then the goals' readings for agents whose number is a goal. A lesson
 * whose rows can't be read is left out (the card then says nothing about it rather than something wrong).
 */
export async function effectsFor(lessons: readonly KeptLesson[], now = Date.now()): Promise<Record<string, EffectView>> {
  const list = lessons.filter((l) => Number.isFinite(l.keptAt) && /^[0-9a-f-]{36}$/i.test(l.by)).slice(0, EFFECT.max);
  if (!list.length) return {};
  const agents = [...new Set(list.map((l) => l.by))];
  const from = new Date(Math.min(...list.map((l) => l.keptAt)) - EFFECT.days * 864e5).toISOString();
  const [tz, drafts, rated, scores, runs] = await Promise.all([
    orgTz(),
    db().from("approvals").select("agent_id, status, decided_at").in("agent_id", agents).in("status", ["approved", "edited", "rejected"]).gte("decided_at", from).limit(3000),
    db().from("reactions").select("agent_id, verdict, updated_at").in("agent_id", agents).is("item_id", null).not("run_id", "is", null).gte("updated_at", from).limit(3000),
    db().from("agents").select("id, score").in("id", agents),
    db().from("agent_runs").select("agent_id, started_at, trigger, status, metrics").in("agent_id", agents).eq("status", "ok").gte("started_at", from).order("started_at").limit(4000),
  ]);
  if (drafts.error || rated.error) throw new Error("Did it help can't be read");
  const scoreOf = new Map(((scores.data ?? []) as { id: string; score: unknown }[]).map((r) => [r.id, readScore(r.score)]));
  // goals' readings, for agents whose number is one of their department's goals
  const goalIds = [...new Set([...scoreOf.values()].flatMap((s) => (s?.source === "goal" ? [s.goalId] : [])))];
  const [goals, readings] = await Promise.all([
    Promise.all(goalIds.map((id) => getGoal(id).catch(() => null))),
    goalIds.length ? readingsFor(goalIds, from.slice(0, 10)).catch(() => ({} as Awaited<ReturnType<typeof readingsFor>>)) : Promise.resolve({} as Awaited<ReturnType<typeof readingsFor>>),
  ]);
  const goalById = new Map(goals.filter((g): g is NonNullable<typeof g> => !!g).map((g) => [g.id, g]));
  const numberOf = (agentId: string): EffectIn["number"] => {
    const s = scoreOf.get(agentId);
    if (!s) return null;
    if (s.source === "run") {
      const points = ((runs.data ?? []) as { agent_id: string; started_at: string; trigger: string; status: string; metrics: unknown }[])
        .filter((r) => r.agent_id === agentId && workRun(r) && r.metrics && typeof r.metrics === "object")
        .flatMap((r) => { const v = Number((r.metrics as Record<string, unknown>)[s.key]); return Number.isFinite(v) ? [{ t: Date.parse(r.started_at), v, light: s.target != null ? light(v, s.target, s.better) : null }] : []; });
      return { label: s.label, better: s.better, word: (v) => metricWord(v, s.unit), points };
    }
    const g = goalById.get(s.goalId);
    const m = g ? measureOf(g.measure) : null;
    if (!g || !m) return null;
    const better = goalShape(g as unknown as Parameters<typeof goalShape>[0], m) === "ceiling" ? "down" : "up";
    const points = (readings[g.id] ?? []).map((r) => ({ t: Date.parse(`${r.day}T12:00:00Z`), v: Number(r.value), light: goalLight(r.status) }));
    return { label: s.label, better, word: (v) => fmt(v, m.unit), points };
  };
  const out: Record<string, EffectView> = {};
  for (const l of list) {
    out[l.id] = lessonEffect({
      keptAt: l.keptAt, now, tz,
      drafts: ((drafts.data ?? []) as { agent_id: string; status: string; decided_at: string | null }[]).filter((d) => d.agent_id === l.by && d.decided_at).map((d) => ({ status: d.status, at: d.decided_at! })),
      ratings: ((rated.data ?? []) as { agent_id: string; verdict: string; updated_at: string }[]).filter((r) => r.agent_id === l.by).map((r) => ({ verdict: r.verdict, at: r.updated_at })),
      number: numberOf(l.by),
    });
  }
  return out;
}

/** The card's week in counts (runs finished, runs you rated, drafts decided), each null when its table can't be read. */
export async function weekCounts(start: number): Promise<{ runs: number | null; rated: number | null; decided: number | null }> {
  const { from, to } = cardSpan(start);
  const [a, b] = [new Date(from).toISOString(), new Date(to).toISOString()];
  const [runs, rated, decided] = await Promise.all([
    db().from("agent_runs").select("id", { count: "exact", head: true }).eq("status", "ok").gte("started_at", a).lt("started_at", b),
    db().from("reactions").select("id", { count: "exact", head: true }).is("item_id", null).not("run_id", "is", null).gte("updated_at", a).lt("updated_at", b),
    db().from("approvals").select("id", { count: "exact", head: true }).in("status", ["approved", "edited", "rejected"]).gte("decided_at", a).lt("decided_at", b),
  ]);
  return { runs: runs.error ? null : runs.count ?? 0, rated: rated.error ? null : rated.count ?? 0, decided: decided.error ? null : decided.count ?? 0 };
}
