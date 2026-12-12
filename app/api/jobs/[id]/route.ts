import { NextResponse, after } from "next/server";
import { continueLong, runChainStep } from "@/core/chain";
import { readContinuePayload } from "@/core/long-run-rules";
import { isUuid, readChainPayload } from "@/core/job-rules";
import { COMPANY_SCOPE, readReportPayload } from "@/core/report-rules";
import { writeCompanyReport, writeReports } from "@/core/reports";
import { saveGoalReadings } from "@/core/goal-readings";
import { readReadingPayload } from "@/core/goal-reading-rules";
import { claimJob, finishJob, type Job } from "@/core/jobs";
import { readHandoffPayload, runHandoffJob } from "@/core/handoffs";
import { readCardPayload, runLearnJob, runReviseJob } from "@/core/revise";
import { runAnswerJob } from "@/core/answer-run";
import { readCheckinPayload, readProjectPayload, runProjectCheckin, runProjectTask } from "@/core/projects";
import { readAnswerPayload } from "@/core/question-rules";
import { readStepPayload, runJobStep } from "@/core/jobmaps";
import { readPrivacyPayload } from "@/core/shopify-webhook-rules";
import { runPrivacy } from "@/core/shopify-privacy";
import { shopifyBillingJob } from "@/core/extensions";
import { cronAuthorized } from "@/core/runs";
import { withOrg } from "@/core/tenancy";
import { traced } from "@/core/trace";

export const maxDuration = 300;

// The worker (docs/tenancy.md, slice 3): runs one job as its org (a chain step, or a department's daily reports). Called by a kick (core/jobs.ts)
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
  return withOrg(org, async () => {
    let job: Job | null;
    try { job = await claimJob(id); }
    catch (e) { console.error(`[jobs] ${id} claim`, e); return NextResponse.json({ error: "Job can't be read" }, { status: 500 }); }
    if (!job) return NextResponse.json({ status: "skipped", summary: "That job isn't waiting, or isn't due yet." });
    const claimed = job;
    after(() => withOrg(org, () => runJob(origin, claimed)));
    return NextResponse.json({ status: "started" }, { status: 202 });
  });
}

async function runJob(origin: string, job: Job): Promise<void> {
  return traced("job", { "operator.job": job.id, "operator.job_kind": job.kind }, () => doJob(origin, job));
}

async function doJob(origin: string, job: Job): Promise<void> {
  try {
    if (job.kind === "report") {
      // a department's reports for the day (overview slice 2), or the company's (slice 3): one model call per period, through withRun
      const r = readReportPayload(job.payload);
      if (!r) return await finishJob(job.id, { failed: true, outcome: "Bad report payload." });
      const res = r.dept === COMPANY_SCOPE ? await writeCompanyReport() : await writeReports(r.dept);
      return await finishJob(job.id, { failed: !res.ok, outcome: res.text, runId: res.runId });
    }
    if (job.kind === "goal_reading") {
      // today's reading of every active goal (overview slice 4): measured in code, one row per goal
      if (!readReadingPayload(job.payload)) return await finishJob(job.id, { failed: true, outcome: "Bad goal reading payload." });
      const res = await saveGoalReadings();
      return await finishJob(job.id, { failed: !res.ok, outcome: res.text });
    }
    if (job.kind === "shopify_privacy") {
      // one of Shopify's privacy requests for a store of this business (one-click Shopify connect slice 2): ids only
      const p = readPrivacyPayload(job.payload);
      if (!p) return await finishJob(job.id, { failed: true, outcome: "Bad Shopify privacy payload." });
      const res = await runPrivacy(p);
      return await finishJob(job.id, { failed: !res.ok, outcome: res.text });
    }
    if (job.kind === "shopify_billing") {
      // the hosted edition's own Shopify Billing (Shopify connect slice 5a): the install read back, and the month's seat charge
      const res = await shopifyBillingJob(job.payload);
      return await finishJob(job.id, { failed: !res.ok, outcome: res.text });
    }
    if (job.kind === "run_continue") {
      // the next hop of a long run (docs/desk.md, "Long runs"): through withRun again, so duty, budget and retire stop it
      const p = readContinuePayload(job.payload);
      if (!p) return await finishJob(job.id, { failed: true, outcome: "Bad run_continue payload." });
      const res = await continueLong(origin, p);
      return await finishJob(job.id, { failed: !!res.failed, outcome: res.outcome, runId: p.runId });
    }
    if (job.kind === "handoff") {
      // hand-offs (docs/handoffs.md): one task handed down the org chart (a run of the callee through withRun), an
      // agent's result once its own team is back, or the answer after a person's Stop
      const p = readHandoffPayload(job.payload);
      if (!p) return await finishJob(job.id, { failed: true, outcome: "Bad handoff payload." });
      const res = await runHandoffJob(p, origin);
      return await finishJob(job.id, { failed: !!res.failed, outcome: res.outcome, runId: res.runId });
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
      return await finishJob(job.id, res);
    }
    if (job.kind === "project_task") {
      // projects (docs/projects.md, slice 1): one task a person started, a run of its agent through withRun
      const p = readProjectPayload(job.payload);
      if (!p) return await finishJob(job.id, { failed: true, outcome: "Bad project_task payload." });
      const res = await runProjectTask(p.taskId, origin);
      return await finishJob(job.id, { failed: !!res.failed, outcome: res.outcome, runId: res.runId });
    }
    if (job.kind === "project_checkin") {
      // projects (docs/projects.md, slice 2): the owner agent's check-in in Ask me or Go, one run through withRun
      const p = readCheckinPayload(job.payload);
      if (!p) return await finishJob(job.id, { failed: true, outcome: "Bad project_checkin payload." });
      const res = await runProjectCheckin(p.checkinId, origin);
      return await finishJob(job.id, { failed: !!res.failed, outcome: res.outcome, runId: res.runId });
    }
    if (job.kind !== "chain_step") return await finishJob(job.id, { failed: true, outcome: `Unknown kind ${job.kind}.` });
    const ctx = readChainPayload(job.payload);
    if (!ctx) return await finishJob(job.id, { failed: true, outcome: "Bad chain step payload." });
    await finishJob(job.id, await runChainStep(origin, ctx));
  } catch (e) {
    console.error(`[jobs] ${job.id}`, e);
    await finishJob(job.id, { failed: true, outcome: e instanceof Error ? e.message : String(e) }).catch((x) => console.error(`[jobs] ${job.id} finish`, x));
  }
}
