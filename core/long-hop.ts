import "server-only";
// The next hop of a long run (docs/desk.md, "Long runs"; the run_continue job). Moved here from the old chains engine
// when chains were removed (jobs slice 2, decided 2026-12-12).
import { resolveAgent } from "@/agents/registry";
import { loadHop } from "@/core/long-run";
import { runBuilt } from "@/core/built";
import { withRun } from "@/core/runs";

/** Picks up a long run's saved place through withRun, so the on-duty switch, the daily budget and retire are checked again. */
export async function continueLong(origin: string, p: { runId: string; agentId: string }): Promise<{ outcome: string; failed?: boolean }> {
  const hop = await loadHop(p.runId);
  if (!hop) return { outcome: "Skipped: that run already ended." };
  const found = await resolveAgent(p.agentId);
  if (!found) return { outcome: `Skipped: ${p.agentId} isn't an agent.`, failed: true };
  let res: Awaited<ReturnType<typeof withRun>>;
  try {
    res = await withRun(found.id, hop.trigger, (runId, memory) => runBuilt(found.id, { runId, memory, resume: hop, origin }), { resume: p.runId });
  } catch (e) {
    return { outcome: `Hop failed: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300), failed: true };
  }
  if (res.hopped) return { outcome: `Hop ${hop.hops} done; it goes on in the next one.` };
  return { outcome: `Run ${res.status} after ${hop.hops} hop${hop.hops === 1 ? "" : "s"}.` };
}
