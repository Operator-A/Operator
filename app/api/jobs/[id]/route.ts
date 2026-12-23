import { NextResponse, after } from "next/server";
import { continueLong } from "@/core/long-hop";
import { readContinuePayload } from "@/core/long-run-rules";
import { isUuid } from "@/core/job-rules";
import { claimJob, finishJob, inWorker, type Job, type Worker } from "@/core/jobs";
import { readCardPayload, runLearnJob, runReviseJob } from "@/core/revise";
import { runAnswerJob } from "@/core/answer-run";
import { readAnswerPayload } from "@/core/question-rules";
import { readStepPayload, runJobStep } from "@/core/jobmaps";
import { readSummaryPayload, runSummaryJob } from "@/core/run-summary";
import { readReportPayload, runReportJob } from "@/core/dept-reports";
import { orgOn } from "@/core/org-switch";
import { drainStartLines } from "@/dashboard/job-starts";
import { readPrivacyPayload } from "@/core/shopify-webhook-rules";
import { runPrivacy } from "@/core/shopify-privacy";
import { cronAuthorized } from "@/core/runs";
import { withOrg } from "@/core/tenancy";
import { traced } from "@/core/trace";

export const maxDuration = 300;

// The worker (docs/tenancy.md, slice 3): runs one job as its org (a job map's step, a long run's next hop, a follow-up, a department report). Called by a kick (core/jobs.ts)
// with the CRON_SECRET bearer and ?org=<org>. Everything here runs as that org, so the job is read
// through db() scoped to it, and with the database lock on, with that org's token: a job of another
// org can't be claimed whatever the request says. It claims the job, answers, then does the work
// after the answer, in this request's own time limit.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const url = new URL(req.url);
  const id = (await params).id, org = url.searchParams.get("org");
  if (!isUuid(id) || !isUuid(org)) return NextResponse.json({ error: "Bad job" }, { status: 400 });
  const origin = url.origin;
  const startedAt = Date.now();
  return withOrg(org, async () => {
    let job: Job | null;
    try { job = await claimJob(id); }
    catch (e) { console.error(`[jobs] ${id} claim`, e); return NextResponse.json({ error: "Job can't be read" }, { status: 500 }); }
    if (!job) return NextResponse.json({ status: "skipped", summary: "That job isn't waiting, or isn't due yet." });
    const claimed = job;
    after(() => withOrg(org, () => inWorker(here(org, origin, startedAt), () => runJob(origin, claimed))));
    return NextResponse.json({ status: "started" }, { status: 202 });
  });
}

/**
 * This request as a worker: a kick Vercel refused as a loop (508) runs here instead, after this job, in this request's
 * own time (core/jobs.ts kick). It claims the job like any worker, so it still runs once however often it is kicked.
 */
function here(org: string, origin: string, startedAt: number): Worker {
  const w: Worker = {
    startedAt,
    runHere: (id) => after(() => withOrg(org, async () => {
      const job = await claimJob(id).catch((e) => { console.error(`[jobs] ${id} claim here`, e); return null; });
      if (job) await inWorker(w, () => runJob(origin, job));
    })),
  };
  return w;
}

async function runJob(origin: string, job: Job): Promise<void> {
  return traced("job", { "operator.job": job.id, "operator.job_kind": job.kind }, () => doJob(origin, job));
}

async function doJob(origin: string, job: Job): Promise<void> {
  try {
    if (job.kind === "report") {
      // a department report (department reports slice 1, decided 2026-12-22): a run of the hidden Department reports agent through withRun
      const p = readReportPayload(job.payload);
      if (!p) return await finishJob(job.id, { failed: true, outcome: "Bad report payload." });
      return await finishJob(job.id, await runReportJob(p));
    }
    if (job.kind === "shopify_privacy") {
      // one of Shopify's privacy requests for a store of this business (one-click Shopify connect slice 2): ids only
      const p = readPrivacyPayload(job.payload);
      if (!p) return await finishJob(job.id, { failed: true, outcome: "Bad Shopify privacy payload." });
      const res = await runPrivacy(p);
      return await finishJob(job.id, { failed: !res.ok, outcome: res.text });
    }
    if (job.kind === "run_continue") {
      // the next hop of a long run (docs/desk.md, "Long runs"): through withRun again, so duty, budget and retire stop it
      const p = readContinuePayload(job.payload);
      if (!p) return await finishJob(job.id, { failed: true, outcome: "Bad run_continue payload." });
      const res = await continueLong(origin, p);
      return await finishJob(job.id, { failed: !!res.failed, outcome: res.outcome, runId: p.runId });
    }
    if (job.kind === "answer") {
      // Answer cards (docs/inbox.md, inbox slice 2): one follow-up run of the agent that asked, through withRun
      const p = readAnswerPayload(job.payload);
      if (!p) return await finishJob(job.id, { failed: true, outcome: "Bad answer payload." });
      const res = await runAnswerJob(p, origin);
      return await finishJob(job.id, { failed: !!res.failed, outcome: res.outcome, runId: res.runId });
    }
    if (job.kind === "revise" || job.kind === "learn") {
      // approval cards slice 2 (docs/trust.md): a revision after an approver's send-back, or a lesson after an edit, each
      // one run of the agent that wrote the draft through withRun
      const p = readCardPayload(job.payload);
      if (!p) return await finishJob(job.id, { failed: true, outcome: `Bad ${job.kind} payload.` });
      const res = job.kind === "revise" ? await runReviseJob(p) : await runLearnJob(p);
      return await finishJob(job.id, { failed: !!res.failed, outcome: res.outcome, runId: res.runId });
    }
    if (job.kind === "jobmap_step") {
      // one model or tool step of a job (docs/job-maps.md): a run of the step's hidden doer through withRun
      const p = readStepPayload(job.payload);
      if (!p) return await finishJob(job.id, { failed: true, outcome: "Bad jobmap_step payload." });
      const res = await runJobStep(p.stepId, origin);
      // a run that just ended lets the next start waiting in line for its job go (job starts slice 1), only while on
      if (await orgOn().catch(() => false)) await drainStartLines(origin).catch((e) => console.error("[jobs] start lines", e instanceof Error ? e.message : e));
      return await finishJob(job.id, res);
    }
    if (job.kind === "run_summary") {
      // a run's one short summary for its cards (clearer run cards slice 2): a run of the hidden Run summary agent through withRun
      const p = readSummaryPayload(job.payload);
      if (!p) return await finishJob(job.id, { failed: true, outcome: "Bad run_summary payload." });
      return await finishJob(job.id, await runSummaryJob(p));
    }
    return await finishJob(job.id, { failed: true, outcome: `Unknown kind ${job.kind}.` });
  } catch (e) {
    console.error(`[jobs] ${job.id}`, e);
    await finishJob(job.id, { failed: true, outcome: e instanceof Error ? e.message : String(e) }).catch((x) => console.error(`[jobs] ${job.id} finish`, x));
  }
}
