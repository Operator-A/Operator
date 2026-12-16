"use server";
// Done on an Inbox FYI (docs/inbox.md, decided 2026-12-09): an approver hides an FYI card for everyone in the business
// until what it says changes, and Undo brings it back. Only the card's key and its title are kept; nothing else changes
// (a failed run stays failed, a charge still waits on its receipt). Each checks the member's role first with asRole. The
// client never refreshes the page itself: revalidatePath redraws the Inbox.
import { revalidatePath } from "next/cache";
import { db } from "@/core/db";
import { audit } from "@/core/audit";
import { asRole } from "./data";
import { isDoneKey, writeState, type WriteState } from "./inbox-rules";

interface Result { ok: boolean; text: string }
const NOT_YET = "Done can't be saved yet: the Inbox's table isn't in the database. Whoever runs this OPERATOR applies the latest migration.";

/** Done: hide this FYI until it changes. */
export async function markDone(key: string, title: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (!isDoneKey(key) || typeof title !== "string") return { ok: false, text: "Unknown card." };
  const { error } = await db().from("inbox_done").upsert({ card_key: key, title: title.slice(0, 200), done_by: me.email, done_at: new Date().toISOString() }, { onConflict: "org_id,card_key" });
  if (error) return { ok: false, text: /inbox_done/.test(error.message) && /does not exist|schema cache/.test(error.message) ? NOT_YET : error.message };
  await audit(me, "inbox_done", key.split("|")[0]);
  revalidatePath("/", "layout");
  return { ok: true, text: "Marked done." };
}

/** Undo: the FYI shows again (if it still applies). */
export async function undoDone(key: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (!isDoneKey(key)) return { ok: false, text: "Unknown card." };
  const { error } = await db().from("inbox_done").delete().eq("card_key", key);
  if (error) return { ok: false, text: error.message };
  await audit(me, "inbox_undone", key.split("|")[0]);
  revalidatePath("/", "layout");
  return { ok: true, text: "Back in the Inbox." };
}


const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The most cards one ask reads (the page draws at most PANES_MAX, plus a fold). */
const STATUS_MAX = 60;
export interface WriteStatus { id: string; state: WriteState; actionId: string | null; reason: string | null; tool: string | null }

/**
 * What became of cards decided on the Inbox (docs/inbox.md, "One by one"): one read of their rows and their actions'.
 * It only reads; the page asks again while one is still being written, and stops after a couple of minutes.
 */
export async function writeStatus(approvalIds: string[]): Promise<{ ok: boolean; rows: WriteStatus[] }> {
  const { no } = await asRole("approver"); if (no) return { ok: false, rows: [] };
  const ids = (Array.isArray(approvalIds) ? approvalIds : []).filter((x) => typeof x === "string" && ID.test(x)).slice(0, STATUS_MAX);
  if (!ids.length) return { ok: true, rows: [] };
  const { data, error } = await db().from("approvals").select("id, status, decided_at, agent_actions(id, status, reason, tool)").in("id", ids);
  if (error) return { ok: false, rows: [] };
  const now = Date.now();
  return { ok: true, rows: ((data ?? []) as Record<string, unknown>[]).map((r) => {
    const a = (Array.isArray(r.agent_actions) ? r.agent_actions[0] : r.agent_actions) as { id?: string; status?: string; reason?: string | null; tool?: string } | null;
    return { id: String(r.id), state: writeState(String(r.status), a?.status ?? "", (r.decided_at as string | null) ?? null, now), actionId: a?.id ?? null, reason: a?.reason ? String(a.reason).slice(0, 200) : null, tool: a?.tool ?? null };
  }) };
}
