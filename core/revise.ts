import "server-only";
// Send back for a revision and the lesson on the card (docs/trust.md, approval cards slice 2, decided 2026-12-11). The
// `revise` job is one run of the agent that wrote the draft, through withRun (trigger "revise"): one model turn, no tools,
// at most REVISE_CAPS.usd (less when its project has less left), told its own draft as data and the approver's note. Code
// applies only the words the card lets a person edit (applyEdits), so the target, list, recipient and amounts stay as they
// were, then proposes the result as a new card through the gateway (always a card). The `learn` job after an edit is one
// smaller run (at most REVISE_CAPS.learnUsd) that may suggest one lesson. Every lesson waits for a person's Keep.
import { db } from "@/core/db";
import { withRun, type RunResult } from "@/core/runs";
import { enqueue, kick } from "@/core/jobs";
import { propose } from "@/core/gateway";
import { EDITABLE, applyEdits, editSummary, editableFields, previewValue, readDiff } from "@/core/edit-rules";
import { LEARN_JOB, LEARN_TRIGGER, REVISE_CAPS, REVISE_JOB, REVISE_TRIGGER, cardLessonItem, changedLabels, learnMessages, readLearn, readRevision, reviseMessages, wasOf } from "@/core/revise-rules";
import { saveCardLesson } from "@/core/memory";
import { readTalkRows, talkBlock, type TalkRow } from "@/core/talk-rules";
import { chargeRevision, projectOfRun } from "@/core/projects";
import { kindName } from "@/core/kind-labels";
import { maxOutFor, tokensIn } from "@/core/ask-rules";
import { costUsd } from "@/integrations/anthropic";
import { modelClient } from "@/integrations/llm";
import { modelDef } from "@/integrations/models";
import type { ToolName } from "@/core/gateway/policy";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const readCardPayload = (p: unknown): { approvalId: string } | null => {
  const o = p && typeof p === "object" ? (p as Record<string, unknown>) : null;
  return o && typeof o.approvalId === "string" && UUID.test(o.approvalId) ? { approvalId: o.approvalId } : null;
};

async function queue(kind: typeof REVISE_JOB | typeof LEARN_JOB, approvalId: string, origin: string) {
  const job = await enqueue(kind, { approvalId }, `${kind}:${approvalId}`);
  // the scheduler's own round of due jobs kicks it when there is no origin; otherwise it starts within 15 minutes
  if (job && origin) await kick(origin, job).catch(() => undefined);
}
export const queueRevise = (approvalId: string, origin: string) => queue(REVISE_JOB, approvalId, origin);
export const queueLearn = (approvalId: string, origin: string) => queue(LEARN_JOB, approvalId, origin);

export interface Card { id: string; agent_id: string; title: string; status: string; preview: Record<string, unknown> | null; revision: number; revises: string | null; owner_note: string | null; edit_diff: unknown; action_id: string; tool: string; target: string; action_type: string; args: Record<string, unknown>; run_id: string | null }
/** A card with its action, as the revise, learn and talk runs need it. */
export async function card(id: string): Promise<Card | null> {
  const { data, error } = await db().from("approvals").select("id, agent_id, title, status, preview, revision, revises, owner_note, edit_diff, action_id, agent_actions(tool, target, action_type, args_json, run_id)").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const a = (Array.isArray(data.agent_actions) ? data.agent_actions[0] : data.agent_actions) as { tool: string; target: string; action_type: string; args_json: Record<string, unknown> | null; run_id: string | null } | null;
  if (!a) return null;
  return { id: data.id as string, agent_id: data.agent_id as string, title: String(data.title ?? ""), status: String(data.status), preview: (data.preview as Record<string, unknown> | null) ?? {}, revision: Number(data.revision ?? 1), revises: (data.revises as string | null) ?? null, owner_note: (data.owner_note as string | null) ?? null, edit_diff: data.edit_diff, action_id: data.action_id as string, tool: a.tool, target: a.target, action_type: a.action_type, args: a.args_json ?? {}, run_id: a.run_id };
}

/** The first card of a draft's revisions (its run says which project it came from) and the notes on the cards before. */
export async function rootOf(c: Card): Promise<{ root: Card; earlier: string[] }> {
  const earlier: string[] = [];
  let root = c;
  for (let i = 0; i < REVISE_CAPS.revisions && root.revises; i++) {
    const up = await card(root.revises);
    if (!up) break;
    if (up.owner_note) earlier.unshift(up.owner_note);
    root = up;
  }
  return { root, earlier };
}

