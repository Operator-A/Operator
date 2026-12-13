import { getTz, requireSession } from "@/dashboard/data";
import { listJobs } from "@/core/jobmaps";
import { JobsHome } from "@/dashboard/components/jobs";
import { atLeast } from "@/core/roles";

// Jobs (docs/job-maps.md, slice 1): every job, the step it's on and what's waiting on you. Two read rounds: the session and
// time zone, then the jobs with their latest runs side by side and those runs' steps (core/jobmaps.ts listJobs).
export default async function Jobs() {
  const [me, tz, got] = await Promise.all([requireSession(), getTz(), listJobs()]);
  const owner = atLeast(me.role, "owner");
  if ("missing" in got) return <JobsHome jobs={[]} runs={new Map()} steps={new Map()} tz={tz} owner={owner} missing={got.missing} />;
  return <JobsHome jobs={got.jobs} runs={got.runs} steps={got.steps} tz={tz} owner={owner} />;
}
