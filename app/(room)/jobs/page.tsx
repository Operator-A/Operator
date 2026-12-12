import { getTz, requireSession } from "@/dashboard/data";
import { chainsToMove, listJobs } from "@/core/jobmaps";
import { JobsHome } from "@/dashboard/components/jobs";
import { atLeast } from "@/core/roles";
import { MOVE_MODEL } from "@/core/jobmap-move-rules";

// Jobs (docs/job-maps.md, slice 1): every job, the step it's on and what's waiting on you. Two read rounds: the session and
// time zone, then the jobs with their latest runs side by side and those runs' steps (core/jobmaps.ts listJobs). The owner
// also sees the saved chains still to move into jobs (slice 2, part 2), read in the same round.
export default async function Jobs() {
  const [me, tz, got, moves] = await Promise.all([requireSession(), getTz(), listJobs(), chainsToMove(MOVE_MODEL).catch(() => [])]);
  const owner = atLeast(me.role, "owner");
  const toMove = owner ? moves.map((m) => ({ key: m.key, name: m.name, on: m.on, steps: Array.isArray(m.map.steps) ? m.map.steps.length : 0 })) : [];
  if ("missing" in got) return <JobsHome jobs={[]} runs={new Map()} steps={new Map()} tz={tz} owner={owner} missing={got.missing} toMove={toMove} />;
  return <JobsHome jobs={got.jobs} runs={got.runs} steps={got.steps} tz={tz} owner={owner} toMove={toMove} />;
}
