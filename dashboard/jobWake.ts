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
