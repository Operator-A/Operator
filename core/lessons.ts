import "server-only";
// Lessons (docs/learning.md, slice 2): where a person's Keep puts a lesson an agent suggested (or a lead's send-back),
// and the Desk's read of an agent's lessons. The rows and their caps live in core/memory.ts; the words and checks are pure
// in core/learning-rules.ts. A kept lesson is a note: it never changes a cap, grants a tool or picks a recipient, URL,
// product or category. core/gateway and integrations never import this file (lint).
import { db } from "@/core/db";
import { actor } from "@/core/actor";
import { agentDepartment, agentNames } from "@/core/org";
import { forgetHandbook, loadDeptPages, saveDeptDraft } from "@/core/handbook";
import { DEPT_FIELDS, type Fields } from "@/core/handbook-rules";
import { keepLesson, lessonRow, reopenLesson } from "@/core/memory";
import { EFFECT, lessonEvidence, lessonsView, thumbsWith, type EffectView, type KeepWhere, type LessonRow, type LessonView } from "@/core/learning-rules";
import { effectsFor } from "@/core/learning-effects";

const THUMBS_MAX = (DEPT_FIELDS.find((f) => f.key === "thumbs") as { max?: number } | undefined)?.max ?? 400;

/**
 * Keeps a waiting lesson where the person picked. The caller checked the role: the agent's own Keep is an approver's,
 * the rest the owner's (keepNeedsOwner). Department and Handbook need the agent's department, read from the chart now.
 * Returns the words for the toast.
 */
export async function keepLessonFor(id: string, where: KeepWhere): Promise<string> {
  const r = await lessonRow(id);
  if (r.state !== "proposed") throw new Error("Only a waiting lesson can be kept.");
  const agentId = lessonEvidence(r.evidence)?.by ?? r.agent_id ?? "";
  const [names, seat] = await Promise.all([agentNames([agentId]), where === "department" || where === "handbook" ? agentDepartment(agentId) : Promise.resolve(null)]);
  const name = names[agentId] ?? "It";
  if (where === "agent") { await keepLesson(id, "agent", null, undefined, r); return `Kept. ${name} follows it from its next run.`; }
  if (where === "everyone") { await keepLesson(id, "everyone", null, undefined, r); return "Kept for every agent, from their next runs."; }
  const d = seat?.dept ?? null;
  if (!d) throw new Error(`${name} isn’t in a department.`);
  if (where === "department") { await keepLesson(id, "department", d.id, undefined, r); return `Kept for everyone in ${d.name}. It’s on its Handbook page.`; }
  // a Handbook draft of the department's kept How we work page (never on top of an agent's waiting draft), with the lesson
  // added to Rules of thumb; it waits for the owner's Keep on the Handbook like every draft, and agents read it only once kept
  const base = (await loadDeptPages())[d.id]?.fields as Fields | undefined;
  if (!base) throw new Error(`Write ${d.name}’s How we work page on the Handbook first, then keep this there.`);
  const thumbs = thumbsWith(typeof base.thumbs === "string" ? base.thumbs : "", r.text, THUMBS_MAX);
  if ("problem" in thumbs) throw new Error(thumbs.problem);
  // claim the lesson first, so a Discard or expiry in between can't leave a stray draft behind
  await keepLesson(id, "handbook", d.id, `${d.name}’s How we work draft`, r);
  const got = await saveDeptDraft(d.id, { ...base, thumbs: thumbs.text }, `${actor()}, a lesson from ${name}`, null).catch((e) => ({ problem: e instanceof Error ? e.message : String(e) }));
  if ("problem" in got) { await reopenLesson(id, r.evidence).catch(() => undefined); throw new Error(got.problem); }
  await forgetHandbook().catch(() => undefined);
  return `Added to a draft of ${d.name}’s How we work. Keep it on the Handbook to make it count.`;
}

const LESSON_COLS = "id, grp, text, source, source_tag, state, created_at, decided_at, evidence, agent_id";

