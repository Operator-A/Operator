import { redirect } from "next/navigation";
import { inSetup } from "@/core/setup";
import { getTz, requireSession } from "@/dashboard/data";
import { allowedOf, handoffHistory, jobHandoffs, listJobs } from "@/core/jobmaps";
import { readyOf, thenNow, whoCounts } from "@/core/overview-rules";
import { TRUST } from "@/core/trust-rules";
import { clockNow, localDate } from "@/core/time";
import { JobsHome } from "@/dashboard/components/jobs";
import { recapCards } from "@/core/recaps";
import { teamView } from "@/core/teammates";
import { atLeast } from "@/core/roles";
import { readDept, reportAt } from "@/core/dept-report-rules";

// Jobs (docs/overview.md, simpler menu, decided 2026-12-22): every department's jobs as a bundle of steps, the map that was the
// Overview's Map view, with the named teammates under it (the Team page left the menu). Read rounds: the session, time zone,
// jobs with their latest runs, the daily who-does-it rows and the teammates side by side (then those runs' steps, in
// listJobs); then one trust read for every tool step's level beside the last runs' recaps. Squares and counts are worked out
// in code (core/overview-rules.ts). A department's Report opens its own page (decided 2026-12-24); an old ?report=<department>
// link from the side panel it replaced goes there.
// every Control Room page has the same limit, so a click lands on a warm function (layout.tsx)
export const maxDuration = 300;

export default async function Jobs({ searchParams }: { searchParams: Promise<{ report?: string; id?: string }> }) {
  if (await inSetup()) redirect("/start");
  // the old side panel's ?report=<department> (department reports slice 2) now opens the report page
  const q = await searchParams;
  const dept = readDept(typeof q.report === "string" ? q.report : null);
  if (dept) redirect(reportAt(dept, typeof q.id === "string" ? q.id : null));
  const [me, tz, got, days, mates] = await Promise.all([requireSession(), getTz(), listJobs(), handoffHistory(), teamView().then((v) => ("missing" in v ? [] : v.teammates)).catch(() => [])]);
  const owner = atLeast(me.role, "owner");
  // Run on a job started by hand shows to members who may start runs; the action checks the role again
  const approver = atLeast(me.role, "approver"), now = clockNow();
  if ("missing" in got) return <JobsHome jobs={[]} runs={new Map()} steps={new Map()} tz={tz} owner={owner} missing={got.missing} view="map" />;
  const layouts = Object.fromEntries(got.jobs.map((j) => [j.id, j.recap]));
  // a level that can't be read reads as Ask me: the map never shows a step as freer than it is
  const [handoffs, cards] = await Promise.all([jobHandoffs(got.jobs).catch(() => new Map()), recapCards([...got.runs.values()], layouts, got.steps).catch(() => ({}))]);
  const allow = allowedOf(handoffs);
  const time = thenNow(days, whoCounts(got.jobs, allow), localDate(tz));
  return <JobsHome jobs={got.jobs} runs={got.runs} steps={got.steps} tz={tz} owner={owner} approver={approver} now={now} me={me.email} waiting={got.waiting} cards={cards}
    view="map" more={{ allow, time, ready: readyOf(got.jobs, handoffs, TRUST.window) }} mates={mates} />;
}
