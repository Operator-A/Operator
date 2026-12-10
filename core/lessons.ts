import "server-only";
// Lessons (docs/learning.md, slice 2): where a person's Keep puts a lesson an agent suggested (or a lead's send-back),
// and the Desk's read of an agent's lessons. The rows and their caps live in core/memory.ts; the words and checks are pure
// in core/learning-rules.ts. A kept lesson is a note: it never changes a cap, grants a tool or picks a recipient, URL,
// product or category. core/gateway and integrations never import this file (lint).
import { db } from "@/core/db";
import { actor } from "@/core/actor";
import { agentDepartment, agentNames } from "@/core/org";
import { forgetHandbook, loadDeptDrafts, loadDeptPages, saveDeptDraft } from "@/core/handbook";
import { DEPT_FIELDS, type Fields } from "@/core/handbook-rules";
import { keepLesson, lessonRow } from "@/core/memory";
import { lessonEvidence, lessonsView, thumbsWith, type KeepWhere, type LessonRow, type LessonView } from "@/core/learning-rules";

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
  const name = (await agentNames([agentId]))[agentId] ?? "It";
  if (where === "agent") { await keepLesson(id, "agent", null); return `Kept. ${name} follows it from its next run.`; }
  if (where === "everyone") { await keepLesson(id, "everyone", null); return "Kept for every agent, from their next runs."; }
  const d = (await agentDepartment(agentId))?.dept ?? null;
  if (!d) throw new Error(`${name} isn’t in a department.`);
  if (where === "department") { await keepLesson(id, "department", d.id); return `Kept for everyone in ${d.name}. It’s on its Handbook page.`; }
  // a Handbook draft of the department's How we work page, with the lesson added to Rules of thumb; it waits for the
  // owner's Keep on the Handbook like every draft, and agents read it only once kept
  const [pages, drafts] = await Promise.all([loadDeptPages(), loadDeptDrafts()]);
  const base = (drafts[d.id]?.fields as Fields | undefined) ?? pages[d.id]?.fields;
  if (!base) throw new Error(`Write ${d.name}’s How we work page on the Handbook first, then keep this there.`);
  const thumbs = thumbsWith(typeof base.thumbs === "string" ? base.thumbs : "", r.text, THUMBS_MAX);
  if ("problem" in thumbs) throw new Error(thumbs.problem);
  const got = await saveDeptDraft(d.id, { ...base, thumbs: thumbs.text }, `${actor()}, a lesson from ${name}`, null);
  if ("problem" in got) throw new Error(got.problem);
  await keepLesson(id, "handbook", d.id, `${d.name}’s How we work draft v${got.version}`);
  await forgetHandbook().catch(() => undefined);
  return `Added to a draft of ${d.name}’s How we work. Keep it on the Handbook to make it count.`;
}

/** An agent's lessons for its Desk: waiting first, then kept ones. null before the migration (no evidence column). */
export async function lessonsFor(agentId: string, agentName: string): Promise<{ waiting: LessonView[]; kept: LessonView[] } | null> {
  const { data, error } = await db().from("agent_memory").select("id, grp, text, source, source_tag, state, created_at, decided_at, evidence")
    .eq("evidence->>by", agentId).in("state", ["proposed", "kept", "discarded"]).order("created_at", { ascending: false }).limit(40);
  if (error) return null;
  return lessonsView((data ?? []) as LessonRow[], agentName);
}
