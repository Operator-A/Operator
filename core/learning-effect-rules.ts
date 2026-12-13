// Did it help, the pure part of its reads (docs/learning.md, slice 3): which kept lessons are weighed, the window read for
// them, and each agent's number as points. No database, no network: core/learning-effects.ts reads, this decides.
import { light, workRun, type Score } from "@/core/scoreboard-rules";
import { metricWord } from "@/core/widget-rules";
import { EFFECT, type EffectIn } from "@/core/learning-rules";

/** An agent id as the rest of OPERATOR writes it (core/agent-spec.ts): a slug, never a uuid. */
export const AGENT_ID = /^[a-z0-9_]{1,60}$/;

export interface KeptLesson { id: string; by: string; keptAt: number }

/**
 * The lessons weighed (a real agent id and Keep time, at most EFFECT.max, newest Keep first) and the one window that
 * covers them all: 14 days before the oldest Keep to 14 days after the newest, never past now.
 */
export function effectWindow(lessons: readonly KeptLesson[], now: number): { list: KeptLesson[]; from: number; to: number } | null {
  const list = lessons.filter((l) => Number.isFinite(l.keptAt) && l.keptAt <= now && AGENT_ID.test(l.by))
    .sort((a, b) => b.keptAt - a.keptAt).slice(0, EFFECT.max);
  if (!list.length) return null;
  const keeps = list.map((l) => l.keptAt), span = EFFECT.days * 864e5;
  return { list, from: Math.min(...keeps) - span, to: Math.min(now, Math.max(...keeps) + span) };
}

/** A run rating placed at its run's start (a rating given today on last week's run counts for last week), dropped when its run is unknown. */
export function ratingsAt(rows: readonly { agent_id: string; verdict: string; run_id: string | null }[], runStart: ReadonlyMap<string, string>): { agent_id: string; verdict: string; at: string }[] {
  return rows.flatMap((r) => { const at = r.run_id ? runStart.get(r.run_id) : undefined; return at ? [{ agent_id: r.agent_id, verdict: r.verdict, at }] : []; });
}

type RunRow = { agent_id: string; started_at: string; trigger: string; status: string; metrics: unknown };

/** An agent's number as points to weigh: its runs' counted number (only real numbers are readings). */
export function numberFor(score: Score | null, ctx: { agentId: string; runs: readonly RunRow[] }): EffectIn["number"] {
  if (!score) return null;
  const points = ctx.runs.filter((r) => r.agent_id === ctx.agentId && workRun(r) && !!r.metrics && typeof r.metrics === "object")
    .flatMap((r) => {
      const v = (r.metrics as Record<string, unknown>)[score.key];
      return typeof v === "number" && Number.isFinite(v) ? [{ t: Date.parse(r.started_at), v, light: score.target != null ? light(v, score.target, score.better) : null }] : [];
    });
  return { label: score.label, better: score.better, word: (v) => metricWord(v, score.unit), points };
}
