"use server";
// Done on an Inbox FYI (docs/inbox.md, decided 2026-12-09): an approver hides an FYI card for everyone in the business
// until what it says changes, and Undo brings it back. Only the card's key and its title are kept; nothing else changes
// (a failed run stays failed, a charge still waits on its receipt). Each checks the member's role first with asRole. The
// client never refreshes the page itself: revalidatePath redraws the Inbox.
import { revalidatePath } from "next/cache";
import { db } from "@/core/db";
import { audit } from "@/core/audit";
import { setJobDone } from "@/core/plans";
import { asRole } from "./data";
import { isDoneKey } from "./inbox-rules";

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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ticks (or unticks) a job a head's plan gave the owner. Nothing runs, sends or spends. */
export async function planJobDone(planId: string, n: number, isDone: boolean): Promise<Result> {
  const { no } = await asRole("approver"); if (no) return no;
  if (!UUID.test(String(planId)) || !Number.isInteger(n)) return { ok: false, text: "Unknown job." };
  try { await setJobDone(planId, n, isDone); } catch (e) { return { ok: false, text: e instanceof Error ? e.message : String(e) }; }
  revalidatePath("/", "layout");
  return { ok: true, text: isDone ? "Marked done." : "Back on your list." };
}
