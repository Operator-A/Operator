import { redirect } from "next/navigation";
import { inSetup } from "@/core/setup";
import { getTz, requireSession } from "@/dashboard/data";
import { allowedOf, feedRuns, handoffHistory, jobHandoffs, listJobs, stoppedByOf } from "@/core/jobmaps";
import { thenNow, whoCounts } from "@/core/overview-rules";
import { FEED_CAPS, feedFilters, feedOf, feedWeek } from "@/core/overview-feed-rules";
import { askSuggestions } from "@/core/run-ask-rules";
import { clockNow, localDate } from "@/core/time";
import { JobsHome } from "@/dashboard/components/jobs";
import { recapCards } from "@/core/recaps";
import { atLeast } from "@/core/roles";
import { HOME_VIEWS } from "@/dashboard/nav-rules";
import { latestReports, runsSince } from "@/core/dept-reports";
import { agoWords } from "@/core/dept-report-rules";

// Home is the Feed (docs/overview.md, simpler menu, decided 2026-12-22): every job run of the last 7 days as a feed of cards.
// The jobs map is its own page, Jobs (/jobs). Old links still land: the map view opens Jobs, the feed and list views this page.
// A business still setting up goes to /start first. Read rounds: the session, time zone, jobs with their latest runs, the
// daily who-does-it rows and the Feed's runs with their steps, side by side; then one trust read for every tool step's level beside the runs' recaps (their metrics,
// cards and files, then the pictures' links) and who stopped each stopped run (the audit log) and each department's newest report. Cards, filters and the week are worked
// out in code (core/overview-feed-rules.ts).
// every Control Room page has the same limit, so a click lands on a warm function (layout.tsx)
export const maxDuration = 300;

export default async function Home({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  if (await inSetup()) redirect("/start");
  const { view: v } = await searchParams;
  const to = HOME_VIEWS[v ?? ""];
  if (to) redirect(to);
  const since = new Date(clockNow() - FEED_CAPS.days * 864e5).toISOString();
  const [me, tz, got, days, fr] = await Promise.all([requireSession(), getTz(), listJobs(), handoffHistory(),
    feedRuns(since, FEED_CAPS.cards).catch(() => ({ missing: "The feed couldn't be read." }))]);
  const owner = atLeast(me.role, "owner");
  // Run again, and Ask about a run, show to members who may start runs; the actions check the role again
  const approver = atLeast(me.role, "approver"), now = clockNow();
  if ("missing" in got) return <JobsHome jobs={[]} runs={new Map()} steps={new Map()} tz={tz} owner={owner} missing={got.missing} view="feed" />;
  const layouts = Object.fromEntries(got.jobs.map((j) => [j.id, j.recap]));
  const fed = "missing" in fr ? null : fr;
  // every run's recap: each job's last run and the feed's others
  const others = fed ? fed.runs.filter((r) => got.runs.get(r.job_id)?.id !== r.id) : [];
  const stopped = fed ? fed.runs.filter((r) => r.state === "stopped").map((r) => r.id) : [];
  // one trust read for every tool step's level, for the week's AI-does share; a level that can't be read reads as Ask me
  // and each department's newest report for the Feed's department card (department reports slice 1)
  const [handoffs, cards, stoppedBy, reports] = await Promise.all([jobHandoffs(got.jobs).catch(() => new Map()),
    recapCards([...got.runs.values(), ...others], layouts, new Map([...got.steps, ...(fed?.steps ?? [])])).catch(() => ({})),
    stopped.length ? stoppedByOf(stopped, me.email).catch(() => ({})) : Promise.resolve({}),
    // and how many runs finished since each, so a fresh report shows only Open the report (report card redesign)
    latestReports(now).then(async (r) => ({ r, since: await runsSince(r).catch(() => new Map<string, number>()) })).catch(() => ({ r: new Map(), since: new Map<string, number>() }))]);
  const common = { jobs: got.jobs, runs: got.runs, steps: got.steps, tz, owner, approver, now, me: me.email, waiting: got.waiting, cards };
  if (!fed) return <JobsHome {...common} view="feed" missing={"missing" in fr ? fr.missing : undefined} />;
  const time = thenNow(days, whoCounts(got.jobs, allowedOf(handoffs)), localDate(tz));
  const feed = feedOf({ runs: fed.runs, steps: fed.steps, jobs: got.jobs, recaps: cards, tz, today: localDate(tz), stoppedBy });
  for (const d of feed) for (const c of d.cards) { const r = fed.runs.find((x) => x.id === c.runId); if (r) c.sugg = askSuggestions(r.steps, fed.steps.get(r.id) ?? []).slice(0, 2); }
  const week = feedWeek({ runs: fed.runs.filter((r) => Date.parse(r.started_at) >= Date.parse(since)), steps: fed.steps, time });
  const last = Object.fromEntries([...reports.r].map(([d, r]) => [d, { state: r.state, headline: r.body?.headline ?? null, newRuns: reports.since.get(d) ?? 0, ago: agoWords(r.endedAt ?? r.at, now) }]));
  return <JobsHome {...common} view="feed" feed={{ days: feed, filters: feedFilters(feed), week, reports: last }} />;
}
