"use server";
// Approve with my edits, Send back for a revision, the lesson on the card and Talk to the agent (approval cards slices 1-3,
// docs/trust.md, decided 2026-12-11). An approver
// changes a draft's words and approves it in one tap; the gateway checks the new words as a fresh proposal and every
// fresh check runs again right before the write. Optional words under Teach <agent> save straight away as a rule in the
// approver's own words, like Not this. Checks the member's role first with asRole; the client never refreshes the page
// itself: revalidatePath redraws it.
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { audit } from "@/core/audit";
import { withActor } from "@/core/actor";
import { controlsOn } from "@/core/controls";
import { applyApproved, editAndApprove, sendBackForRevision } from "@/core/gateway";
import { queueLearn, queueRevise } from "@/core/revise";
import { cleanNote } from "@/core/revise-rules";
import { loadTalk, talkToAgent } from "@/core/talk";
import { TALK_MISSING, cleanTalk, talkNote, talkUse, type TalkRow } from "@/core/talk-rules";
import { keepLessonFor } from "@/core/lessons";
import { discardLesson } from "@/core/memory";
import { db } from "@/core/db";
import { saveReaction } from "@/core/reactions";
import { agentNames } from "@/core/org";
import { orgId, withOrg } from "@/core/tenancy";
import { selfOrigin } from "./aiConnect";
import { asRole, getTz } from "./data";
import { atLeast } from "@/core/roles";
import { getRunWho } from "@/core/run-who";
import { suggestRule } from "@/core/rule-pages";
import { applyLater, wakeJobs } from "./jobWake";

interface Result { ok: boolean; text: string }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SCOPES = new Set(["agent", "department", "crew"]);

/** Approve with my edits. `edits` holds only the fields the approver changed; `teach` is optional words and who follows them. */
export async function approveEdited(approvalId: string, edits: Record<string, string>, teach?: { text?: string; scope?: string }): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (!UUID.test(approvalId) || !edits || typeof edits !== "object" || Array.isArray(edits)) return { ok: false, text: "Unknown approval." };
  try {
    const d = await editAndApprove(approvalId, edits, me.email);
    if (!d) { revalidatePath("/", "layout"); return { ok: false, text: "That item was already decided or has expired." }; }
    if ("refused" in d) return { ok: false, text: d.refused };
    // the write runs after the response, as for a plain Approve (dashboard/jobWake.ts applyLater)
    let res = { ok: true, text: "Approved, not applied yet: real runs are switched off on this OPERATOR." };
    if (controlsOn()) { await applyLater([d.actionId], (ids) => applyApproved(ids)); res = { ok: true, text: "It’s being written now; if it fails, the card comes back with Retry." }; }
    else await wakeJobs([d.actionId]);
    // the agent's learn run (slice 2) suggests a lesson
    const origin = await selfOrigin(), org = await orgId();
    after(() => withOrg(org, async () => {
      try { await queueLearn(approvalId, origin ?? ""); } catch (e) { console.error("[learn] queue", e); }
    }));
    let more = "";
    const words = String(teach?.text ?? "").replace(/\s+/g, " ").trim().slice(0, 280);
    if (words) {
      const scope = SCOPES.has(String(teach?.scope)) ? String(teach?.scope) : "agent";
      try {
        const name = (await agentNames([d.agentId]))[d.agentId] ?? d.agentId;
        more = ` ${await withActor(me.email, async () => saveReaction(d.agentId, name, { approvalId }, { verdict: "not", text: words, scope, keep: "always" }))}`;
      } catch (e) { more = ` Your words couldn’t be saved as a rule: ${e instanceof Error ? e.message : String(e)}`; }
    }
    revalidatePath("/", "layout");
    await audit(me, "approve_edited", approvalId, { fields: d.changes.map((c) => c.key), ...(words ? { taught: true } : {}) });
    const changed = d.changes.map((c) => c.label.toLowerCase().replace(/ \(.*\)$/, "")).join(", ");
    return { ok: res.ok, text: `Approved with your edits (${changed}). ${res.text}${more}${d.trust}`.replace(/\s+/g, " ").trim() };
  } catch (e) { revalidatePath("/", "layout"); return { ok: false, text: e instanceof Error ? e.message : String(e) }; }
}

/**
 * Send back for a revision (approval cards slice 2): the card closes as sent back with the approver's note, and one revise
 * run of the agent that wrote it writes revision n as a new card. Checks the member's role first.
 */
