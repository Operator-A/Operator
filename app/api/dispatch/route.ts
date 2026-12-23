import { pruneJobFiles } from "@/core/job-files";
import { NextResponse } from "next/server";
import { pruneDeskFiles } from "@/core/desk";
import { failLostRuns } from "@/core/long-run";
import { expireQuestions } from "@/core/questions";
import { expireLessons } from "@/core/memory";
import { expireSuggestions } from "@/core/rule-pages";
import { orgTz } from "@/core/tz";
import { startScheduledJobs } from "@/dashboard/jobmaps";
import { drainStartLines } from "@/dashboard/job-starts";
import { expireWaits } from "@/core/claude-agents";
import { allOrgIds } from "@/core/db";
import { dueJobs, failMissed, failStale, kick } from "@/core/jobs";
import { orgOn } from "@/core/org-switch";
import { cronAuthorized } from "@/core/runs";
import { withOrg } from "@/core/tenancy";
import { sendOpsAlerts } from "@/core/ops";
import { sendChannelCards } from "@/core/channels";
import { applyTrusted } from "@/core/gateway";
import { controlsOn } from "@/dashboard/session";
import { hostsManyBusinesses } from "@/core/admin-org";
import { syncBrain } from "@/core/shared-brain";
import { takeSnapshot } from "@/core/brain";
import { pruneEvents } from "@/core/events";
import { snapHandoffDay, tickJobRuns } from "@/core/jobmaps";
import { finishKeyChange, moveOrgKey, refreshDormantShopify } from "@/integrations/mcp";
import { withUseBy } from "@/core/vault-use-by";
import { pruneVaultUses } from "@/core/vault-uses";
import { saveDailyNumbers } from "@/core/daily-numbers";

export const maxDuration = 60;

// The scheduler: the one Vercel Schedule (vercel.json "dispatch", every 15 minutes; this plan's schedules run up to 15 minutes late, so it can't be more often). For each org in
// turn, as that org (docs/tenancy.md, slice 3): it starts the jobs whose schedule came due (docs/job-maps.md), marks failed the jobs that never finished (and the waiting ones more than 2 hours past their start), and kicks
// the jobs that are due (a step whose "not before" time has come, or one whose kick was lost). Once an hour it saves yesterday's
// daily numbers and fills any missing day of the last two weeks, in code (core/daily-numbers.ts, docs/daily-numbers.md). The
// work itself runs in workers (/api/jobs/<id>), each its own request through withRun. While an org
// is off (core/org-switch.ts, docs/org-schedule.md) no job of it starts on its own. Last, it emails the owner any new
// Fix-now finding of the Ops check (core/ops.ts, docs/ops.md). In between, with DASHBOARD_CONTROLS on, it applies
// what earned trust let through (core/gateway applyTrusted, card 7): actions whose undo window has
// passed, and actions at Act, each re-checked and run as its agent. On a deployment that hosts many businesses (core/admin-org.ts) it also takes the
// business's shared-brain snapshot once a day (core/brain.ts, docs/shared-brain.md): counts from the
// business's own rows, kept in its own row; sharing off deletes it. After every business, syncBrain
// (core/shared-brain.ts) runs the weekly sync of the counted patterns into Hindsight (card 232).
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const origin = new URL(req.url).origin;
  const now = Date.now();
  const orgs: Record<string, unknown>[] = [];
  let ids: string[];
  try { ids = await allOrgIds(); }
  catch (e) { return NextResponse.json({ error: `Orgs can't be read: ${e instanceof Error ? e.message : e}` }, { status: 500 }); }
  for (const org of ids) {
    try { orgs.push({ org, ...(await withOrg(org, () => withUseBy({ kind: "scheduler" }, () => schedule(origin, now)))) }); }
    catch (e) { console.error(`[dispatch] ${org}`, e); orgs.push({ org, error: e instanceof Error ? e.message : String(e) }); }
  }
  // once per round, after every business: the weekly shared-brain sync (core/shared-brain.ts; never throws)
  const brain = await syncBrain(now);
  // the weekly sync's result goes to the logs too, so it can be checked there (not when it is off or not due)
  if (brain && brain !== "not due" && brain !== "off") console.log("[dispatch] shared brain:", brain);
  return NextResponse.json({ orgs, brain });
}

