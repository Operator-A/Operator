import "server-only";
// Run plumbing shared by every agent: the run log, the enabled flag, the daily budget and
// department budget checks, and the cron bearer check.
import { readSetupState, setupRunBlock } from "@/core/setup-rules";
import { INTERVIEW_TRIGGER } from "@/core/brand-interview-rules";
import { traced } from "@/core/trace";
import { db } from "@/core/db";
import { agentSpend } from "@/core/usage";
import { env } from "@/core/env";
import { agentDepartment, claimBudgetAlert, deptBudgetBlock } from "@/core/org";
import { emailOwner, hasEmail } from "@/integrations/email";
import { planBlock, runEnded } from "@/core/extensions";
import { billingNow } from "@/integrations/anthropic";
import type { Billing } from "@/core/cost-rules";
import type { Brief } from "@/core/run-brief-rules";
import { afterLoad, loadMemory, loadSummary, saveLeftOff, saveLesson, saveWorking, type MemoryLoad } from "@/core/memory";
import { isWorkTrigger } from "@/core/learning-rules";
import { suggestSkill } from "@/core/skills";

/** Vercel Cron sends `Authorization: Bearer $CRON_SECRET`; manual runs use the same header. */
export const cronAuthorized = (req: Request) => !!env.cronSecret && req.headers.get("authorization") === `Bearer ${env.cronSecret}`;

/** The business a call with the cron secret names (?org=<org id>); no business is assumed (card 135). */
export const orgParam = (req: Request): string | null => {
  const v = new URL(req.url).searchParams.get("org")?.trim().toLowerCase() ?? "";
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v) ? v : null;
};
export const NO_ORG_PARAM = "Name the business: add ?org=<its org id>.";

export interface RunResult {
  status: "ok" | "skipped"; summary: string; tokensIn?: number; tokensOut?: number; costUsd?: number;
  /**
   * Lines the agent wants for its next run, set only when the model actually read its memory.
   * withRun caps and cleans them (core/memory.ts saveWorking); [] clears working memory.
   */
  remember?: string[];
  /** Where it left off, for its next run (agent desk slice 1); withRun cleans and saves it beside `remember`. */
  leftOff?: string;
  /** A lesson the run suggests (docs/learning.md, slice 2): withRun checks it against the evidence the run was handed and saves it waiting for Keep. */
  lesson?: unknown;
  /** A skill the run suggests (docs/skills.md, slice 2): withRun checks it and saves it waiting for the owner's Keep. */
  skill?: unknown;
  /** The run read something written outside the business (web, email, another company's server, another agent): its notes say so. */
  outside?: boolean;
  /** For an agent that keeps no working memory: the model read its memory, so next-run notes count down. */
  readMemory?: boolean;
  /** Numbers computed in code (core/flow.ts METRICS), for chain checks and hand-offs. */
  metrics?: Record<string, number>;
  /** A long run saved its place and queued its next hop (docs/desk.md): the run row stays running, nothing is saved yet. */
  hopped?: boolean;
  /** The run's brief (docs/run-briefs.md): one line, found, missing, next steps, write-up; withRun saves it on the run. */
  brief?: Brief;
}

/** Which chain a run belongs to (core/chain.ts). */
export interface RunChain { chainId: string; key: string; step: number; parent?: string }

/**
 * Why the agent may not run now (disabled, over today's budget, its department over this
 * month's budget, or the business's plan, core/extensions.ts), or null. A Preview (Setup tab) writes and sends nothing, so it may run while
 * the agent is off duty; it still needs budget. A setup run (docs/setup.md) is only the store snapshot under the
 * Chief of Staff before the business has departments, or the first run of the agent the founder picked (setupRunBlock).
 * A brand interview message (trigger "interview", only ever the company seat agent, core/brand-interview.ts) may run
 * while that agent is off duty, like a Preview: a new business's chief of staff starts off duty (brand book onboarding
 * slice 1, decided 2026-12-03). It still needs budget and stays under the interview's own cap. A retired agent never
 * runs (hire, train and retire slice 2).
 */