export async function sendBackCard(approvalId: string, note: string, makeRule = false): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (!UUID.test(approvalId)) return { ok: false, text: "Unknown approval." };
  const words = cleanNote(note);
  if (!words) return { ok: false, text: "Say in a line what to change (at most 500 characters)." };
  try {
    const d = await sendBackForRevision(approvalId, words, me.email);
    if (!d) { revalidatePath("/", "layout"); return { ok: false, text: "That item was already decided or has expired." }; }
    if ("refused" in d) return { ok: false, text: d.refused };
    await wakeJobs([d.actionId]);
    const origin = await selfOrigin(), org = await orgId();
    after(() => withOrg(org, async () => { try { await queueRevise(approvalId, origin ?? ""); } catch (e) { console.error("[revise] queue", e); } }));
    revalidatePath("/", "layout");
    await audit(me, "send_back", approvalId, { chars: words.length });
    const name = (await agentNames([d.agentId]))[d.agentId] ?? "The agent";
    // Make this a rule? (saved rules slice 3): the owner's only, and only for a card a job's step made; the note waits for Keep
    const jobId = makeRule === true && atLeast(me.role, "owner") ? (await getRunWho()).who(d.agentId).jobId : null;
    const said = jobId ? await suggestRule({ jobId, from: "send_back", text: words, by: me.email, tz: await getTz() }) : "";
    if (jobId) { await audit(me, "rule_suggest", jobId, { from: "send_back", approval: approvalId }); revalidatePath("/handbook", "layout"); }
    return { ok: true, text: `Sent back. ${name} is writing the next revision; it comes back as a new card.${d.trust} ${said}`.trim() };
  } catch (e) { revalidatePath("/", "layout"); return { ok: false, text: e instanceof Error ? e.message : String(e) }; }
}

/** What the card's Talk panel shows: both sides (the agent's marked as its words) and how many messages are left. */
export interface TalkView { ok: boolean; text?: string; rows: { id: string; who: "person" | "agent"; text: string }[]; used: number; left: number; spent: number }
const talkView = (rows: readonly TalkRow[], text?: string, ok = true): TalkView => ({ ok, text, rows: rows.map((r) => ({ id: r.id, who: r.who, text: r.text })), ...talkUse(rows) });

/** Opens a card's talk (approval cards slice 3): read only when the panel opens, never on a page load. */
export async function openCardTalk(approvalId: string): Promise<TalkView> {
  const { no } = await asRole("approver"); if (no) return talkView([], no.text, false);
  if (!UUID.test(approvalId)) return talkView([], "Unknown approval.", false);
  const rows = await loadTalk(approvalId);
  return rows ? talkView(rows) : talkView([], TALK_MISSING, false);
}

/** One message to the agent that wrote the card's draft: a logged run with its read tools only (core/talk.ts). */
export async function talkOnCard(approvalId: string, message: string): Promise<TalkView> {
  const { me, no } = await asRole("approver"); if (no) return talkView([], no.text, false);
  if (!UUID.test(approvalId)) return talkView([], "Unknown approval.", false);
  const m = cleanTalk(message);
  if ("problem" in m) return talkView((await loadTalk(approvalId)) ?? [], m.problem, false);
  try {
    const r = await talkToAgent(approvalId, m.text, UUID.test(me.id) ? me.id : null);
    return r.ok ? talkView(r.rows) : talkView(r.rows ?? [], r.text, false);
  } catch (e) { return talkView((await loadTalk(approvalId).catch(() => null)) ?? [], e instanceof Error ? e.message : String(e), false); }
}

/** Revise with this: sends the card back with the approver's own lines from the talk as the note (slice 2's path). */
export async function reviseWithTalk(approvalId: string): Promise<Result> {
  const { no } = await asRole("approver"); if (no) return no;
  if (!UUID.test(approvalId)) return { ok: false, text: "Unknown approval." };
  const rows = await loadTalk(approvalId);
  if (!rows) return { ok: false, text: TALK_MISSING };
  const note = talkNote(rows);
  if (!note) return { ok: false, text: "Say what you want changed first, then tap Revise with this." };
  return sendBackCard(approvalId, note);
}

/**
 * Keep or Not quite on the lesson a revision card carries (approval cards slice 2): Keep is the agent's own Keep (an
 * approver's), Not quite discards it; either way the card stops offering it. Checks the member's role first.
 */
export async function settleCardLesson(approvalId: string, memoryId: string, keep: boolean): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (!UUID.test(approvalId) || !UUID.test(memoryId)) return { ok: false, text: "Unknown lesson." };
  try {
    const { data: ap } = await db().from("approvals").select("preview").eq("id", approvalId).maybeSingle();
    const preview = (ap?.preview as Record<string, unknown> | null) ?? null;
    if (!preview || (preview._lesson as { id?: unknown } | undefined)?.id !== memoryId) return { ok: false, text: "That lesson isn’t on this card any more." };
    const text = await withActor(me.email, async () => (keep ? keepLessonFor(memoryId, "agent") : discardLesson(memoryId).then(() => "Not kept. It stays in the timeline.")));
    const rest = { ...preview }; delete rest._lesson;
    await db().from("approvals").update({ preview: rest }).eq("id", approvalId);
    revalidatePath("/", "layout");
    await audit(me, keep ? "keep_card_lesson" : "discard_card_lesson", memoryId, { approval: approvalId });
    return { ok: true, text };
  } catch (e) { return { ok: false, text: e instanceof Error ? e.message : String(e) }; }
}
