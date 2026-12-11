"use server";
// Not now on an Ops check row (docs/ops.md, decided 2026-12-11): hides the row for 7 days, or until what it says changes.
// The owner's, since a hidden Fix-now row also stops the owner's own alert email. Only the row's key and title are kept
// (in inbox_done, under `ops:` keys the Inbox leaves out); nothing else changes. The client never refreshes the page
// itself: revalidatePath redraws Activity.
import { revalidatePath } from "next/cache";
import { db } from "@/core/db";
import { audit } from "@/core/audit";
import { isHideKey } from "@/core/ops-rules";
import { asRole, getRoster } from "./data";

interface Result { ok: boolean; text: string }

export async function hideOpsRow(key: string, title: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!isHideKey(key) || typeof title !== "string") return { ok: false, text: "Unknown row." };
  const { error } = await db().from("inbox_done").upsert({ card_key: key, title: title.slice(0, 200), done_by: me.email, done_at: new Date().toISOString() }, { onConflict: "org_id,card_key" });
  if (error) return { ok: false, text: /inbox_done/.test(error.message) && /does not exist|schema cache/.test(error.message) ? "Not now can't be saved yet: whoever runs this OPERATOR applies the latest migration." : error.message };
  await audit(me, "ops_not_now", key.split("|")[0]);
  revalidatePath("/activity");
  return { ok: true, text: "Hidden for 7 days, or until it changes." };
}

/**
 * Take them off duty (the idle agents row): each through the agent page's own setEnabled, which checks the role again
 * and audits each. A stop, so an approver may. Returns what happened, in words.
 */
export async function offDutyMany(ids: string[]): Promise<Result> {
  // taking agents off duty is a stop, so approvers may (as setEnabled on one); one update, one audit line each
  const { me, no } = await asRole("approver"); if (no) return no;
  if (!Array.isArray(ids) || !ids.length || ids.length > 50 || ids.some((x) => typeof x !== "string" || x.length > 80)) return { ok: false, text: "Unknown agents." };
  const crew = (await getRoster()).byId;
  const known = [...new Set(ids)].filter((id) => crew[id]);
  if (!known.length) return { ok: false, text: "Unknown agents." };
  const { error } = await db().from("agents").update({ enabled: false }).in("id", known);
  if (error) return { ok: false, text: error.message };
  await Promise.all(known.map((id) => audit(me, "take_off_duty", id)));
  revalidatePath("/", "layout");
  return { ok: true, text: `${known.length === 1 ? `${crew[known[0]].name} is` : `${known.length} agents are`} off duty. Every run is skipped at $0.` };
}
