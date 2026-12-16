import "server-only";
// After an approver decides a card, a job step holding on it moves on right away (docs/job-maps.md), after the response,
// as the same business. Without this the step waited for the scheduler's next round (up to 15 minutes).
import { after } from "next/server";
import { wakeHoldingRuns } from "@/core/jobmaps";
import { orgId, withOrg } from "@/core/tenancy";
import { selfOrigin } from "./aiConnect";

export async function wakeJobs(actionIds: readonly (string | null | undefined)[]): Promise<void> {
  const ids = actionIds.filter((x): x is string => !!x);
  if (!ids.length) return;
  const origin = await selfOrigin(), org = await orgId();
  after(() => withOrg(org, async () => {
    try { await wakeHoldingRuns(ids, origin); } catch (e) { console.error("[jobs] wake", e instanceof Error ? e.message : e); }
  }));
}

/**
 * An approver's tap answers as soon as the decision is saved (docs/inbox.md, "Approving is quick"): writing the approved
 * actions (a connector call, seconds) runs after the response, as the same business, then job steps holding on them move
 * on. Every fresh check right before the write is the gateway's, as before; a write that fails shows on its card with
 * Retry, and one that never ran shows as approved, not applied yet, with Apply now.
 */
export async function applyLater(actionIds: readonly (string | null | undefined)[], apply: (ids: string[]) => Promise<unknown>): Promise<void> {
  const ids = actionIds.filter((x): x is string => !!x);
  if (!ids.length) return;
  const origin = await selfOrigin(), org = await orgId();
  after(() => withOrg(org, async () => {
    try { await apply(ids); } catch (e) { console.error("[gateway] apply after approve", e instanceof Error ? e.message : e); }
    try { await wakeHoldingRuns(ids, origin); } catch (e) { console.error("[jobs] wake", e instanceof Error ? e.message : e); }
  }));
}
