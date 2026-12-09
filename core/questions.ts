import "server-only";
// Answer cards (docs/inbox.md, inbox slice 2): questions an agent asks the owner, kept in `questions`.
//
// - saveQuestions: after a run that finished, the questions it held, each checked again with the caps against the
//   database (3 open per agent, 10 a day per business, one re-ask of one that expired).
// - answerQuestion: an approver's pick on the Inbox card. expireQuestions: the scheduler, past a question's wait,
//   records its default. Either way the line goes to the agent's desk as data and one follow-up run is queued
//   (job "answer", core/answer-run.ts), which runs through withRun inside the agent's budgets.
// - The Can do row "Ask you questions": no row is Allow; only an owner-only action changes it.
// Nothing here sends anything outside the business, and an answer is never an approval.
import { db } from "@/core/db";
import { enqueue, kick } from "@/core/jobs";
import { saveAnswerLine } from "@/core/memory";
import {
  ANSWER_JOB, ASK_TOOL, QUESTION_CAPS, answerRefusal, askLevelFor, askUseOf, asQuestion, cleanQuestion, deskLine, expiresAt, roomFor, shortId,
  type AskUse, type AskedRow, type QuestionRow,
} from "@/core/question-rules";

export const QUESTIONS_MISSING = "Questions aren’t set up yet: apply the migration 20270207090000_questions.sql.";
const missing = (m: string) => (/questions|ask_owner|schema cache|jobs_kind_check|trust_levels_level_check/.test(m) ? QUESTIONS_MISSING : m);
const COLS = "id, agent_id, run_id, question, why, options, default_choice, state, choice, answered_by, reask_of, follow_run, expires_at, created_at, ended_at";
const rows = (data: unknown[] | null) => (data ?? []).map((r) => asQuestion(r as Record<string, unknown>)).filter((q): q is QuestionRow => !!q);

// ---- The Can do row

/** The owner's pick for Ask you questions: no row is Allow. Null when questions aren't set up (no table yet): then it isn't offered. */
export async function askUse(agentId: string): Promise<AskUse | null> {
  const [lv, tbl] = await Promise.all([
    db().from("trust_levels").select("level").eq("agent_id", agentId).eq("tool", ASK_TOOL).maybeSingle(),
    db().from("questions").select("id").limit(1),
  ]);
  // fails closed: a level that can't be read is not offered, so an Off is never read as Allow
  if (tbl.error || lv.error) return null;
  return askUseOf((lv.data as { level?: string } | null)?.level);
}

/** Saves the owner's pick. Only an owner-only server action calls this (dashboard/questionActions.ts). */
export async function setAskUse(agentId: string, use: AskUse, by: string): Promise<void> {
  const { error } = await db().from("trust_levels").upsert({
    agent_id: agentId, tool: ASK_TOOL, level: askLevelFor(use), changed_at: new Date().toISOString(), changed_by: by.slice(0, 120),
    reason: `Ask you questions set to ${use === "off" ? "Off" : "Allow"} by ${by}.`.slice(0, 300), offer_level: null, offer_at: null,
  }, { onConflict: "org_id,agent_id,tool" });
  if (error) throw new Error(missing(error.message));
}

// ---- Reading

/** An agent's questions still open, oldest first. */
export async function openQuestions(agentId: string): Promise<QuestionRow[]> {
  const { data, error } = await db().from("questions").select(COLS).eq("agent_id", agentId).eq("state", "open").order("created_at").limit(QUESTION_CAPS.openPerAgent * 2);
  if (error) return [];
  return rows(data);
}

/** Every open question in the business, for the Inbox (empty before the migration). */
export async function allOpenQuestions(limit = 60): Promise<QuestionRow[]> {
  const { data, error } = await db().from("questions").select(COLS).eq("state", "open").order("expires_at").limit(limit);
  if (error) return [];
  return rows(data);
}

/** One question by id. */
export async function questionById(id: string): Promise<QuestionRow | null> {
  const { data, error } = await db().from("questions").select(COLS).eq("id", id).maybeSingle();
  if (error) throw new Error(missing(error.message));
  return data ? asQuestion(data as Record<string, unknown>) : null;
}

/** An agent's latest questions, whatever their state, for its page. */
export async function recentQuestions(agentId: string, limit = 3): Promise<QuestionRow[]> {
  const { data, error } = await db().from("questions").select(COLS).eq("agent_id", agentId).order("created_at", { ascending: false }).limit(limit);
  if (error) return [];
  return rows(data);
}

// ---- Asking (after a run that finished)

