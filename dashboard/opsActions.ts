"use server";
// Not now on an Ops check row (docs/ops.md, decided 2026-12-11): hides the row for 7 days, or until what it says changes.
// The owner's, since a hidden Fix-now row also stops the owner's own alert email. Only the row's key and title are kept
// (in inbox_done, under `ops:` keys the Inbox leaves out); nothing else changes. The client never refreshes the page
// itself: revalidatePath redraws Activity.
import { revalidatePath } from "next/cache";
import { db } from "@/core/db";
import { audit } from "@/core/audit";
import { isHideKey } from "@/core/ops-rules";
import { asRole } from "./data";
import { setEnabled } from "./actions";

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
  const { no } = await asRole("approver"); if (no) return no;
  if (!Array.isArray(ids) || !ids.length || ids.length > 50 || ids.some((x) => typeof x !== "string" || x.length > 80)) return { ok: false, text: "Unknown agents." };
  let done = 0; const failed: string[] = [];
  for (const id of [...new Set(ids)]) { const r = await setEnabled(id, false); if (r.ok) done++; else failed.push(r.text); }
  if (!done) return { ok: false, text: failed[0] ?? "Nothing changed." };
  revalidatePath("/activity");
  return { ok: !failed.length, text: `${done} agent${done === 1 ? " is" : "s are"} off duty.${failed.length ? ` ${failed.length} couldn’t be: ${failed[0]}` : ""}` };
}