async function schedule(origin: string, now: number) {
  const [on, tz] = await Promise.all([orgOn(), orgTz()]);
  await pruneEvents(now).catch((e) => console.error("[dispatch] prune events", e instanceof Error ? e.message : e));
  // runs in Claude with no result after 24 hours count as failed; never stops the scheduler
  const expired = await expireWaits(now).catch((e) => { console.error("[dispatch] claude waits", e instanceof Error ? e.message : e); return 0; });
  // desk files removed more than 30 days ago are deleted for good (agent desk slice 2); never stops the scheduler
  const deskGone = await pruneDeskFiles(now).catch((e) => { console.error("[dispatch] desk files", e instanceof Error ? e.message : e); return 0; });
  // job pictures and uploads past their 90 days are deleted (jobs slice 5a); never stops the scheduler
  const jobFilesGone = await pruneJobFiles(now).catch((e) => { console.error("[dispatch] job files", e instanceof Error ? e.message : e); return 0; });
  // a long run whose next hop never ran is marked failed (docs/desk.md, "Long runs"); never stops the scheduler
  const lostRuns = await failLostRuns(now).catch((e) => { console.error("[dispatch] long runs", e instanceof Error ? e.message : e); return 0; });
  // questions past their wait take their default and start their follow-up run (docs/inbox.md, slice 2); never stops the scheduler
  const questionsExpired = await expireQuestions(now).catch((e) => { console.error("[dispatch] questions", e instanceof Error ? e.message : e); return 0; });
  // lessons nobody kept or discarded in 14 days drop off (docs/learning.md, slice 2); never stops the scheduler
  const lessonsExpired = await expireLessons(now).catch((e) => { console.error("[dispatch] lessons", e instanceof Error ? e.message : e); return 0; });
  // suggested rules nobody kept or dropped in 14 days drop off (docs/rules.md, slice 3); never stops the scheduler
  const rulesExpired = await expireSuggestions(now).catch((e) => { console.error("[dispatch] rule suggestions", e instanceof Error ? e.message : e); return 0; });
  // a store connected through OPERATOR's Shopify app that nobody used: its refresh token is renewed before its 90 days run out (Shopify connect slice 2); never stops the scheduler
  const shopify = await refreshDormantShopify(now).catch((e) => { console.error("[dispatch] shopify refresh", e instanceof Error ? e.message : e); return "failed"; });
  // with the key service on, a data key still locked by MCP_SECRET_KEY moves onto it (docs/tenancy.md, "The key service"); never stops the scheduler
  const vault = await moveOrgKey().catch((e) => { console.error("[dispatch] vault move", e instanceof Error ? e.message : e); return "failed"; });
  // a key change the owner started carries on, and the old key is destroyed once nothing is left on it (docs/tenancy.md, "Changing a business's key"); never stops the scheduler
  const keyChange = await finishKeyChange().catch((e) => { console.error("[dispatch] key change", e instanceof Error ? e.message : e); return "failed"; });
  // key use rows past their 30 days are deleted (docs/tenancy.md, "Key use"); never stops the scheduler
  const keyUsesGone = await pruneVaultUses(now).catch((e) => { console.error("[dispatch] key use", e instanceof Error ? e.message : e); return 0; });
  // jobs (docs/job-maps.md): each running job moves on, so a step holding on a card settles once the card is applied; never stops the scheduler
  // jobs on a schedule (slice 2, part 2): each due one starts once, through preflight, only while the business is on; never stops the scheduler
  const jobStarts = on ? await startScheduledJobs(origin, now, tz).catch((e) => { console.error("[dispatch] job starts", e instanceof Error ? e.message : e); return []; }) : [];
  // who does each step, counted once a day for the Overview's then/now bars (overview map slice 2); never stops the scheduler
  const handoffDay = await snapHandoffDay(now, tz).catch((e) => { console.error("[dispatch] handoff day", e instanceof Error ? e.message : e); return false; });
  // yesterday's numbers, and any missing day of the last two weeks, saved in code for Week over week and the brief (docs/daily-numbers.md); never stops the scheduler
  const dailyNumbers = await saveDailyNumbers(now).catch((e) => { console.error("[dispatch] daily numbers", e instanceof Error ? e.message : e); return "failed"; });
  const stale = await failStale(now);
  // a step whose kicks kept failing is skipped once it is hours late, not run at the wrong time of day
  const missed = await failMissed(now);
  const due = await dueJobs(now);
  await Promise.all(due.map((id) => kick(origin, id)));
  // trusted actions never stop the scheduler; with controls off they wait, as approved ones do
  const trusted = controlsOn() ? await applyTrusted(new Date(now)).catch((e) => { console.error("[dispatch] trusted", e instanceof Error ? e.message : e); return null; }) : null;
  // after trusted actions are applied, so a step holding on one settles in this same round
  const jobRuns = await tickJobRuns(origin).catch((e) => { console.error("[dispatch] job runs", e instanceof Error ? e.message : e); return 0; });
  // starts waiting in line for a job that was running when its event came (job starts slice 1): one per job, only while on
  const lineStarts = on ? await drainStartLines(origin, now).catch((e) => { console.error("[dispatch] start lines", e instanceof Error ? e.message : e); return 0; }) : 0;
  // alerts read the state after this round's work, and never stop the scheduler
  // the shared-brain snapshot never stops the scheduler either; at most one a day
  const brain = hostsManyBusinesses() ? await takeSnapshot().catch((e) => { console.error("[dispatch] brain", e instanceof Error ? e.message : e); return "failed"; }) : null;
  const alerted = await sendOpsAlerts(origin, now).catch((e) => { console.error("[dispatch] alerts", e instanceof Error ? e.message : e); return []; });
  // channels (docs/channels.md): each linked approver's new cards, one message a round, outside their quiet hours
  const channelled = await sendChannelCards(origin, now).catch((e) => { console.error("[dispatch] channels", e instanceof Error ? e.message : e); return 0; });
  return { on, jobStarts, lineStarts, shopify, vault, keyChange, keyUsesGone, dailyNumbers, jobRuns, handoffDay, kicked: due.length, expired, deskGone, jobFilesGone, lostRuns, questionsExpired, lessonsExpired, rulesExpired, stale, missed, trusted, brain, alerted, channelled };
}