async function blockedReason(agentId: string, trigger: string, billing: Billing) {
  // stage comes with hire, train and retire (slice 1's migration); the older shape until it is applied
  const { data: agent } = await db().from("agents").select("enabled, daily_budget_usd, stage").eq("id", agentId).single()
    .then((x) => (x.error ? db().from("agents").select("enabled, daily_budget_usd").eq("id", agentId).single() : x)) as { data: { enabled: boolean; daily_budget_usd: number; stage?: string | null } | null };
  if (!agent) return "Agent is not in the agents table.";
  // a retired agent never runs, not even a Preview or an interview message (docs/lifecycle.md, slice 2); Rehire first
  if (agent.stage === "retired") return "Agent is retired.";
  if (trigger === "setup") {
    const [depts, row] = await Promise.all([db().from("departments").select("id", { count: "exact", head: true }), db().from("policies").select("value_json").eq("key", "setup").maybeSingle()]);
    if (depts.error || row.error) return `Couldn’t check setup: ${(depts.error ?? row.error)!.message.slice(0, 100)}`;
    const why = setupRunBlock({ agentId, enabled: !!agent.enabled, departments: depts.count ?? 0, state: readSetupState((row.data as { value_json?: unknown } | null)?.value_json) });
    if (why) return why;
  } else if (!agent.enabled && trigger !== "preview" && trigger !== INTERVIEW_TRIGGER) return "Agent is disabled.";
  const since = new Date(); since.setUTCHours(0, 0, 0, 0);
  const spent = await agentSpend(agentId, since.toISOString());
  if (spent >= Number(agent.daily_budget_usd)) return `Daily budget of $${agent.daily_budget_usd} reached ($${spent.toFixed(2)} spent).`;
  return (await deptBlocked(agentId)) ?? planBlock({ kind: "run", agentId, trigger, billing });
}

/**
 * The department budget (docs/org-chart.md, slice 2): the agents seated in a department share its
 * monthly budget, on top of each one's daily budget. The first skip of the month emails the owner. No
 * org chart, no department or no department budget: nothing to check. Spend that can't be read
 * blocks the run, since it can't be shown to be under the budget.
 */
async function deptBlocked(agentId: string): Promise<string | null> {
  let at: Awaited<ReturnType<typeof agentDepartment>>;
  try { at = await agentDepartment(agentId, { spend: true }); }
  catch (e) { return `Couldn’t check the department budget: ${(e instanceof Error ? e.message : String(e)).slice(0, 100)}.`; }
  const why = at && deptBudgetBlock(at.dept, at.spentUsd);
  if (!at || !why) return null;
  try {
    if ((await hasEmail()) && (await claimBudgetAlert(at.dept.id))) {
      const line = `${why} Its agents’ runs are skipped at $0 until next month, or until you raise the budget in ${at.dept.name}’s settings (the gear on its page).`;
      await emailOwner(`${at.dept.name} reached its monthly AI budget`, `<p>${line.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`, line);
    }
  } catch { /* an alert that can't be sent never changes the skip */ }
  return why;
}

/**
 * Run one agent job with a row in agent_runs around it; a failure is recorded, then rethrown.
 * Every agent gets its memory loaded after the on-duty and budget check (a skipped
 * run loads nothing) and leave working memory when the run finishes. A memory store that can't
 * be read never stops the run: the job gets null and the summary says so.
 * Trigger "preview" (a try from the builder) loads none: the job reads memory itself without
 * changing it.
 */
export async function withRun(agentId: string, trigger: string, job: (runId: string, memory: MemoryLoad | null) => Promise<RunResult>, opts: { chain?: RunChain; quick?: boolean; onStart?: (runId: string) => void; resume?: string; parent?: string } = {}): Promise<RunResult & { runId: string }> {
  return traced("run", { "operator.agent": agentId, "operator.trigger": trigger, "operator.chain": opts.chain?.key }, async (set) => {
    const out = await loggedRun(agentId, trigger, job, opts, (runId) => { set({ "operator.run": runId }); opts.onStart?.(runId); });
    set({ "operator.status": out.status, "operator.tokens_in": out.tokensIn ?? 0, "operator.tokens_out": out.tokensOut ?? 0, "operator.cost_usd": out.costUsd ?? 0 });
    return out;
  });
}

