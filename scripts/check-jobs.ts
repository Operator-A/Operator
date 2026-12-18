// The job queue's rules (core/job-rules.ts, docs/tenancy.md slice 3). Run: npm run check:jobs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { migration } from "./lib/schema";
import { join } from "node:path";
import { JOB_KINDS, LOOP_STATUS, QUEUED_WAIT_MS, queuedLine, MISSED_MS, RUN_HERE_MS, STALE_MS, fetchFailure, isUuid, kickHeaders, outcomeText, runsHere } from "../core/job-rules";

const C = "0e1a7c4e-0001-4000-8000-0000000000aa";

assert.ok(!(JOB_KINDS as readonly string[]).includes("chain_step"), "chains were removed (jobs slice 2): no chain step jobs");
assert.ok(isUuid(C) && !isUuid("x") && !isUuid(undefined));
assert.equal(outcomeText("x".repeat(2000)).length, 1000);
// a claimed job is only called stale after a worker's limit (300 s) has surely passed
const worker = readFileSync(join(process.cwd(), "app/api/jobs/[id]/route.ts"), "utf8");
const limit = Number(/maxDuration = (\d+)/.exec(worker)?.[1]);
assert.ok(limit > 0 && STALE_MS > limit * 1000, "STALE_MS is longer than the worker's maxDuration");

// a kick always carries the bearer, and Vercel's protection bypass only when the project has one
assert.deepEqual(kickHeaders("cron-secret-123"), { authorization: "Bearer cron-secret-123" });
assert.deepEqual(kickHeaders("cron-secret-123", "bypass-456"), { authorization: "Bearer cron-secret-123", "x-vercel-protection-bypass": "bypass-456" });
assert.deepEqual(kickHeaders("cron-secret-123", ""), { authorization: "Bearer cron-secret-123" });
const jobsTs = readFileSync(join(process.cwd(), "core/jobs.ts"), "utf8");
assert.match(jobsTs, /headers: kickHeaders\(env\.cronSecret, env\.vercelBypass\)/, "kick sends kickHeaders");
assert.match(jobsTs, /redirect: "error"/, "a kick carries a secret, so it never follows a redirect");
assert.match(jobsTs, /scrubSecrets\(fetchFailure\(e\), \[env\.cronSecret, env\.vercelBypass\]\)/, "a failed kick's log is scrubbed of both secrets");
// Vercel's loop guard (508): the kicking worker runs the job itself, only inside a worker with room in its 300 s limit
assert.equal(LOOP_STATUS, 508);
assert.ok(runsHere(508, 30_000, true), "a 508 30 s into a worker runs here");
assert.ok(!runsHere(508, RUN_HERE_MS, true), "not once 150 s of the 300 s are used");
assert.ok(!runsHere(508, 1_000, false), "not outside a worker (a page's action or the scheduler): the scheduler picks it up");
assert.ok(!runsHere(500, 1_000, true) && !runsHere(401, 1_000, true), "only a 508 runs here; other refusals wait for the scheduler");
assert.ok(!runsHere(508, -1, true), "no start time, no run here");
assert.ok(RUN_HERE_MS + 4 * 37_000 <= 300_000, "room for 4x the longest step seen (37 s) inside the worker's 300 s");
assert.match(jobsTs, /runsHere\(res\.status, w \? Date\.now\(\) - w\.startedAt : -1, !!w\)\) \{ w!\.runHere\(id\); return; \}/, "kick runs a refused job in the worker");
const workerRoute = readFileSync("app/api/jobs/[id]/route.ts", "utf8");
assert.match(workerRoute, /inWorker\(here\(org, origin, startedAt\), \(\) => runJob\(origin, claimed\)\)/, "the worker runs its job as a worker");
assert.match(workerRoute, /runHere: \(id\) => after\(\(\) => withOrg\(org, async \(\) => \{\n\s+const job = await claimJob\(id\)/, "a job run here is claimed as the worker's org, so it runs once");
// a queued step that no worker picked up says the scheduler will start it, so the owner doesn't stop a run that's only waiting
assert.equal(queuedLine(null), "Queued");
assert.equal(queuedLine(QUEUED_WAIT_MS - 1), "Queued");
assert.match(queuedLine(QUEUED_WAIT_MS), /next scheduler round .*carries on by itself/);
assert.match(readFileSync("core/jobmaps.ts", "utf8"), /lines\[x\.key\] = queuedLine\(waitedMs\.get\(x\.id\) \?\? null\)/, "the job page's pulse uses queuedLine");
// a failed kick says why: undici hides the reason in the cause
const undici = Object.assign(new TypeError("fetch failed"), { cause: new Error("unexpected redirect") });
assert.equal(fetchFailure(undici), "fetch failed: unexpected redirect");
assert.equal(fetchFailure(new Error("The operation was aborted due to timeout")), "The operation was aborted due to timeout");
assert.equal(fetchFailure("x"), "x");
// a waiting job hours late is skipped, not run at the wrong time of day; a scheduler round late is still run
assert.ok(MISSED_MS >= 60 * 60_000 && MISSED_MS <= 6 * 60 * 60_000, "MISSED_MS is between 1 and 6 hours");
assert.ok(MISSED_MS > 2 * 15 * 60_000, "longer than a late scheduler round");
const dispatch = readFileSync(join(process.cwd(), "app/api/dispatch/route.ts"), "utf8");
assert.ok(dispatch.indexOf("failMissed(now)") > 0 && dispatch.indexOf("failMissed(now)") < dispatch.indexOf("dueJobs(now)"), "missed jobs are failed before due jobs are kicked");

// the table allows exactly the kinds the code knows, and holds each job to its org
const sql = migration("20261205090000_jobs.sql"); // check:baseline checks the kinds in the public repo
if (sql) {
  const kinds = /kind text not null check \(kind in \(([^)]*)\)\)/.exec(sql)?.[1].split(",").map((s) => s.trim().replace(/'/g, ""));
  assert.deepEqual(kinds, [...JOB_KINDS]);
  assert.match(sql, /unique \(org_id, dedupe_key\)/);
  assert.match(sql, /create policy org_rows on jobs/);
}

// the agent route still refuses trigger=chain
const agentRoute = readFileSync(join(process.cwd(), "app/api/agents/[agent]/route.ts"), "utf8");
assert.match(agentRoute, /asked === "chain"\) return NextResponse\.json\(\{ error/);

console.log(`check:jobs ok (${JOB_KINDS.length} kind)`);