/** The words on a card a person may edit, as the agent is shown them (its own words, given as data). */
export function shownFields(c: Card): { key: string; label: string; value: string }[] {
  return editableFields(c.tool, c.args).map((f) => ({
    key: f.key, label: f.label,
    value: f.kind === "tags" && Array.isArray(c.args[f.key]) ? (c.args[f.key] as unknown[]).join(", ") : typeof c.args[f.key] === "string" ? (c.args[f.key] as string) : previewValue(f, c.preview ?? {}),
  }));
}

/** A card's talk (slice 3), oldest first; null when its table isn't there yet. */
export async function loadTalk(approvalId: string): Promise<TalkRow[] | null> {
  const { data, error } = await db().from("approval_talk").select("id, who, text, created_at, cost_usd").eq("approval_id", approvalId).order("created_at", { ascending: true }).limit(40);
  if (error) return null;
  return readTalkRows(data);
}

/** One model turn for a run: text back and its cost, worked out in code; null text when the cap leaves no room. */
async function turn(model: string, system: string, user: string, capUsd: number, outMax: number): Promise<{ text: string | null; base: Pick<RunResult, "tokensIn" | "tokensOut" | "costUsd">; why?: string }> {
  const m = modelDef(model);
  if (!m) return { text: null, base: {}, why: `${model} isn’t on OPERATOR’s model list any more` };
  const maxOut = maxOutFor(m, tokensIn(system + user), capUsd, outMax);
  if (maxOut < 60) return { text: null, base: {}, why: `the draft alone would reach the $${capUsd.toFixed(2)} cap on ${m.label}` };
  const res = await modelClient(model).turn({ model, maxOut, effort: "low", tools: [], system: [{ type: "text", text: system }], messages: [{ role: "user", content: [{ type: "text", text: user }] }] });
  const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
  return { text: text || null, base: { tokensIn: res.usage.tokensIn, tokensOut: res.usage.tokensOut, costUsd: costUsd(model, res.usage.tokensIn, res.usage.tokensOut, 0, { write: res.usage.cacheWrite, read: res.usage.cacheRead }) } };
}

async function agentOf(id: string): Promise<{ name: string; model: string } | null> {
  const { data } = await db().from("agents").select("name, model").eq("id", id).maybeSingle();
  return data ? { name: String(data.name ?? id), model: String(data.model ?? "") } : null;
}

