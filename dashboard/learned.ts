// The Monday card "What your team learned" (docs/learning.md, slice 3), read for the Inbox's Learned chip only: every
// lesson on this week's card with the evidence it rests on, the lessons suggested since (on their Desks, joining next
// week's card), the week in counts and Did it help for lessons kept in the last 8 weeks. Two rounds: the rows and the
// week's counts at once, then Did it help for the kept ones. No model writes any of it.
import type { Floor } from "./data";
import { learnedRows } from "@/core/lessons";
import { effectsFor, weekCounts } from "@/core/learning-effects";
import { deptOf, seatOf } from "@/core/org-rules";
import { EFFECT, keepChoices, keptWhereWords, learnedCard, lessonEvidence, lessonsView, weekLine, type EffectView, type LessonRow, type LessonView } from "@/core/learning-rules";

export interface LearnedLesson {
  view: LessonView;
  /** The agent it came from (and is measured on). */
  agentId: string;
  name: string;
  /** "Email · Marketing": its seat and department, or its department alone. */
  role: string;
  deptName: string | null;
}

export interface LearnedData {
  /** The card's line: "Week of Nov 30 · 41 runs · 6 rated by you · 9 drafts decided"; null with no card this week. */
  week: string | null;
  onCard: LearnedLesson[];
  /** Lessons suggested since the card came out: on their Desks now, on next Monday's card. */
  later: LearnedLesson[];
  /** Did it help, newest Keep first. */
  kept: (LearnedLesson & { effect: EffectView | null; where: string })[];
  /** null before the lessons migration. */
  ok: boolean;
}

export async function loadLearned(f: Floor): Promise<LearnedData> {
  const ln = learnedCard(f.lessonsWaiting, f.now, f.tz);
  const [rows, counts] = await Promise.all([
    learnedRows(f.now).catch(() => null),
    ln ? weekCounts(ln.start).catch(() => ({ runs: null, rated: null, decided: null })) : Promise.resolve(null),
  ]);
  if (!rows) return { week: null, onCard: [], later: [], kept: [], ok: false };
  const org = f.chart;
  const lesson = (r: LessonRow & { agent_id: string | null }): LearnedLesson | null => {
    const agentId = lessonEvidence(r.evidence)?.by ?? r.agent_id;
    if (!agentId) return null;
    const name = f.byId[agentId]?.name ?? "An agent";
    const deptName = org ? deptOf(org, agentId)?.name ?? null : null;
    const seat = org ? seatOf(org, agentId)?.title ?? null : null;
    const v = lessonsView([r], name);
    const view = v.waiting[0] ?? v.kept[0];
    if (!view) return null;
    return { view, agentId, name, deptName, role: [seat, deptName].filter(Boolean).join(" · ") || "No department" };
  };
  const waiting = rows.waiting.map(lesson).filter((x): x is LearnedLesson => !!x);
  const start = ln?.start ?? Number.POSITIVE_INFINITY;
  const keptRows = rows.kept.map((r) => ({ r, l: lesson(r) })).filter((x): x is { r: typeof x.r; l: LearnedLesson } => !!x.l);
  const effects = await effectsFor(keptRows.flatMap(({ r, l }) => (r.decided_at ? [{ id: r.id, by: l.agentId, keptAt: Date.parse(r.decided_at) }] : [])), f.now).catch(() => ({} as Record<string, EffectView>));
  return {
    ok: true,
    week: ln && counts ? weekLine(ln.week, counts) : null,
    onCard: waiting.filter((l) => Date.parse(l.view.at) < start),
    later: waiting.filter((l) => Date.parse(l.view.at) >= start),
    kept: keptRows.slice(0, EFFECT.max).map(({ l }) => ({ ...l, effect: effects[l.view.id] ?? null, where: `Kept ${dayOf(l.view.at, f.tz)} · ${l.view.kept === "agent" ? l.name : keptWhereWords(l.view.kept ?? "agent", l.name, l.deptName)}` })),
  };
}

const dayOf = (at: string, tz: string) => { try { return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: tz || "UTC" }).format(new Date(at)); } catch { return ""; } };

/** The picker's choices for one lesson, from its agent and department. */
export const choicesOf = (l: LearnedLesson) => keepChoices(l.name, l.deptName);
