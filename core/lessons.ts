import "server-only";
// Lessons (docs/learning.md, slice 2): where a person's Keep puts a lesson an agent suggested (or a lead's send-back),
// and the Desk's read of an agent's lessons. The rows and their caps live in core/memory.ts; the words and checks are pure
// in core/learning-rules.ts. A kept lesson is a note: it never changes a cap, grants a tool or picks a recipient, URL,
// product or category. core/gateway and integrations never import this file (lint).
import { db } from "@/core/db";
import { agentDepartment, agentNames } from "@/core/org";
import { keepLesson, lessonRow } from "@/core/memory";
import { EFFECT, lessonEvidence, type KeepWhere, type LessonRow } from "@/core/learning-rules";

/**
 * Keeps a waiting lesson where the person picked. The caller checked the role: the agent's own Keep is an approver's,
 * the rest the owner's (keepNeedsOwner). Department needs the agent's department, read from the chart now.
 * Returns the words for the toast.
 */
export async function keepLessonFor(id: string, where: KeepWhere): Promise<string> {
  const r = await lessonRow(id);
  if (r.state !== "proposed") throw new Error("Only a waiting lesson can be kept.");
  const agentId = lessonEvidence(r.evidence)?.by ?? r.agent_id ?? "";
  const [names, seat] = await Promise.all([agentNames([agentId]), where === "department" ? agentDepartment(agentId) : Promise.resolve(null)]);
  const name = names[agentId] ?? "It";
  if (where === "agent") { await keepLesson(id, "agent", null, r); return `Kept. ${name} follows it from its next run.`; }
  if (where === "everyone") { await keepLesson(id, "everyone", null, r); return "Kept for every agent, from their next runs."; }
  const d = seat?.dept ?? null;
  if (!d) throw new Error(`${name} isn’t in a department.`);
  await keepLesson(id, "department", d.id, r);
  return `Kept for everyone in ${d.name}.`;
}

const LESSON_COLS = "id, grp, text, source, source_tag, state, created_at, decided_at, evidence, agent_id";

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
