import { redirect } from "next/navigation";
import { inSetup } from "@/core/setup";
import { getTz, requireSession } from "@/dashboard/data";
import { listJobs } from "@/core/jobmaps";
import { JobsHome } from "@/dashboard/components/jobs";
import { atLeast } from "@/core/roles";

// Home is the Overview (docs/overview.md, decided 2026-12-13): every department's jobs as a bundle of steps (Map), or the
// jobs as a list with the step each is on (List, ?view=list). A business still setting up goes to /start first. Two read
// rounds: the session and time zone, then the jobs with their latest runs side by side and those runs' steps
// (core/jobmaps.ts listJobs); the map's squares and counts are worked out in code (core/overview-rules.ts).
// every Control Room page has the same limit, so a click lands on a warm function (layout.tsx)
export const maxDuration = 300;

export default async function Home({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  if (await inSetup()) redirect("/start");
  const [{ view: v }, me, tz, got] = await Promise.all([searchParams, requireSession(), getTz(), listJobs()]);
  const view = v === "list" ? "list" : "map";
  const owner = atLeast(me.role, "owner");
  if ("missing" in got) return <JobsHome jobs={[]} runs={new Map()} steps={new Map()} tz={tz} owner={owner} missing={got.missing} view={view} />;
  return <JobsHome jobs={got.jobs} runs={got.runs} steps={got.steps} tz={tz} owner={owner} view={view} />;
}
