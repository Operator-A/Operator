// The job queue's rules (docs/tenancy.md, slice 3), pure so `npm run check:jobs` can test them.
// A job is a row in `jobs`: work that runs on its own (a job map's step, a report), picked up by a worker
// request (/api/jobs/<id>) that runs it as the job's org.

export const JOB_KINDS = ["report", "shopify_privacy", "run_continue", "answer", "revise", "learn", "jobmap_step", "run_summary"] as const;
export type JobKind = (typeof JOB_KINDS)[number];

/** A claimed job that hasn't finished after this long is marked failed: longer than a worker's 300 s limit. */
export const STALE_MS = 6 * 60_000;
/**
 * A waiting job more than this long past its start time is marked failed, not started: a step meant
 * for the morning shouldn't run in the evening because its kicks were failing. Longer than the
 * scheduler's own lateness (a 15-minute schedule that may run 15 minutes late), with room to spare.
 */
export const MISSED_MS = 2 * 60 * 60_000;
export const MISSED_OUTCOME = "Never started: more than 2 hours past its start time, so it was skipped rather than run late.";
/** How many due jobs one scheduler call starts per org. */
export const DUE_LIMIT = 20;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: unknown): s is string => typeof s === "string" && UUID.test(s);

/**
 * The headers of a kick (core/jobs.ts): the CRON_SECRET bearer, and Vercel's protection bypass when
 * the project has one, so Vercel Authentication answers the worker instead of a sign-in redirect.
 */
export function kickHeaders(cronSecret: string, bypass?: string): Record<string, string> {
  return { authorization: `Bearer ${cronSecret}`, ...(bypass ? { "x-vercel-protection-bypass": bypass } : {}) };
}

/** Why a fetch failed, in words: undici's "fetch failed" hides the reason in its cause (e.g. "unexpected redirect"). */
export function fetchFailure(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  const c = (e as Error & { cause?: unknown }).cause;
  const why = c instanceof Error ? c.message : typeof c === "string" ? c : "";
  return why && why !== e.message ? `${e.message}: ${why}` : e.message;
}

/**
 * Vercel's recursion guard (decided 2026-12-17): every fetch a function makes carries the x-vercel-id of the request
 * that made it, and a chain of functions calling the app too deep is refused with 508 Loop Detected. A job map run is
 * such a chain (each step's worker kicks the next), so a long run's later kicks come back 508 and the step waited for
 * the scheduler's next round. On a 508 the worker that kicked runs the job itself, in its own request's time, when it
 * has room: no new function call and no new service, so it costs nothing extra.
 */
export const LOOP_STATUS = 508;
/** A worker runs a refused job itself only while this much of its 300 s limit is used: 150 s left is 4x the longest step seen. */
export const RUN_HERE_MS = 150_000;
/** Whether a kick that answered `status` is run by the kicking worker itself, `usedMs` into its request. */
export const runsHere = (status: number, usedMs: number, inWorker: boolean): boolean =>
  status === LOOP_STATUS && inWorker && usedMs >= 0 && usedMs < RUN_HERE_MS;

/** A queued step whose job no worker has picked up after this long is waiting for the scheduler's next round. */
export const QUEUED_WAIT_MS = 60_000;
/** The live line under a queued step (job page): plain "Queued", or, once its start was missed, that the scheduler will
 *  start it by itself, so the owner doesn't stop a run that is only waiting. */
export const queuedLine = (waitingMs: number | null): string =>
  waitingMs != null && waitingMs >= QUEUED_WAIT_MS ? "Waiting for the next scheduler round (every 15 minutes). It carries on by itself." : "Queued";

/** Text for the outcome column, cut to fit. */
export const outcomeText = (s: string) => (s.length > 1000 ? `${s.slice(0, 997)}...` : s);