async function loggedRun(agentId: string, trigger: string, job: (runId: string, memory: MemoryLoad | null) => Promise<RunResult>, opts: { chain?: RunChain; quick?: boolean; resume?: string; parent?: string }, started: (runId: string) => void): Promise<RunResult & { runId: string }> {
  // chain columns arrive with the crew_flow migration; only a chain run names them
  const c = opts.chain;
  const chainCols = c ? { chain_id: c.chainId, chain_key: c.key, chain_step: c.step, ...(c.parent ? { parent_run_id: c.parent } : {}) } : {};
  // a hand-off (docs/handoffs.md) names the run that asked for it, and an ask's answer the chat run that planned it
  const parentCols = !c && opts.parent ? { parent_run_id: opts.parent } : {};
  // the next hop of a long run (docs/desk.md) goes on in the run row it started with; every check below runs again
  const { data: run, error } = opts.resume
    ? await db().from("agent_runs").select("id, started_at").eq("id", opts.resume).eq("agent_id", agentId).eq("status", "running").is("ended_at", null).single()
    : await db().from("agent_runs").insert({ agent_id: agentId, trigger, ...chainCols, ...parentCols }).select("id, started_at").single();
  if (error || !run) throw new Error(`Could not ${opts.resume ? "pick up the run" : "start run"}: ${error?.message}`);
  started(run.id);
  const finish = (patch: Record<string, unknown>) => db().from("agent_runs").update({ ended_at: new Date().toISOString(), ...patch }).eq("id", run.id);
  let memory: MemoryLoad | null = null, memoryNote = "";
  // who pays for the model, decided once at the start: the business's own key, or credits (card 128 slice 4)
  const billing: Billing = await billingNow().catch(() => "own_key" as const);
  try {
    const blocked = await blockedReason(agentId, trigger, billing);
    // an Ask a model chain step (opts.quick) is not the agent thinking either: it only pays for it
    // the follow-up run after a question's answer (trigger "answer", docs/inbox.md) is the agent doing its job too
    const agentRun = !blocked && !opts.quick && (trigger === "cron" || trigger === "manual" || trigger === "chain" || trigger === "answer");
    // only agent runs load memory; a gateway apply run (trigger "approval") is not the agent thinking,
    // and a Preview reads memory itself without counting anything down
    if (agentRun) {
      // a work run also reads what happened since its previous one (docs/learning.md); a follow-up after an answer doesn't
      // evidence as of the run's start (the database's clock): a long run's later hop is handed what its first hop was,
      // so a lesson's ids still mean the same lines
      const startedAt = Date.parse(String((run as { started_at?: string }).started_at ?? ""));
      try { memory = await loadMemory(agentId, Date.now(), { evidence: isWorkTrigger(trigger), ...(Number.isFinite(startedAt) ? { evidenceAt: startedAt } : {}) }); }
      catch (e) { memoryNote += ` (memory not loaded: ${(e instanceof Error ? e.message : String(e)).slice(0, 100)})`; }
    }
    // a long run stopped between hops (taken off duty, out of budget, retired) keeps what it did: its steps and spend
    if (blocked && opts.resume) {
      const { data: had } = await db().from("agent_runs").select("cost_usd").eq("id", run.id).single();
      const spentSoFar = Number(had?.cost_usd ?? 0);
      await finish({ status: "ok", summary: `Stopped before finishing: ${blocked}`, state: null });
      if (spentSoFar) await runEnded({ runId: run.id, costUsd: spentSoFar, billing });
      return { status: "ok", summary: `Stopped before finishing: ${blocked}`, costUsd: spentSoFar, runId: run.id };
    }
    const res: RunResult = blocked ? { status: "skipped", summary: blocked } : await job(run.id, memory);
    // saved its place for the next hop: the row stays running with what it spent so far (core/long-run.ts saveHop)
    if (res.hopped) return { ...res, runId: run.id };
    const wasLong = !!opts.resume || res.metrics?.long === 1;
    // `remember` (even empty) means the model read its memory: count down next-run notes and
    // replace working memory. Without it (rules fallback, model unreachable) memory is left as it was.
    if (memory && res.status === "ok" && (res.remember !== undefined || res.readMemory)) {
      try {
        await afterLoad(memory, run.id);
        if (res.remember !== undefined) memoryNote += await saveWorking(agentId, run.id, res.remember, res.outside ?? true);
        if (res.leftOff !== undefined) memoryNote += await saveLeftOff(agentId, run.id, res.leftOff, res.outside ?? true);
        if (res.lesson !== undefined) memoryNote += await saveLesson(agentId, run.id, res.lesson, memory.evidence, res.outside ?? true);
        if (res.skill !== undefined) memoryNote += await suggestSkill(agentId, run.id, res.skill, res.outside ?? true);
      } catch (e) { memoryNote += ` Memory not updated: ${(e instanceof Error ? e.message : String(e)).slice(0, 100)}.`; }
    }
    const ended = {
      status: res.status, summary: `${res.summary}${memoryNote}`, tokens_in: res.tokensIn ?? 0, tokens_out: res.tokensOut ?? 0, cost_usd: res.costUsd ?? 0,
      ...(memory ? { memory_json: loadSummary(memory) } : {}),
      // every run's metrics are kept: a try's spec_version and finished flag are what unlock Go live
      ...(res.metrics ? { metrics: res.metrics } : {}),
      // a long run's saved place is cleared once it ends
      ...(wasLong ? { state: null } : {}),
    };
    // the brief (docs/run-briefs.md) needs run summaries slice 1's migration; until it is applied the run ends without it
    const saved = res.brief ? await finish({ ...ended, brief: res.brief }) : null;
    if (!saved || saved.error) await finish(ended);
    if (res.costUsd) await runEnded({ runId: run.id, costUsd: res.costUsd, billing });
    return { ...res, summary: `${res.summary}${memoryNote}`, runId: run.id };
  } catch (e) {
    await finish({ status: "failed", error: e instanceof Error ? e.message : String(e), ...(memory ? { memory_json: loadSummary(memory) } : {}) });
    // a long run's saved place goes with it; on its own, so a database without the column still records the failure
    await db().from("agent_runs").update({ state: null }).eq("id", run.id).not("state", "is", null).then(() => undefined, () => undefined);
    throw e;
  }
}