/** Saves the questions a run held, each checked again. Returns a note for the run's summary. */
export async function saveQuestions(agentId: string, runId: string | null, held: readonly Record<string, string | number>[]): Promise<string> {
  const notes: string[] = [];
  for (const h of held) {
    const q = cleanQuestion(h);
    if ("problem" in q) { notes.push(`Question not asked: ${q.problem}.`); continue; }
    const now = Date.now();
    const [mine, day] = await Promise.all([
      db().from("questions").select("id, agent_id, question, state, reask_of, created_at").eq("agent_id", agentId).gte("created_at", new Date(now - QUESTION_CAPS.reaskDays * 864e5).toISOString()).limit(200),
      db().from("questions").select("id", { count: "exact", head: true }).gte("created_at", new Date(now - 864e5).toISOString()),
    ]);
    if (mine.error || day.error) { notes.push(`Question not asked: ${missing((mine.error ?? day.error)!.message)}`); continue; }
    const room = roomFor(q, (mine.data ?? []) as AskedRow[], day.count ?? 0);
    if ("problem" in room) { notes.push(`Question not asked: ${room.problem}.`); continue; }
    const { error } = await db().from("questions").insert({
      agent_id: agentId, run_id: runId, question: q.question, why: q.why, options: q.options, default_choice: q.dflt,
      state: "open", reask_of: room.reaskOf, expires_at: expiresAt(now, q.hours),
    });
    if (error) { notes.push(`Question not asked: ${missing(error.message)}`); continue; }
    notes.push(`Asked the owner${room.reaskOf ? " again" : ""}: ${q.question}`);
  }
  return notes.join(" ");
}

/** Withdraws the agent's own open questions, named by short id. */
export async function withdrawQuestions(agentId: string, ids: readonly string[]): Promise<string> {
  const open = await openQuestions(agentId);
  const hit = open.filter((q) => ids.includes(shortId(q.id)));
  if (!hit.length) return "No open question to withdraw.";
  const { error } = await db().from("questions").update({ state: "withdrawn", ended_at: new Date().toISOString() }).in("id", hit.map((q) => q.id)).eq("agent_id", agentId).eq("state", "open");
  if (error) return `Not withdrawn: ${missing(error.message)}`;
  return `Withdrew ${hit.length === 1 ? "a question" : `${hit.length} questions`}.`;
}

// ---- Answering

async function queueFollow(id: string, origin: string): Promise<void> {
  const job = await enqueue(ANSWER_JOB, { questionId: id }, `answer:${id}`);
  // the scheduler passes no origin: its own round of due jobs kicks it; otherwise it starts within 15 minutes
  if (job && origin) await kick(origin, job).catch(() => undefined);
}

/**
 * An approver's pick on an open question: recorded once, only while it is open and not past its wait (a second tap, or
 * one after it expired, changes nothing). The caller then settles it (settleAnswer) after answering the tap.
 */
export async function answerQuestion(id: string, choice: unknown, by: string): Promise<{ ok: boolean; text: string; q?: QuestionRow; choice?: number }> {
  const q = await questionById(id);
  const now = Date.now();
  const no = answerRefusal(q, choice, now);
  if (no || !q || typeof choice !== "number") return { ok: false, text: no ?? "Pick one of its options." };
  const { data, error } = await db().from("questions").update({ state: "answered", choice, answered_by: by.slice(0, 200), ended_at: new Date(now).toISOString() })
    .eq("id", id).eq("state", "open").gt("expires_at", new Date(now).toISOString()).select("id");
  if (error) throw new Error(missing(error.message));
  if (!data?.length) return { ok: false, text: "Someone already answered it, or it just expired." };
  return { ok: true, text: `Answered “${q.options[choice]}”. It starts one follow-up run.`, q, choice };
}

/** The desk line and the follow-up run, once a question is answered or expired. Neither stops the other. */
export async function settleAnswer(q: QuestionRow, choice: number, byOwner: boolean, origin: string): Promise<void> {
  await saveAnswerLine(q.agent_id, q.id, deskLine(q, choice, byOwner), byOwner).catch((e) => console.error("[questions] desk line", e instanceof Error ? e.message : e));
  await queueFollow(q.id, origin).catch((e) => console.error("[questions] follow-up", e instanceof Error ? e.message : e));
}

/**
 * The scheduler (/api/dispatch), as each business: questions past their wait take their default, the same way an
 * answer does: a desk line and a queued follow-up job, which the scheduler's own round of due jobs kicks (no kick here).
 * The job itself starts a run only while the business and real runs are on (followUpGate). Returns how many. Empty
 * before the migration.
 */
export async function expireQuestions(now = Date.now()): Promise<number> {
  const { data, error } = await db().from("questions").select(COLS).eq("state", "open").lte("expires_at", new Date(now).toISOString()).order("expires_at").limit(50);
  if (error) return 0;
  const due = rows(data);
  if (!due.length) return 0;
  // each takes its default, only while still open (an answer that just landed wins), all at once
  const gone = (await Promise.all(due.map(async (q) => {
    const { data: hit } = await db().from("questions").update({ state: "expired", choice: q.default_choice, ended_at: new Date(now).toISOString() }).eq("id", q.id).eq("state", "open").select("id");
    if (!hit?.length) return null;
    await settleAnswer(q, q.default_choice, false, "");
    return q;
  }))).filter(Boolean);
  return gone.length;
}
