import { redirect } from "next/navigation";
import { inSetup } from "@/core/setup";
import { getTz, requireSession } from "@/dashboard/data";
import { allowedOf, handoffHistory, jobHandoffs, listJobs } from "@/core/jobmaps";
import { readyOf, thenNow, whoCounts } from "@/core/overview-rules";
import { TRUST } from "@/core/trust-rules";
import { clockNow, localDate } from "@/core/time";
import { JobsHome } from "@/dashboard/components/jobs";
import { recapCards } from "@/core/recaps";
import { atLeast } from "@/core/roles";

// Home is the Overview (docs/overview.md, decided 2026-12-13): every department's jobs as a bundle of steps (Map), or the
// jobs as a list with the step each is on (List, ?view=list). A business still setting up goes to /start first. Read
// rounds: the session, time zone, jobs with their latest runs and the daily who-does-it rows side by side (then those
// runs' steps, in listJobs); then, for the map, one trust read for every tool step's level and Allow suggestion, beside the
// last runs' recaps (their metrics, cards and files, then the thumbnails' links). The
// squares, counts, then/now bars and Ready to hand off are worked out in code (core/overview-rules.ts).
// every Control Room page has the same limit, so a click lands on a warm function (layout.tsx)
export const maxDuration = 300;

export default async function Home({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  if (await inSetup()) redirect("/start");
  const [{ view: v }, me, tz, got, days] = await Promise.all([searchParams, requireSession(), getTz(), listJobs(), handoffHistory()]);
  const view = v === "list" ? "list" : "map";
  const owner = atLeast(me.role, "owner");
  // Run on a job started by hand shows to members who may start runs; the action checks the role again (decided 2026-12-19)
  const approver = atLeast(me.role, "approver"), now = clockNow();
  if ("missing" in got) return <JobsHome jobs={[]} runs={new Map()} steps={new Map()} tz={tz} owner={owner} missing={got.missing} view={view} />;
  // each job's last run, once it ended, as its recap's line and thumbnail (run recaps slice 3), from the steps listJobs read
  const cardsOf = () => recapCards([...got.runs.values()], Object.fromEntries(got.jobs.map((j) => [j.id, j.recap])), got.steps).catch(() => ({}));
  if (view === "list") return <JobsHome jobs={got.jobs} runs={got.runs} steps={got.steps} tz={tz} owner={owner} approver={approver} now={now} me={me.email} waiting={got.waiting} view={view} cards={await cardsOf()} />;
  // a level that can't be read reads as Ask me: the map never shows a step as freer than it is
  const [handoffs, cards] = await Promise.all([jobHandoffs(got.jobs).catch(() => new Map()), cardsOf()]);
  const allow = allowedOf(handoffs);
  const more = { allow, time: thenNow(days, whoCounts(got.jobs, allow), localDate(tz)), ready: readyOf(got.jobs, handoffs, TRUST.window) };
  return <JobsHome jobs={got.jobs} runs={got.runs} steps={got.steps} tz={tz} owner={owner} approver={approver} now={now} me={me.email} waiting={got.waiting} view={view} more={more} cards={cards} />;
}
