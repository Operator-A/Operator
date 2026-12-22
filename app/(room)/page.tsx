import { redirect } from "next/navigation";
import { inSetup } from "@/core/setup";
import { getTz, requireSession } from "@/dashboard/data";
import { allowedOf, feedRuns, handoffHistory, jobHandoffs, listJobs, stoppedByOf } from "@/core/jobmaps";
import { readyOf, thenNow, whoCounts } from "@/core/overview-rules";
import { FEED_CAPS, feedFilters, feedOf, feedWeek } from "@/core/overview-feed-rules";
import { askSuggestions } from "@/core/run-ask-rules";
import { TRUST } from "@/core/trust-rules";
import { clockNow, localDate } from "@/core/time";
import { JobsHome } from "@/dashboard/components/jobs";
import { recapCards } from "@/core/recaps";
import { atLeast } from "@/core/roles";

// Home is the Overview (docs/overview.md, decided 2026-12-13): every department's jobs as a bundle of steps (Map), or every
// job run of the last 7 days as a feed of cards (Feed, ?view=feed; it replaced the List, decided 2026-12-21, and ?view=list
// goes to it). A business still setting up goes to /start first. Read rounds: the session, time zone, jobs with their latest
// runs and the daily who-does-it rows side by side (then those runs' steps, in listJobs), with the Feed's runs and their
// steps beside them; then one trust read for every tool step's level, beside the runs' recaps (their metrics, cards and
// files, then the pictures' links) and who stopped each stopped run (the audit log). Squares, counts, cards and the week are worked out in code (core/overview-rules.ts,
// core/overview-feed-rules.ts).
// every Control Room page has the same limit, so a click lands on a warm function (layout.tsx)
export const maxDuration = 300;

export default async function Home({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  if (await inSetup()) redirect("/start");
  const { view: v } = await searchParams;
  if (v === "list") redirect("/?view=feed");
  const view = v === "feed" ? "feed" : "map";
  const since = new Date(clockNow() - FEED_CAPS.days * 864e5).toISOString();
  const [me, tz, got, days, fr] = await Promise.all([requireSession(), getTz(), listJobs(), handoffHistory(),
    view === "feed" ? feedRuns(since, FEED_CAPS.cards).catch(() => ({ missing: "The feed couldn't be read." })) : Promise.resolve(null)]);
  const owner = atLeast(me.role, "owner");
  // Run on a job started by hand, and Ask about a run, show to members who may start runs; the actions check the role again
  const approver = atLeast(me.role, "approver"), now = clockNow();
  if ("missing" in got) return <JobsHome jobs={[]} runs={new Map()} steps={new Map()} tz={tz} owner={owner} missing={got.missing} view={view} />;
  const layouts = Object.fromEntries(got.jobs.map((j) => [j.id, j.recap]));
  const fed = fr && !("missing" in fr) ? fr : null;
  // each job's last run as its recap's line and thumbnail (run recaps slice 3); on the Feed, every run's recap too
  const others = fed ? fed.runs.filter((r) => got.runs.get(r.job_id)?.id !== r.id) : [];
  const cardsOf = () => recapCards([...got.runs.values(), ...others], layouts, new Map([...got.steps, ...(fed?.steps ?? [])])).catch(() => ({}));
  // a level that can't be read reads as Ask me: the map never shows a step as freer than it is
  const stopped = fed ? fed.runs.filter((r) => r.state === "stopped").map((r) => r.id) : [];
  const [handoffs, cards, stoppedBy] = await Promise.all([jobHandoffs(got.jobs).catch(() => new Map()), cardsOf(), stopped.length ? stoppedByOf(stopped, me.email).catch(() => ({})) : Promise.resolve({})]);
  const allow = allowedOf(handoffs);
  const time = thenNow(days, whoCounts(got.jobs, allow), localDate(tz));
  const common = { jobs: got.jobs, runs: got.runs, steps: got.steps, tz, owner, approver, now, me: me.email, waiting: got.waiting, cards };
  if (view === "map") return <JobsHome {...common} view="map" more={{ allow, time, ready: readyOf(got.jobs, handoffs, TRUST.window) }} />;
  if (!fed) return <JobsHome {...common} view="feed" missing={fr && "missing" in fr ? fr.missing : undefined} />;
  const feed = feedOf({ runs: fed.runs, steps: fed.steps, jobs: got.jobs, recaps: cards, tz, today: localDate(tz), stoppedBy });
  for (const d of feed) for (const c of d.cards) { const r = fed.runs.find((x) => x.id === c.runId); if (r) c.sugg = askSuggestions(r.steps, fed.steps.get(r.id) ?? []).slice(0, 2); }
  const week = feedWeek({ runs: fed.runs.filter((r) => Date.parse(r.started_at) >= Date.parse(since)), steps: fed.steps, time });
  return <JobsHome {...common} view="feed" feed={{ days: feed, filters: feedFilters(feed), week }} />;
}