/** Runs one `revise` job (app/api/jobs): at most one revision per sent-back card. */
export async function runReviseJob(p: { approvalId: string }): Promise<{ failed?: boolean; outcome: string; runId?: string }> {
  const c = await card(p.approvalId);
  if (!c || c.status !== "sent_back" || !c.owner_note) return { outcome: "That card wasn’t sent back for a revision." };
  const { data: had } = await db().from("approvals").select("id").eq("revises", c.id).limit(1);
  if (had?.length) return { outcome: "Already revised." };
  const def = EDITABLE[c.tool];
  const fields = editableFields(c.tool, c.args);
  if (!def || !fields.length || c.revision >= REVISE_CAPS.revisions) return { outcome: "Nothing to revise on this card." };
  const { root, earlier } = await rootOf(c);
  const [agent, project, talk] = await Promise.all([agentOf(c.agent_id), projectOfRun(root.run_id), loadTalk(c.id)]);
  if (!agent) return { failed: true, outcome: "The agent isn’t there any more." };
  const cap = project ? Math.min(REVISE_CAPS.usd, project.left) : REVISE_CAPS.usd;
  if (project && cap < 0.01) return { outcome: "Its project’s budget has run out, so the revision wasn’t written. Raise the budget, then send it back again." };
  const shown = shownFields(c);
  const n = c.revision + 1;
  try {
    const res = await withRun(c.agent_id, REVISE_TRIGGER, async (runId) => {
      const { system, user } = reviseMessages({ agent: agent.name, title: c.title, kind: kindName(c.tool), fields: shown, note: c.owner_note!, earlier, locked: def.locked, talk: talk?.length ? talkBlock(talk, agent.name) : "" });
      const t = await turn(agent.model, system, user, cap, REVISE_CAPS.outMax);
      if (!t.text) return { ...t.base, status: "skipped", summary: `Revision not written: ${t.why ?? "the model answered with no text"}.` };
      const got = readRevision(t.text, fields.map((f) => f.key));
      if ("problem" in got) return { ...t.base, status: "skipped", summary: `Revision not written: ${got.problem}.` };
      const base = { ...(c.preview ?? {}) };
      delete base._rev; delete base._was; delete base._lesson;
      const ed = applyEdits(c.tool, c.args, base, got.edits);
      if (!ed.ok) return { ...t.base, status: "skipped", summary: `Revision not written: ${ed.reason}` };
      const preview = { ...ed.preview, _rev: { n, note: c.owner_note!.slice(0, REVISE_CAPS.note) }, _was: wasOf(shown) };
      const out = await propose({ agentId: c.agent_id, runId, tool: c.tool as ToolName, target: c.target, args: ed.args as never, actionType: c.action_type, title: c.title, reasoning: `Revision ${n} of ${REVISE_CAPS.revisions}: rewrote the ${changedLabels(ed.changes)} after your note.`, preview, draftOnly: true });
      if (out.status !== "queued" || !out.actionId) return { ...t.base, status: "skipped", summary: `Revision not proposed: ${out.reason ?? out.status}.` };
      const { data: nc } = await db().from("approvals").update({ revises: c.id, revision: n }).eq("action_id", out.actionId).select("id").maybeSingle();
      const newCard = (nc?.id as string | undefined) ?? null;
      // the lesson it drew from the note rests on the sent-back card; it shows on the new card for Keep
      if (got.lesson && newCard) {
        const id = await saveCardLesson(c.agent_id, c.id, got.lesson, cardLessonItem({ kind: "sent_back", title: c.title, line: c.owner_note!, approvalId: c.id, at: new Date().toISOString() })).catch(() => null);
        if (id) await db().from("approvals").update({ preview: { ...preview, _lesson: { id, text: got.lesson } } }).eq("id", newCard);
      }
      return { ...t.base, status: "ok", summary: `Wrote revision ${n} of “${c.title.slice(0, 80)}” (${changedLabels(ed.changes)}). It waits on a new card.` };
    });
    if (project && res.costUsd) await chargeRevision(project.id, agent.name, res.costUsd, `Revision ${n} of “${c.title.slice(0, 80)}” after a send-back.`, res.runId).catch(() => undefined);
    return { failed: res.status !== "ok", outcome: res.summary.slice(0, 900), runId: res.runId };
  } catch (e) {
    return { failed: true, outcome: (e instanceof Error ? e.message : String(e)).slice(0, 900) };
  }
}

/** Runs one `learn` job (app/api/jobs) after an edit: at most one lesson, resting on the edited card. */
export async function runLearnJob(p: { approvalId: string }): Promise<{ failed?: boolean; outcome: string; runId?: string }> {
  const c = await card(p.approvalId);
  if (!c || c.status !== "edited") return { outcome: "That card wasn’t approved with edits." };
  const changes = readDiff(c.edit_diff);
  if (!changes.length) return { outcome: "No edit to learn from." };
  const agent = await agentOf(c.agent_id);
  if (!agent) return { failed: true, outcome: "The agent isn’t there any more." };
  try {
    const res = await withRun(c.agent_id, LEARN_TRIGGER, async () => {
      const { system, user } = learnMessages({ agent: agent.name, title: c.title, changes });
      const t = await turn(agent.model, system, user, REVISE_CAPS.learnUsd, REVISE_CAPS.learnOutMax);
      const lesson = t.text ? readLearn(t.text) : null;
      if (!lesson) return { ...t.base, status: "ok", summary: t.text ? "Nothing general to learn from this edit." : `No lesson: ${t.why ?? "the model answered with no text"}.` };
      const id = await saveCardLesson(c.agent_id, c.id, lesson, cardLessonItem({ kind: "edited", title: c.title, line: editSummary(changes), approvalId: c.id, at: new Date().toISOString() }));
      return { ...t.base, status: "ok", summary: id ? "Suggested a lesson from your edit; it waits for your Keep on its Desk." : "Lesson not saved: no room (3 already wait for this agent, or 20 in the business)." };
    });
    return { outcome: res.summary.slice(0, 900), runId: res.runId };
  } catch (e) {
    return { failed: true, outcome: (e instanceof Error ? e.message : String(e)).slice(0, 900) };
  }
}
