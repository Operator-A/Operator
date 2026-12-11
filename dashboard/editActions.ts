"use server";
// Approve with my edits on an approval card (approval cards slice 1, docs/trust.md, decided 2026-12-11). An approver
// changes a draft's words and approves it in one tap; the gateway checks the new words as a fresh proposal and every
// fresh check runs again right before the write. Optional words under Teach <agent> save straight away as a rule in the
// approver's own words, like Not this. Checks the member's role first with asRole; the client never refreshes the page
// itself: revalidatePath redraws it.
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { audit } from "@/core/audit";
import { withActor } from "@/core/actor";
import { controlsOn } from "@/core/controls";
import { ANNOTATE, applyApproved, editAndApprove } from "@/core/gateway";
import { saveReaction } from "@/core/reactions";
import { approvalDecided } from "@/core/chain";
import { loadFlow } from "@/core/flow";
import { loadCrew } from "@/agents/registry";
import { agentNames } from "@/core/org";
import { orgId, withOrg } from "@/core/tenancy";
import { selfOrigin } from "./aiConnect";
import { asRole } from "./data";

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
    const res = controlsOn() ? await applyApproved([d.actionId]) : { ok: true, text: "Approved, not applied yet: real runs are switched off on this OPERATOR." };
    // chains that start on an approval start on an approval with edits too
    const origin = await selfOrigin(), org = await orgId();
    if (origin) after(() => withOrg(org, async () => {
      try { await approvalDecided(origin, (await loadFlow(await loadCrew())).flow, ANNOTATE, "approve"); } catch (e) { console.error("[chains] approval", e); }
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