/**
 * An agent's lessons for its Desk: waiting first, then kept ones. null before the migration (no evidence column). Did it
 * help (slice 3) is weighed only for the newest `effects` kept lessons (0 on the agent page, whose Desk reads it when it
 * opens, through keptEffects; docs/speed.md rule 16), and only for lessons kept in the last 8 weeks.
 */
export async function lessonsFor(agentId: string, agentName: string, opts: { effects?: number; now?: number } = {}): Promise<{ waiting: LessonView[]; kept: (LessonView & { effect: EffectView | null })[] } | null> {
  const now = opts.now ?? Date.now();
  const { data, error } = await db().from("agent_memory").select(LESSON_COLS)
    // waiting and kept ones, and the ones kept into a Handbook draft (their row is closed); never plain discards
    .eq("evidence->>by", agentId).or("state.in.(proposed,kept),evidence->>kept.eq.handbook").order("created_at", { ascending: false }).limit(40);
  if (error) return null;
  const rows = (data ?? []) as LessonRow[];
  const v = lessonsView(rows, agentName);
  const weigh = recentKept(rows, now).slice(0, Math.max(0, opts.effects ?? 0));
  const effects = weigh.length ? await effectsFor(weigh, now).catch(() => ({} as Record<string, EffectView>)) : {};
  return { waiting: v.waiting, kept: v.kept.map((k) => ({ ...k, effect: effects[k.id] ?? null })) };
}

/** Did it help for an agent's recently kept lessons, by lesson id: what the Desk reads once it opens. */
export async function keptEffects(agentId: string, now = Date.now()): Promise<Record<string, EffectView>> {
  const { data, error } = await db().from("agent_memory").select(LESSON_COLS).eq("evidence->>by", agentId).eq("state", "kept")
    .gte("decided_at", new Date(now - EFFECT.lookbackDays * 864e5).toISOString()).order("decided_at", { ascending: false }).limit(EFFECT.max);
  if (error) return {};
  return effectsFor(recentKept((data ?? []) as LessonRow[], now), now);
}

/** Kept lessons (still loading) whose Keep was in the last EFFECT.lookbackDays, newest first, at most EFFECT.max. */
export function recentKept(rows: readonly LessonRow[], now = Date.now()): { id: string; by: string; keptAt: number }[] {
  const from = now - EFFECT.lookbackDays * 864e5;
  return rows.filter((r) => r.state === "kept" && r.decided_at && Date.parse(r.decided_at) >= from)
    .flatMap((r) => { const by = lessonEvidence(r.evidence)?.by; return by ? [{ id: r.id, by, keptAt: Date.parse(r.decided_at!) }] : []; })
    .sort((a, b) => b.keptAt - a.keptAt).slice(0, EFFECT.max);
}

/**
 * The Monday card's rows (docs/learning.md, slice 3): every waiting lesson in the business, and the lessons kept in the last
 * 8 weeks (still loading), each with the agent it is measured on. One round; null before the migration.
 */
export async function waitingLessonRows(limit = 40): Promise<(LessonRow & { agent_id: string | null })[] | null> {
  const { data, error } = await db().from("agent_memory").select(LESSON_COLS).eq("grp", "lesson").eq("state", "proposed").order("created_at").limit(limit);
  return error ? null : (data ?? []) as (LessonRow & { agent_id: string | null })[];
}

export async function learnedRows(now = Date.now()): Promise<{ waiting: (LessonRow & { agent_id: string | null })[]; kept: (LessonRow & { agent_id: string | null })[] } | null> {
  const [w, k] = await Promise.all([
    waitingLessonRows().then((data) => (data ? { data, error: null } : { data: null, error: true })),
    db().from("agent_memory").select(LESSON_COLS).eq("state", "kept").not("evidence", "is", null).gte("decided_at", new Date(now - EFFECT.lookbackDays * 864e5).toISOString()).order("decided_at", { ascending: false }).limit(EFFECT.max),
  ]);
  if (w.error || k.error) return null;
  return { waiting: w.data ?? [], kept: (k.data ?? []) as (LessonRow & { agent_id: string | null })[] };
}
