"use server";
// Control Room actions. Each one checks the signed-in member's role first (asRole, docs/tenancy.md). Anything that can spend money
// or wake an agent also needs DASHBOARD_CONTROLS=on; stopping things never does.
import { linkedOnDutyProblem, onDutyProblem } from "@/core/on-duty-rules";
import { zoneLabel } from "@/core/time";
import { audit } from "@/core/audit";
import { finishDeskUpload, removeDeskFile, startDeskUpload } from "@/core/desk";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { withActor } from "@/core/actor";
import { after } from "next/server";
import { jobOf, loadCrew } from "@/agents/registry";
import { db } from "@/core/db";
import { withRun } from "@/core/runs";
import { addHowto, discardHowto, discardLesson, editMemory, forgetMemory, keepHowto, setLeftOff, teach } from "@/core/memory";
import { keepLessonFor, keptEffects } from "@/core/lessons";
import { saveReaction } from "@/core/reactions";
import { applyApproved, cancelScheduled, decide, decideWithTrust, loadCaps, retry } from "@/core/gateway";
import { acceptOffer, declineOffer, demote, levelOf, setLevel } from "@/core/trust";
import { backToTraining, moveStage, rehireNow, retireFacts, retireNow, stageOf, startTraining, trainingOf } from "@/core/lifecycle";
import { planMove, RETIRE_SNOOZE_DAYS, retireLines } from "@/core/lifecycle-rules";
import { LEVEL_WORDS, USE_WORDS, isOwnerUse, isRejectKind, type OwnerUse } from "@/core/trust-rules";
import { planUse } from "@/core/tool-use-rules";
import { rowDefs } from "./connection-page";
import { CONN_BY_ID, isConnId } from "./connections";
import { TOOLS as WRITE_TOOLS, type ToolName } from "@/core/gateway/policy";
import { CAPS, capChange, fmtCap, type CapKey } from "@/core/gateway/policy";
import { env } from "@/core/env";
import { MAX_FOLD, likeIds, type LikeRow } from "./inbox-rules";
import { approvalDecided, continueChain, startStep } from "@/core/chain";
import { decideOk } from "@/core/chain-ok";
import { orgId, withOrg } from "@/core/tenancy";
import { activateFlow, flowLooser, flowProblems, listFlowVersions, loadFlow, saveFlowVersion, withAgentTime, withAgentAfter, dayWords, type AgentTime, type Chain, type Flow, type Step } from "@/core/flow";
import { ANNOTATE } from "@/core/gateway";
import { flowWithStarts, readStored, startsWords } from "@/core/draft-starts-rules";
import { LONG, LOST_MS, QUICK_LIVE_MS, checkRunLength, lengthLooser } from "@/core/long-run-rules";
import { askStop, runLengthOf, saveRunLength } from "@/core/long-run";
import { BUDGET_CEILING, NO_MODEL_KEYS, RUN_LIMITS, createBuiltAgent, activateSpecVersion, versionStarts, draftOf, listSpecVersions, loadSpec, modelReady, readSpec, saveSpecVersion, specLooser, type AgentSpec } from "@/core/agent-spec";
import { MODEL_LIST, modelDef } from "@/integrations/models";
import { askWords, billedBy } from "@/core/ask-rules";
import { chainInFlow } from "@/core/chain-save";
import { dropChainDraft, getChainDraft } from "@/core/chain-drafts";
import { draftStale } from "@/core/chain-draft-rules";
import { imageMaxUsd, imageModel, SIZE_LABEL } from "@/core/image-rules";
import { githubTurnedOn, hostedExtras, modelKeysReady, removeRoutine, routineState, saveRoutine, shopifyScopeProblem } from "@/integrations/mcp";
import { checkCodeWork } from "@/core/code-work-rules";
import { markLinked, moveIntoOperator as moveAgentIntoOperator, runsOn } from "@/core/claude-agents";
import { readRunsOn, switchConfirm, switchKind } from "./runs-on-rules";
import { TOOLS as CATALOG } from "@/core/tools/catalog";
import { logGive, taskNeed } from "@/core/projects";
import { agentDepartment, agentNames, loadOrg as loadOrgChart, placeAgent, seatTitleFor } from "@/core/org";
import { orgTz } from "@/core/tz";
import { atLeast } from "@/core/roles";
import { isKeepWhere, keepNeedsOwner, lessonEvidence, ratedOf, type DeskSince, type Evidence, type Rated } from "@/core/learning-rules";
import { evidenceFor } from "@/core/learning";
import { firstLine as deskFirstLine } from "@/core/desk-rules";
import { scrubSecrets } from "@/core/mcp-rules";
import { closedActions, createdWords, newSpecDraft, readNewAgent } from "./new-agent-rules";
import { readSummary, sameButSummary } from "./agent-page-rules";
import { countedKeys, planScore, type Score, type ScoreInput } from "@/core/scoreboard-rules";
import { listGoals } from "@/core/goals";
import { seatOf } from "@/core/org-rules";
import { customMenu, hostedMenu } from "@/core/tools/custom";
import { isAddedToolId, isExtraServer } from "@/core/hosted-tool-rules";
import { writeCompanyReport, writeReports } from "@/core/reports";
import { lastTry } from "./builder";
import { NOTHING_READ } from "./hire-rules";
import { activePlaybook, approvePlaybook, holdAfterRejection, listPlaybooks, pendingPlaybook } from "@/core/playbook";
import { startTry as startTryRun, tryOnce, tryTarget } from "@/core/agent-try";
import { getFloor, getRoster, asRole } from "./data";
import { currentRows, needsOf } from "./firstJob";
import { markFirstJob, setupState } from "@/core/setup";
import { SETUP_AGENT } from "@/core/setup-rules";
import { firstJobChains, readFirstJobTap, runnableSteps } from "@/core/first-job-rules";
import { planOrgOn } from "./orgPlan";
import { when } from "./format";
import { schedWords } from "./schedule";
import { setOrg } from "@/core/org-switch";
import { planBlock } from "@/core/extensions";
import { controlsOn } from "./session";

export interface ActionResult { ok: boolean; text: string }

const CONTROLS_OFF = "Real runs are switched off on this OPERATOR. Whoever runs it can turn them on.";
/** An agent with a live version, as the Control Room shows it (docs/agent-roster.md); null otherwise. */
const crewAgent = async (id: string) => { const a = (await getRoster()).byId[id]; return a ?? null; };
/** An agent's name, or its id when it isn't on the roster. */
const nameOf = async (id: string) => (await getRoster()).byId[id]?.name ?? id;
const fail = (e: unknown): ActionResult => ({ ok: false, text: e instanceof Error ? e.message : String(e) });

/** Reads real data, writes nothing, calls no model, logs nothing. */
export async function dryRun(agentId: string): Promise<ActionResult> {
  const { no } = await asRole("approver"); if (no) return no;
  if (!(await crewAgent(agentId))) return { ok: false, text: "Unknown agent." };
  try {
    const res = await jobOf(agentId)({ dryRun: true });
    return { ok: true, text: res.summary };
  } catch (e) { return fail(e); }
}

/**
 * A real run, logged in agent_runs as manual. withRun still skips it when the agent is off duty or over budget.
 * The run keeps going in the background (after()), so this returns as soon as its row is written and the
 * dashboard stays usable; the layout polls until the row finishes. A skip or a failure to start comes back at once.
 */
export async function realRun(agentId: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!controlsOn()) return { ok: false, text: CONTROLS_OFF };
  const who = await crewAgent(agentId);
  if (!who) return { ok: false, text: "Unknown agent." };
  const res = await startRun(agentId, who.name);
  await audit(me, "run_now", agentId);
  return res;
}

/** Starts a real run in the background (Run now, and the first job's tap). The caller checked the role and Controls. */
async function startRun(agentId: string, name: string, trigger: "manual" | "setup" = "manual"): Promise<ActionResult> {
  // one at a time: a row still "running" inside the 6 minute window means a run is going
  // a long run (docs/desk.md) that hopped is still going up to its own limit; without its migration, only the 6 minutes
  const since = (ms: number) => new Date(Date.now() - ms).toISOString();
  const { data: going } = await db().from("agent_runs").select("id").eq("agent_id", agentId).eq("status", "running").or(`started_at.gte.${since(QUICK_LIVE_MS)},and(hops.gt.0,started_at.gte.${since(LOST_MS)})`).limit(1)
    .then((x) => (x.error ? db().from("agent_runs").select("id").eq("agent_id", agentId).eq("status", "running").gte("started_at", since(QUICK_LIVE_MS)).limit(1) : x));
  if (going?.length) return { ok: false, text: `${name} is already working. Wait for that run to finish.` };

  let markStarted: () => void = () => {};
  const started = new Promise<null>((resolve) => { markStarted = () => resolve(null); });
  // the run outlives this request, so it carries the org itself rather than reading the cookie later
  const org = await orgId();
  const origin = await selfOrigin();
  const run = withOrg(org, () => withRun(agentId, trigger, (runId, memory) => jobOf(agentId)({ runId, memory, origin }), { onStart: markStarted }))
    .then((res) => ({ res }), (err: unknown) => { console.error(`[control-room] ${agentId} run failed`, err); return { err }; });
  after(run);
  const first = await Promise.race([started, run]);
  revalidatePath("/", "layout");
  if (first === null) return { ok: true, text: `${name} is working. Keep using the app; ${name} pulses until the run is done.` };
  if ("err" in first) return fail(first.err);
  return { ok: first.res.status === "ok", text: `${name}: ${first.res.status === "skipped" ? "skipped, " : ""}${first.res.summary}` };
}

/**
 * Write it now (overview slice 2): writes the department's day and week reports at once, each one small-model call
 * through withRun, paid by the head or the company seat. The owner's, like Run now, since it spends.
 */
export async function writeReportNow(deptId: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!controlsOn()) return { ok: false, text: CONTROLS_OFF };
  if (typeof deptId !== "string" || !deptId || deptId.length > 80) return { ok: false, text: "Unknown department." };
  try {
    const res = await writeReports(deptId);
    await audit(me, "write_report", deptId);
    revalidatePath(`/dept/${deptId}`);
    return { ok: res.ok, text: res.text };
  } catch (e) { return fail(e); }
}

/** Write it now on the Company page (overview slice 3): today's company report from the department reports, paid by the company seat. */
export async function writeCompanyReportNow(): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!controlsOn()) return { ok: false, text: CONTROLS_OFF };
  try {
    const res = await writeCompanyReport();
    await audit(me, "write_report", "company");
    revalidatePath("/");
    return { ok: res.ok, text: res.text };
  } catch (e) { return fail(e); }
}

export async function setEnabled(agentId: string, on: boolean): Promise<ActionResult> {
  // taking an agent off duty is a stop, so approvers may; putting one back is the owner's
  const { me, no } = await asRole(on ? "owner" : "approver"); if (no) return no;
  const who = await crewAgent(agentId);
  if (!who) return { ok: false, text: "Unknown agent." };
  if (on && !controlsOn()) return { ok: false, text: CONTROLS_OFF };
  if (on && (await stageOf(agentId))?.stage === "retired") return { ok: false, text: `${who.name} is retired. Rehire it first.` };
  if (on) {
    // only with an approved playbook (card 188): no path puts an agent on duty without one; an agent that
    // runs in Claude has no playbook, so it needs its routine connected instead (live events slice 2)
    const linked = (await runsOn(agentId)).on === "claude";
    const problem = linked ? linkedOnDutyProblem(who.name, await routineState(agentId).catch(() => null)) : onDutyProblem(who.name, await listPlaybooks(agentId).catch(() => null));
    if (problem) return { ok: false, text: problem };
    const plan = await planBlock({ kind: "agent_on", agentIds: [agentId] }); if (plan) return { ok: false, text: plan };
  }
  const { error } = await db().from("agents").update({ enabled: on }).eq("id", agentId);
  if (error) return fail(error.message);
  // a new hire's training starts when it first goes on duty (docs/lifecycle.md)
  if (on) await startTraining([agentId]);
  revalidatePath("/", "layout");
  const name = who.name;
  await audit(me, on ? "put_on_duty" : "take_off_duty", agentId);
  return { ok: true, text: on ? `${name} is back on the crew.` : `${name} is off duty. Every run is skipped at $0.` };
}

// ---- Hire, train and retire (docs/lifecycle.md, slice 1). Only the owner moves an agent up a stage; sending one back
// to training only restricts it, so an approver may.

/** "Let it run on its own": training is done (its count is read again here), and the owner says so. Nothing moves to Allow. */
export async function graduateAgent(agentId: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const who = await crewAgent(agentId);
  if (!who) return { ok: false, text: "Unknown agent." };
  try {
    const st = await stageOf(agentId);
    const good = st?.stage === "training" ? (await trainingOf(agentId, st.at)).good : 0;
    const plan = planMove("graduate", st?.stage ?? null, good, who.name);
    if ("problem" in plan) return { ok: false, text: plan.problem };
    if (!(await moveStage(agentId, "training", plan.to))) return { ok: false, text: `${who.name}’s stage just changed. Reload the page.` };
    await audit(me, "graduate_agent", agentId, { good });
    revalidatePath("/", "layout");
    return { ok: true, text: `${who.name} runs on its own now. Its actions still ask you until you pick Allow on Can do.` };
  } catch (e) { return fail(e); }
}

/** "Skip training": the owner lets it run on its own without the five good runs, after a confirm. */
export async function skipTraining(agentId: string, confirmed: boolean): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const who = await crewAgent(agentId);
  if (!who) return { ok: false, text: "Unknown agent." };
  try {
    const st = await stageOf(agentId);
    const plan = planMove("skip", st?.stage ?? null, 0, who.name);
    if ("problem" in plan) return { ok: false, text: plan.problem };
    if (!confirmed) return { ok: false, text: `Confirm first: ${who.name} stops asking for a rating and Allow opens on Can do. Nothing moves to Allow by itself.` };
    if (!(await moveStage(agentId, "training", plan.to))) return { ok: false, text: `${who.name}’s stage just changed. Reload the page.` };
    await audit(me, "skip_training", agentId);
    revalidatePath("/", "layout");
    return { ok: true, text: `${who.name} runs on its own now, without finishing training.` };
  } catch (e) { return fail(e); }
}

/** "Send back to training": every write it has on Allow goes back to Ask me, and its runs ask for a rating again. */
export async function sendBackToTraining(agentId: string): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  const who = await crewAgent(agentId);
  if (!who) return { ok: false, text: "Unknown agent." };
  try {
    const st = await stageOf(agentId);
    const plan = planMove("back", st?.stage ?? null, 0, who.name);
    if ("problem" in plan) return { ok: false, text: plan.problem };
    // in training every action asks first: whatever was on Allow goes back to Ask me (and its undo window is cancelled)
    if (!(await backToTraining(agentId, `Sent back to training by ${me.email}.`, me.email))) return { ok: false, text: `${who.name}’s stage just changed. Reload the page.` };
    await audit(me, "send_back_to_training", agentId);
    revalidatePath("/", "layout");
    return { ok: true, text: `${who.name} is back in training. Every action asks you first, and each run asks for a rating.` };
  } catch (e) { return fail(e); }
}

/** What retiring would do, read fresh when the owner opens the confirm (slice 2): the lines it lists, with real names. */
export async function retirePreview(agentId: string): Promise<ActionResult & { lines?: { head: string; sub: string }[] }> {
  const { no } = await asRole("owner"); if (no) return no;
  const who = await crewAgent(agentId);
  if (!who) return { ok: false, text: "Unknown agent." };
  try {
    const st = await stageOf(agentId);
    const plan = planMove("retire", st?.stage ?? null, 0, who.name);
    if ("problem" in plan) return { ok: false, text: plan.problem };
    return { ok: true, text: `Retire ${who.name}?`, lines: retireLines(await retireFacts(agentId)) };
  } catch (e) { return fail(e); }
}

/**
 * Retire (owner only, after the confirm): off duty, seat open, its chains off, its waiting drafts dropped, Allow back to
 * Ask me; nothing deleted (core/lifecycle.ts retireNow, which writes the audit row the Retired list reads).
 */
export async function retireAgent(agentId: string, why: string, confirmed = false): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const who = await crewAgent(agentId);
  if (!who) return { ok: false, text: "Unknown agent." };
  if (!confirmed) return { ok: false, text: `Confirm first: ${who.name} goes off duty, its seat opens, and the chains it runs in turn off.` };
  try {
    const text = await retireNow(agentId, why, me.email);
    revalidatePath("/", "layout");
    return { ok: true, text };
  } catch (e) { return fail(e); }
}

/** Keep (owner only, slice 3): snoozes OPERATOR's retire suggestion for this agent for 30 days. Changes nothing else. */
export async function keepAgent(agentId: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const who = await crewAgent(agentId);
  if (!who) return { ok: false, text: "Unknown agent." };
  const until = new Date(Date.now() + RETIRE_SNOOZE_DAYS * 864e5).toISOString();
  const { error } = await db().from("agents").update({ retire_snooze_until: until }).eq("id", agentId);
  if (error) return { ok: false, text: /retire_snooze_until/.test(error.message) ? "Keep isn’t set up yet: apply supabase/migrations/20270131090000_retire_snooze.sql." : error.message };
  await audit(me, "keep_agent", agentId, { until });
  revalidatePath("/", "layout");
  return { ok: true, text: `Kept. OPERATOR won’t suggest retiring ${who.name} for ${RETIRE_SNOOZE_DAYS} days.` };
}

/** Rehire (owner only): back to New hire and still off duty; a try and Put on duty start its training again. */
export async function rehireAgent(agentId: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const who = await crewAgent(agentId);
  if (!who) return { ok: false, text: "Unknown agent." };
  try {
    const text = await rehireNow(agentId);
    await audit(me, "rehire_agent", agentId);
    revalidatePath("/", "layout");
    return { ok: true, text };
  } catch (e) { return fail(e); }
}

/**
 * When one agent runs (Crew > Schedule, docs/org-schedule.md): `t` days and a time, or null for by
 * hand. An edit of the flow (core/flow-rules.ts withAgentTime) saved as a new version, plus
 * agents.manual_only to match. By hand always works; letting an agent run on a schedule, or moving a
 * schedule that is on, needs Controls on and a confirm. It still runs only while the org is on and
 * the agent is on duty.
 */
export async function setAgentTime(agentId: string, t: AgentTime | null, confirmed = false): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const who = await crewAgent(agentId);
  if (!who) return { ok: false, text: "Unknown agent." };
  try {
    const crew = await loadCrew();
    const flow = await loadFlow(crew);
    const r = withAgentTime(flow.flow, agentId, who.name, t);
    if ("refuse" in r) return { ok: false, text: r.refuse };
    // the crew as it will be: the agent by hand or not
    const manualOnly = new Set(crew.manualOnly);
    if (t) manualOnly.delete(agentId); else manualOnly.add(agentId);
    const problems = flowProblems(r.flow, { ids: crew.ids, manualOnly });
    if (problems.length) return { ok: false, text: problems.join(" ") };
    const looser = flowLooser(flow.flow, r.flow);
    if (t && (looser.length || crew.manualOnly.has(agentId))) {
      if (!controlsOn()) return { ok: false, text: `${CONTROLS_OFF} ${who.name} would run on a schedule.` };
      if (!confirmed) return { ok: false, text: `Confirm first: ${who.name} would run ${schedWords({ kind: t.days, time: t.time })}.` };
    }
    // schedule: allow schedules first, then the flow; by hand: the flow first, then mark it by hand
    if (t) { const { error } = await db().from("agents").update({ manual_only: false }).eq("id", agentId); if (error) return fail(error.message); }
    if (JSON.stringify(r.flow) !== JSON.stringify(flow.flow)) await saveFlowVersion(r.flow, t ? `${who.name}: ${schedWords({ kind: t.days, time: t.time })}` : `${who.name}: by hand`, me.email, flow.version);
    if (!t) { const { error } = await db().from("agents").update({ manual_only: true }).eq("id", agentId); if (error) return fail(error.message); }
    revalidatePath("/", "layout");
    await audit(me, "set_agent_time", agentId, { when: t ? schedWords({ kind: t.days, time: t.time }) : "by hand" });
    return { ok: true, text: t ? `${who.name} runs ${schedWords({ kind: t.days, time: t.time })}, while the org is on.` : `${who.name} runs only when you press Run now.` };
  } catch (e) { return fail(e); }
}

/**
 * The agent sheet's "After another agent finishes" (card 400): `agentId` becomes the next step of the scheduled
 * chain `afterId` ends, with `afterId`'s summary passed along when asked (core/flow-rules withAgentAfter). The same
 * checks as Settings > Schedule: flowProblems, and a chain that is on gaining an agent needs Controls and a confirm.
 */
export async function followAgent(agentId: string, afterId: string, passAlong: boolean, confirmed = false): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const [who, prev] = await Promise.all([crewAgent(agentId), crewAgent(String(afterId ?? ""))]);
  if (!who || !prev) return { ok: false, text: "Unknown agent." };
  try {
    const crew = await loadCrew();
    const flow = await loadFlow(crew);
    const r = withAgentAfter(flow.flow, agentId, who.name, prev.id, prev.name, passAlong === true);
    if ("refuse" in r) return { ok: false, text: r.refuse };
    const manualOnly = new Set(crew.manualOnly); manualOnly.delete(agentId);
    const problems = flowProblems(r.flow, { ids: crew.ids, manualOnly });
    if (problems.length) return { ok: false, text: problems.join(" ") };
    const looser = flowLooser(flow.flow, r.flow);
    if (looser.length || crew.manualOnly.has(agentId)) {
      if (!controlsOn()) return { ok: false, text: `${CONTROLS_OFF} ${who.name} would run after ${prev.name}.` };
      if (!confirmed) return { ok: false, text: `Confirm first: ${who.name} would run after ${prev.name} finishes, in ${r.chain}${passAlong ? `, with ${prev.name}’s summary` : ""}.` };
    }
    if (crew.manualOnly.has(agentId)) { const { error } = await db().from("agents").update({ manual_only: false }).eq("id", agentId); if (error) return fail(error.message); }
    await saveFlowVersion(r.flow, `${who.name} after ${prev.name}`, me.email, flow.version);
    revalidatePath("/", "layout");
    await audit(me, "follow_agent", agentId, { after: prev.id, chain: r.chain, passAlong: passAlong === true });
    return { ok: true, text: `${who.name} now runs after ${prev.name} in ${r.chain}${passAlong ? `, with ${prev.name}’s summary` : ""}, while the org is on.` };
  } catch (e) { return fail(e); }
}

// ---- The org switch (docs/org-schedule.md). Turning on is launch: Controls on and a confirm.
// Turning off always works, since it only stops things.

/**
 * The first run (docs/setup.md, task-first onboarding slice 3): the founder's tap on one of their picks approves its
 * first playbook and Avery's, puts both on duty, turns on their chains and the org, and runs it now. The run's
 * trigger is "setup", so the free setup allowance pays for it (core/runs.ts lets it through only for this agent).
 */
export async function startFirstJob(agentId: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!controlsOn()) return { ok: false, text: `${CONTROLS_OFF} The first run puts an agent on duty.` };
  try {
    const f = await getFloor();
    const [st, cur] = await Promise.all([setupState(), currentRows(f)]);
    const tap = readFirstJobTap(agentId, st, cur.rows);
    if ("problem" in tap) return { ok: false, text: tap.problem };
    const who = f.byId[tap.agentId];
    if (!who) return { ok: false, text: "Unknown agent." };
    // card 188: never on duty without an approved playbook; Avery wakes with it for her morning summary
    const ids = [tap.agentId, ...(f.agents[SETUP_AGENT] ? [SETUP_AGENT] : [])];
    const block = await planBlock({ kind: "agent_on", agentIds: ids }); if (block) return { ok: false, text: block };
    // each first playbook, as the founder, with only the steps that can run now (card 189)
    for (const id of ids) {
      const p = pendingPlaybook(await listPlaybooks(id));
      const keep = p ? runnableSteps(p.steps.map((s) => s.tool), needsOf, cur.connected) : [];
      if (p && keep.length) await withActor(me.email, () => approvePlaybook(id, p.id, keep));
    }
    const { error } = await db().from("agents").update({ enabled: true }).in("id", ids);
    if (error) return fail(error.message);
    await startTraining(ids);
    // only these two wake: their chains come on, every other agent's stay off
    const flow = await loadFlow(f.palette);
    const turned = firstJobChains(flow.flow.chains, ids);
    if (turned.on.length) await saveFlowVersion({ chains: turned.chains }, `First run: ${turned.on.join(", ")} on`, me.email, flow.version);
    const plan = firstJobPlan(f, ids, turned.chains);
    await setOrg(true, me.email);
    await markFirstJob(tap.agentId);
    await audit(me, "start_first_job", tap.agentId, { onDuty: ids });
    const run = await startRun(tap.agentId, who.name, "setup");
    revalidatePath("/", "layout");
    const avery = plan.wake.find((w) => w.id === SETUP_AGENT);
    return { ...run, text: `${run.text}${avery?.firstRun ? ` Avery’s first summary comes at ${when(avery.firstRun, f.tz)} ${zoneLabel(f.tz, avery.firstRun)}.` : ""}` };
  } catch (e) { return fail(e); }
}

/** Who wakes and when, for the first job's reply: only `ids` count as in the org. */
function firstJobPlan(f: Awaited<ReturnType<typeof getFloor>>, ids: readonly string[], chains: Parameters<typeof planOrgOn>[1]) {
  return planOrgOn(f.crew.map((a) => ({ id: a.id, name: a.name, inOrg: ids.includes(a.id), perRun: a.perRun ?? null })), chains, Date.now(), f.tz);
}

/**
 * After Stop everything: the org switch back on (card 188). No agent wakes with it; each goes on duty
 * from its own page (setEnabled), and only with an approved playbook. The first job turns it on first.
 */
export async function turnOrgBackOn(): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!controlsOn()) return { ok: false, text: CONTROLS_OFF };
  try {
    await setOrg(true, me.email);
    revalidatePath("/", "layout");
    await audit(me, "turn_org_back_on");
    return { ok: true, text: "The org is on. Put each agent back on duty from its page; one with an approved playbook can go now." };
  } catch (e) { return fail(e); }
}

export async function turnOffOrg(): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try {
    // the switch first, so the dispatcher stops starting chains at once
    await setOrg(false, me.email);
    // every agent, including ones built in the app and test agents
    const { error } = await db().from("agents").update({ enabled: false }).eq("enabled", true);
    if (error) return fail(error.message);
    revalidatePath("/", "layout");
    await audit(me, "turn_off_org");
    return { ok: true, text: "The org is off. Every agent is off duty and nothing runs on its own." };
  } catch (e) { return fail(e); }
}

// ---- Approvals. Deciding only records the owner's choice. Writing the approved change to Mercury
// also needs DASHBOARD_CONTROLS=on, the gateway's Mercury sign-ins, and the agent on duty (withRun).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Why approved actions can't be applied from here at all right now, or null. Each kind's own blocker (Mercury token, Gmail) is the gateway's to say. */
const applyBlocker = () => (!controlsOn() ? "Approved, not applied yet: real runs are switched off on this OPERATOR." : null);

/** This deployment's own address, for a chain step's request to /api/agents. */
async function selfOrigin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  return host ? `${h.get("x-forwarded-proto") ?? "https"}://${host}` : env.dashboardUrl ?? "";
}

/** Chains that start when an approval is decided (core/flow.ts). Runs after the answer, never blocks it, as this org. */
async function fireApprovalChains(decision: "approve" | "reject") {
  const origin = await selfOrigin();
  if (!origin) return;
  const org = await orgId();
  after(() => withOrg(org, async () => {
    try {
      const flow = await loadFlow(await loadCrew());
      const started = await approvalDecided(origin, flow.flow, ANNOTATE, decision);
      if (started.length) console.log(`[chains] approval ${decision} started ${started.join(", ")}`);
    } catch (e) { console.error("[chains] approval", e); }
  }));
}

async function applyNow(ids?: string[]): Promise<ActionResult> {
  const blocked = applyBlocker();
  if (blocked) return { ok: true, text: blocked.startsWith("Approved") ? blocked : `Approved, not applied yet: ${blocked}` };
  return applyApproved(ids);
}

export async function approve(approvalId: string): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (!UUID.test(approvalId)) return { ok: false, text: "Unknown approval." };
  try {
    const d = await decideWithTrust(approvalId, "approve", me.email);
    if (!d) { revalidatePath("/", "layout"); return { ok: false, text: "That item was already decided or has expired." }; }
    const res = await applyNow([d.actionId]);
    await fireApprovalChains("approve");
    revalidatePath("/", "layout");
    await audit(me, "approve", approvalId);
    return { ...res, text: `${res.text}${d.trust}` };
  } catch (e) { revalidatePath("/", "layout"); return fail(e); }
}

/**
 * Rejects an approval. A reason is the owner's own words, so it is a reaction (docs/company-mode.md): it
 * saves a rule for the agent (or its department, or everyone) straight away, with no Keep to tap.
 */
export async function reject(approvalId: string, reason?: string, scope?: string, keep?: string, replaces?: string | null, kind?: string): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (!UUID.test(approvalId)) return { ok: false, text: "Unknown approval." };
  if (!isRejectKind(kind)) return { ok: false, text: "Say why: it got this wrong, against the rules, not now, or something else." };
  const why = String(reason ?? "").replace(/\s+/g, " ").trim().slice(0, 400);
  try {
    const d = await decideWithTrust(approvalId, "reject", me.email, why || undefined, kind);
    if (!d) { revalidatePath("/", "layout"); return { ok: false, text: "That item was already decided or has expired." }; }
    await fireApprovalChains("reject");
    let more = "";
    const { data: ap } = await db().from("approvals").select("agent_id, title").eq("id", approvalId).single();
    if (why && ap) {
      try { more = ` ${await withActor(me.email, async () => saveReaction(ap.agent_id, await nameOf(ap.agent_id), { approvalId }, { verdict: "not", text: why, scope, keep, replaces }))}`; }
      catch (e) { more = ` Your words couldn’t be saved as a rule: ${e instanceof Error ? e.message : String(e)}`; }
    }
    // an agent on a playbook that proposed this goes back to needing approval for its next playbook
    try { if (ap && await holdAfterRejection(ap.agent_id, ap.title)) more += " Its next playbook will wait for your approval."; } catch { /* no playbook tables yet */ }
    revalidatePath("/", "layout");
    await audit(me, "reject", approvalId, why ? { reason: why, kind } : { kind });
    return { ok: true, text: `Rejected.${more}${d.trust}` };
  } catch (e) { return fail(e); }
}

/**
 * Decides a chain's Wait for my OK card (chains slice 3). Approve goes on with the chain from that step, the step
 * before's result handed on; reject stops it. Once only, and not after its 3 days.
 */
export async function decideChainOk(id: string, decision: "approve" | "reject"): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (!UUID.test(id) || (decision !== "approve" && decision !== "reject")) return { ok: false, text: "Unknown card." };
  try {
    const origin = await selfOrigin();
    const d = await decideOk(id, decision, me.email, (c, ctx, parent, flow) => continueChain(origin, c, ctx, parent, { status: "ok" }, flow));
    revalidatePath("/", "layout");
    if (!d) return { ok: false, text: "That card was already decided or ran out of time." };
    const approved = decision === "approve";
    await audit(me, approved ? "chain_ok_approve" : "chain_ok_reject", id, { chain: d.chain });
    return { ok: true, text: d.text };
  } catch (e) { revalidatePath("/", "layout"); return fail(e); }
}

/**
 * Approve all like this (inbox slice 1, docs/inbox.md): two or more pending cards from one agent with one kind of action
 * that folds (never first emails, stock, shipping, discount codes or refunds; dashboard/inbox-rules.ts likeIds), read again
 * here before anything is approved. Each is then decided exactly as when approved alone, and checked again before it is written.
 */
export async function approveLike(approvalIds: string[]): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  const ids = approvalIds.filter((i) => UUID.test(i)).slice(0, MAX_FOLD + 1);
  try {
    const want = ids.length ? ids : ["00000000-0000-0000-0000-000000000000"];
    // with the lead's check (department slice 4), or the older shape until that migration is applied
    const read = await db().from("approvals").select("id, agent_id, status, review_status, agent_actions(tool)").in("id", want)
      .then((r) => (r.error ? db().from("approvals").select("id, agent_id, status, agent_actions(tool)").in("id", want) : r));
    if (read.error) return { ok: false, text: "The cards can’t be read right now." };
    const rows: LikeRow[] = ((read.data ?? []) as Record<string, unknown>[]).map((r) => {
      const act = (Array.isArray(r.agent_actions) ? r.agent_actions[0] : r.agent_actions) as { tool?: string } | null;
      return { id: String(r.id), agent_id: String(r.agent_id), status: String(r.status), tool: act?.tool ?? "", review_status: (r.review_status as string | null | undefined) ?? null };
    });
    const like = likeIds(ids, rows);
    if ("problem" in like) { revalidatePath("/", "layout"); return { ok: false, text: like.problem }; }
    const actionIds: string[] = [];
    for (const id of like.ids) { const a = await decide(id, "approve", me.email); if (a) actionIds.push(a); }
    const res = actionIds.length ? await applyNow(actionIds) : { ok: false, text: "Nothing left to approve." };
    if (actionIds.length) await fireApprovalChains("approve");
    revalidatePath("/", "layout");
    if (actionIds.length) await audit(me, "approve_like", null, { approved: actionIds.length, tool: rows[0]?.tool ?? null });
    return actionIds.length ? { ok: res.ok, text: `Approved ${actionIds.length}. ${res.text}` } : res;
  } catch (e) { revalidatePath("/", "layout"); return fail(e); }
}

/** Applies everything approved that is still waiting (also after a failure was put back with Retry). */
export async function applyWaiting(): Promise<ActionResult> {
  const { no } = await asRole("approver"); if (no) return no;
  try { const res = await applyNow(); revalidatePath("/", "layout"); return res; } catch (e) { revalidatePath("/", "layout"); return fail(e); }
}

export async function retryAction(actionId: string): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (!UUID.test(actionId)) return { ok: false, text: "Unknown action." };
  try {
    const back = await retry(actionId);
    if (!back) return { ok: false, text: "Only a failed change can be retried." };
    const res = await applyNow([actionId]);
    revalidatePath("/", "layout");
    await audit(me, "retry_action", actionId);
    return res;
  } catch (e) { return fail(e); }
}


// ---- Memory. Teaching, editing and forgetting spend nothing and wake nothing, so they need only the login.

/**
 * Good or Not this on a run, or on one item of a run (a lead it found). The run and the item must
 * belong to the agent: both are looked up here, never taken from the page.
 */
export async function react(agentId: string, runId: string, itemId: string | null, verdict: string, text = "", scope = "agent", keep = "always", replaces: string | null = null): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  const who = await crewAgent(agentId);
  if (!who) return { ok: false, text: "Unknown agent." };
  if (!UUID.test(runId) || (itemId && !UUID.test(itemId))) return { ok: false, text: "Unknown run." };
  try {
    const { data: run } = await db().from("agent_runs").select("agent_id").eq("id", runId).maybeSingle();
    if (!run || run.agent_id !== agentId) return { ok: false, text: "That run isn’t this agent’s." };
    let itemLabel: string | null = null;
    if (itemId) {
      const { data: lead } = await db().from("wholesale_leads").select("business, run_id").eq("id", itemId).maybeSingle();
      if (!lead || lead.run_id !== runId) return { ok: false, text: "That lead isn’t from this run." };
      itemLabel = String(lead.business);
    }
    const said = await withActor(me.email, () => saveReaction(agentId, who.name, { runId, itemId, itemLabel }, { verdict, text, scope, keep, replaces }));
    revalidatePath("/", "layout");
    return { ok: true, text: said };
  } catch (e) { return fail(e); }
}

/** What a report's run chip opens (docs/learning.md, slice 1): who ran it, when, its one-line result and its rating, read on the tap. */
export type RunGlance = { ok: true; agentId: string; name: string; hue: string | null; at: string; line: string; rated: Rated | null; deptName: string | null; canRate: boolean } | { ok: false; text: string };
export async function runGlance(runId: string): Promise<RunGlance> {
  const { me, no } = await asRole("viewer"); if (no) return no;
  if (!UUID.test(runId)) return { ok: false, text: "Unknown run." };
  try {
    const [{ data: run }, { data: said }, tz] = await Promise.all([
      db().from("agent_runs").select("agent_id, started_at, status, summary, error").eq("id", runId).maybeSingle(),
      db().from("reactions").select("verdict, text").eq("run_id", runId).is("item_id", null).maybeSingle(),
      orgTz(),
    ]);
    if (!run) return { ok: false, text: "That run is gone." };
    const agentId = String(run.agent_id);
    const [{ data: who }, dept] = await Promise.all([db().from("agents").select("name, hue").eq("id", agentId).maybeSingle(), agentDepartment(agentId).catch(() => null)]);
    const at = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(String(run.started_at)));
    const status = String(run.status);
    return {
      ok: true, agentId, name: (who?.name as string | undefined) ?? agentId, hue: (who?.hue as string | null | undefined) ?? null, at,
      // the error is shown scrubbed, as everywhere a run's error is shown
      line: deskFirstLine(scrubSecrets(String((status === "failed" ? run.error : run.summary) ?? "")), status),
      rated: ratedOf(said), deptName: dept?.dept.name ?? null, canRate: atLeast(me.role, "approver") && (status === "ok" || status === "failed"),
    };
  } catch (e) { return { ok: false, text: fail(e).text }; }
}

export async function editMemoryLine(memoryId: string, text: string): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (!UUID.test(memoryId)) return { ok: false, text: "Unknown memory line." };
  try { await withActor(me.email, () => editMemory(memoryId, String(text))); revalidatePath("/", "layout"); return { ok: true, text: "Saved. The old words are in the timeline." }; } catch (e) { return fail(e); }
}

export async function forgetMemoryLine(memoryId: string): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (!UUID.test(memoryId)) return { ok: false, text: "Unknown memory line." };
  // a lesson the owner kept for a department or everyone is the owner's to forget (docs/learning.md)
  if (!atLeast(me.role, "owner")) {
    const { data: row } = await db().from("agent_memory").select("grp, evidence").eq("id", memoryId).maybeSingle();
    const r = row as { grp?: string; evidence?: unknown } | null, ev = lessonEvidence(r?.evidence);
    if (ev && keepNeedsOwner(ev.kept ?? (r?.grp === "department" ? "department" : r?.grp === "crew" ? "everyone" : "agent"))) return { ok: false, text: "Only the owner can forget a lesson kept for a department or everyone." };
  }
  try { await withActor(me.email, () => forgetMemory(memoryId)); revalidatePath("/", "layout"); return { ok: true, text: "Forgotten. It won’t be loaded from the next run." }; } catch (e) { return fail(e); }
}

// ---- Lessons (docs/learning.md, slice 2). The agent's own Keep is an approver's; its department, everyone or a Handbook
// draft reach other agents, so they are the owner's (decided 2026-12-10). A kept lesson is a note, never authority.

/** "Since its last run" on the Desk (what the agent's next work run is handed, as the run would read it now) and Did it
 *  help for its recently kept lessons: read when the Desk opens, never on the page load. Any member. */
export async function deskSince(agentId: string): Promise<DeskSince> {
  const none: DeskSince = { since: [], effects: {} };
  const { no } = await asRole("viewer"); if (no) return none;
  if (!/^[a-z0-9_]{1,60}$/.test(agentId)) return none;
  const { data } = await db().from("agents").select("id").eq("id", agentId).maybeSingle();
  if (!data) return none;
  const [since, effects] = await Promise.all([evidenceFor(agentId).catch((): Evidence[] => []), keptEffects(agentId).catch(() => ({}))]);
  return { since, effects };
}

/** Keeps a waiting lesson where the person picked. */
export async function keepLessonAt(memoryId: string, where: string): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (!UUID.test(memoryId) || !isKeepWhere(where)) return { ok: false, text: "Unknown lesson." };
  if (keepNeedsOwner(where) && !atLeast(me.role, "owner")) return { ok: false, text: "Only the owner can keep a lesson for a department, everyone or the Handbook." };
  try { const text = await withActor(me.email, () => keepLessonFor(memoryId, where)); revalidatePath("/", "layout"); return { ok: true, text }; } catch (e) { return fail(e); }
}

export async function discardLessonLine(memoryId: string): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (!UUID.test(memoryId)) return { ok: false, text: "Unknown lesson." };
  try { await withActor(me.email, () => discardLesson(memoryId)); revalidatePath("/", "layout"); return { ok: true, text: "Discarded. It stays in the timeline." }; } catch (e) { return fail(e); }
}

// ---- The Desk (docs/desk.md, agent desk slice 1): the owner's own lines in an agent's notebook and their words for
// where it left off. Owner only: they are notes the agent reads every run, never rules or caps.

/** Adds the owner's own line to an agent's notebook, kept until they forget it. */
export async function addDeskLine(agentId: string, text: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!/^[a-z0-9_]{1,60}$/.test(agentId)) return { ok: false, text: "That agent isn’t here." };
  try {
    const { data: agent } = await db().from("agents").select("id").eq("id", agentId).maybeSingle();
    if (!agent) return { ok: false, text: "That agent isn’t here." };
    await withActor(me.email, () => teach({ agentId, text: String(text ?? ""), keepAs: "note", forget: "always" }));
    revalidatePath(`/agents/${agentId}`);
    return { ok: true, text: "Added. It reads it from the next run." };
  } catch (e) { return fail(e); }
}

/** The owner's own words for where an agent left off; its next run reads them first. */
export async function editLeftOff(agentId: string, text: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!/^[a-z0-9_]{1,60}$/.test(agentId)) return { ok: false, text: "That agent isn’t here." };
  try {
    const { data: agent } = await db().from("agents").select("id").eq("id", agentId).maybeSingle();
    if (!agent) return { ok: false, text: "That agent isn’t here." };
    await withActor(me.email, () => setLeftOff(agentId, String(text ?? "")));
    revalidatePath(`/agents/${agentId}`);
    return { ok: true, text: "Saved. Its next run starts from your words." };
  } catch (e) { return fail(e); }
}

// ---- How-tos (agent desk slice 4): owner only. The owner's own load from the next run; one the agent suggested loads
// only after Keep. Logged in memory_events like every desk line.

const HOWTO_AGENT = /^[a-z0-9_]{1,60}$/;

/** Adds the owner's own how-to to an agent's desk. */
export async function addDeskHowto(agentId: string, title: string, steps: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!HOWTO_AGENT.test(agentId)) return { ok: false, text: "That agent isn’t here." };
  try {
    const { data: agent } = await db().from("agents").select("id").eq("id", agentId).maybeSingle();
    if (!agent) return { ok: false, text: "That agent isn’t here." };
    await withActor(me.email, () => addHowto(agentId, String(title ?? ""), String(steps ?? "")));
    revalidatePath(`/agents/${agentId}`);
    return { ok: true, text: "Added. It follows it from the next run." };
  } catch (e) { return fail(e); }
}

/** Keeps or discards a how-to the agent suggested. */
export async function decideDeskHowto(agentId: string, id: string, keep: boolean): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!HOWTO_AGENT.test(agentId)) return { ok: false, text: "That agent isn’t here." };
  if (!UUID.test(String(id))) return { ok: false, text: "Unknown how-to." };
  try {
    const title = await withActor(me.email, () => (keep ? keepHowto(agentId, String(id)) : discardHowto(agentId, String(id))));
    revalidatePath(`/agents/${agentId}`);
    return { ok: true, text: keep ? `Kept “${title}”. It’s used from the next run.` : `Discarded “${title}”. The timeline keeps a record of it.` };
  } catch (e) { return fail(e); }
}

/** Forgets a kept how-to: it stops loading from the next run. */
export async function forgetDeskHowto(agentId: string, id: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!HOWTO_AGENT.test(agentId)) return { ok: false, text: "That agent isn’t here." };
  if (!UUID.test(String(id))) return { ok: false, text: "Unknown how-to." };
  try {
    const { data: row } = await db().from("agent_memory").select("id").eq("id", id).eq("agent_id", agentId).eq("grp", "howto").maybeSingle();
    if (!row) return { ok: false, text: "That how-to is gone." };
    await withActor(me.email, () => forgetMemory(String(id)));
    revalidatePath(`/agents/${agentId}`);
    return { ok: true, text: "Forgotten. It won’t be followed from the next run." };
  } catch (e) { return fail(e); }
}

/** The Desk's files (agent desk slice 2), step 1 of an upload: a signed address the browser puts the file to. Owner only. */
export async function deskUploadStart(agentId: string, name: string, bytes: number): Promise<ActionResult & { upload?: { id: string; name: string; url: string; type: string } }> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!/^[a-z0-9_]{1,60}$/.test(agentId)) return { ok: false, text: "That agent isn’t here." };
  try {
    const { data: agent } = await db().from("agents").select("id").eq("id", agentId).maybeSingle();
    if (!agent) return { ok: false, text: "That agent isn’t here." };
    const upload = await withActor(me.email, () => startDeskUpload(agentId, String(name ?? ""), Number(bytes)));
    return { ok: true, text: "Uploading…", upload };
  } catch (e) { return fail(e); }
}

/** Step 2: checks what arrived (size, kind, room) and keeps it on the desk. Owner only. */
export async function deskUploadDone(agentId: string, id: string, name: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!/^[a-z0-9_]{1,60}$/.test(agentId)) return { ok: false, text: "That agent isn’t here." };
  try {
    const f = await withActor(me.email, () => finishDeskUpload(agentId, String(id), String(name ?? "")));
    await audit(me, "desk_file_add", agentId, { name: f.name, bytes: f.bytes });
    revalidatePath(`/agents/${agentId}`);
    return { ok: true, text: `Added ${f.name}. It can read it from the next run.` };
  } catch (e) { return fail(e); }
}

/** Removes a file from an agent's desk; the file itself is deleted after 30 days. Owner only. */
export async function deskFileRemove(agentId: string, id: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!/^[a-z0-9_]{1,60}$/.test(agentId)) return { ok: false, text: "That agent isn’t here." };
  if (!UUID.test(String(id))) return { ok: false, text: "Unknown file." };
  try {
    const name = await removeDeskFile(agentId, String(id));
    await audit(me, "desk_file_remove", agentId, { name });
    revalidatePath(`/agents/${agentId}`);
    return { ok: true, text: `Removed ${name}. It’s deleted for good after 30 days.` };
  } catch (e) { return fail(e); }
}

// ---- Chains (chains slice 1, card 430): one chain saved from where it lives (a department's Chains tab, Settings >
// Schedule), merged into the saved flow so two places never overwrite each other's chains.

/** A step in words: its agent's name, the Ask a model step, or Wait for my OK. */
const stepLabel = async (s: Step) => (s.ask ? `Ask ${modelDef(s.ask.model)?.label ?? s.ask.model}` : s.image ? "Make an image" : s.ok ? "Wait for my OK" : nameOf(s.agent!));

/**
 * Saves one chain (new or changed) as a new flow version, noted with where it was saved. A chain that starts running
 * on its own, gains an agent or starts differently while on needs a confirm and DASHBOARD_CONTROLS=on (flowLooser).
 * Saving never turns an agent on: each run still goes through withRun, and an agent that is off duty is skipped.
 */
export async function saveChain(raw: unknown, place: string, confirmed: boolean, draftId?: string | null): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const key = String((raw as Chain | null)?.key ?? "");
  try {
    // a draft from Claude (card 435) is used through this same save; it must be of this chain and still fit the saved one
    const fromDraft = draftId ? await getChainDraft(String(draftId)) : null;
    if (draftId && !fromDraft) return { ok: false, text: "That draft is gone: it was used, discarded or older than 14 days." };
    if (fromDraft && fromDraft.key !== key) return { ok: false, text: "That draft is of another chain." };
    if (fromDraft && draftStale(fromDraft.base, (await loadFlow(await loadCrew())).flow.chains.find((c) => c.key === key) ?? null)) return { ok: false, text: `${fromDraft.chain.name} changed since Claude drafted this. Discard the draft, or ask Claude for a new one.` };
    const got = await chainInFlow(key, raw);
    if ("problem" in got) return { ok: false, text: got.problem };
    if (JSON.stringify(got.now.flow) === JSON.stringify(got.next)) return { ok: false, text: "Nothing changed from the saved chain." };
    const looser = flowLooser(got.now.flow, got.next);
    if (looser.length && !controlsOn()) return { ok: false, text: `${CONTROLS_OFF} ${looser.join("; ")}.` };
    if (looser.length && !confirmed) return { ok: false, text: `Confirm first: ${looser.join("; ")}.` };
    const c = got.next.chains.find((x) => x.key === key)!;
    const v = await saveFlowVersion(got.next, `${c.name}: saved from ${String(place ?? "").slice(0, 60) || "a Chains tab"}${fromDraft ? ", a draft from Claude" : ""}`, me.email, got.now.version);
    revalidatePath("/", "layout");
    if (fromDraft) await dropChainDraft(fromDraft.id);
    await audit(me, "save_chain", key, { version: v, chain: c.name, ...(fromDraft ? { from_draft: fromDraft.id } : {}) });
    return { ok: true, text: c.on ? `${c.name} saved. It starts on its own while the org is on; an agent that is off duty is skipped and the chain stops there.` : `${c.name} saved. It’s off, so it runs only when you press Run chain.` };
  } catch (e) { return fail(e); }
}

/** Discards a chain drafted from Claude (card 435). It changed nothing, so nothing else changes. */
export async function discardChainDraft(id: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    const d = await getChainDraft(String(id ?? ""));
    if (!d) return { ok: false, text: "That draft is already gone." };
    await dropChainDraft(d.id);
    revalidatePath("/", "layout");
    await audit(me, "discard_chain_draft", d.key, { draft: d.id, chain: d.chain.name });
    return { ok: true, text: `Claude’s draft of ${d.chain.name} is discarded.` };
  } catch (e) { return fail(e); }
}

/** Deletes one saved chain (a new flow version; Settings > Schedule can roll back). Only stops things, so no confirm. */
export async function deleteChain(key: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    const got = await chainInFlow(String(key ?? ""), null);
    if ("problem" in got) return { ok: false, text: got.problem };
    const name = got.now.flow.chains.find((x) => x.key === key)?.name ?? key;
    const v = await saveFlowVersion(got.next, `${name}: deleted`, me.email, got.now.version);
    revalidatePath("/", "layout");
    await audit(me, "delete_chain", key, { version: v, chain: name });
    return { ok: true, text: `${name} deleted. Settings > Schedule can bring it back from the versions list.` };
  } catch (e) { return fail(e); }
}

export async function rollBackFlow(version: number, confirmed: boolean): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!Number.isInteger(version) || version < 1) return { ok: false, text: "Unknown version." };
  try {
    const crew = await loadCrew();
    const [now, all] = await Promise.all([loadFlow(crew), listFlowVersions(crew)]);
    const target = all.find((v) => v.version === version);
    if (!target) return { ok: false, text: `There is no flow v${version}.` };
    if (target.version === now.version) return { ok: false, text: `v${version} is already active.` };
    const looser = flowLooser(now.flow, target.flow);
    if (looser.length && !controlsOn()) return { ok: false, text: `${CONTROLS_OFF} ${looser.join("; ")}.` };
    if (looser.length && !confirmed) return { ok: false, text: `Confirm first: ${looser.join("; ")}.` };
    await activateFlow(version, now.version);
    revalidatePath("/", "layout");
    await audit(me, "roll_back_flow", null, { version });
    return { ok: true, text: `Flow v${version} is active again.` };
  } catch (e) { return fail(e); }
}

/**
 * The Run chain button: starts a saved chain now, even while it is off (like the Run button on a
 * profile). Real runs, so DASHBOARD_CONTROLS=on; each agent still needs to be on duty.
 */
export async function runChainNow(key: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!controlsOn()) return { ok: false, text: CONTROLS_OFF };
  try {
    const flow = await loadFlow(await loadCrew());
    const c = flow.flow.chains.find((x) => x.key === key);
    if (!c) return { ok: false, text: "That chain isn’t in the saved flow. Save first." };
    const origin = await selfOrigin();
    if (!origin) return { ok: false, text: "Can’t work out this app’s address to start the chain." };
    const chainId = crypto.randomUUID();
    await startStep(origin, c, { chainId, key: c.key, step: 0, manual: true });
    await audit(me, "run_chain_now", c.key, { chain: c.name });
    revalidatePath("/", "layout");
    const names = await Promise.all(c.steps.map(stepLabel));
    return { ok: true, text: `${c.name} started: ${names.join(", then ")}. An agent that is off duty is skipped and the chain stops there. Runs shows each step.` };
  } catch (e) { return fail(e); }
}

export interface ChainPreviewStep { agent: string; name: string; summary: string; next: string }

/**
 * Preview a chain from its Chains tab (saved or not): each step's dry run in order (real data, no
 * writes, no model, no cost, nothing logged), and what the chain would do after it. A dry run
 * reports no numbers, so a check is shown as not tested.
 */
export async function previewChain(raw: unknown): Promise<ActionResult & { steps?: ChainPreviewStep[] }> {
  const { no } = await asRole("approver"); if (no) return no;
  const key = String((raw as Chain | null)?.key ?? "");
  const got = await chainInFlow(key, raw).catch((e) => ({ problem: e instanceof Error ? e.message : String(e) }));
  if ("problem" in got) return { ok: false, text: got.problem.replace(/^Not saved: /, "") };
  const c = got.next.chains.find((x) => x.key === key)!;
  const steps: ChainPreviewStep[] = [];
  const payer = c.steps.some((s) => s.ask) ? billedBy(c, await loadOrgChart()) : null;
  for (let k = 0; k < c.steps.length; k++) {
    const s = c.steps[k], name = await stepLabel(s);
    let summary: string, status: "ok" | "failed" = "ok";
    if (s.image) {
      // a dry run makes no picture: it says what would be asked, where and for how much
      summary = `Would make one ${SIZE_LABEL[s.image.size].toLowerCase()} picture (${s.image.quality} quality) on ${imageModel(s.image.model)?.label ?? s.image.model}, about $${imageMaxUsd(s.image).toFixed(2)}: “${s.image.prompt.trim().slice(0, 200)}”${s.passAlong ? ", drawing on the step before’s result" : ""}. Kept privately in OPERATOR; nothing posted.`;
    } else if (s.ok) {
      summary = `Would put the step before’s result on a card in Approvals${s.ok.note?.trim() ? ` (“${s.ok.note.trim().slice(0, 120)}”)` : ""} and wait up to 3 days. Approve goes on, reject stops the chain.`;
    } else if (s.ask) {
      // a dry run sends nothing to a model: it says what would be asked, where and for how much
      const who = payer && "agent" in payer ? await nameOf(payer.agent) : null;
      summary = `Would ${askWords(s.ask, modelDef(s.ask.model)?.label ?? s.ask.model, who).replace(/^Ask/, "ask")}: “${s.ask.prompt.trim().slice(0, 200)}”${s.passAlong ? ", with the step before’s result as facts" : ""}. No tools, nothing sent.`;
    } else {
      try { summary = (await jobOf(s.agent!)({ dryRun: true })).summary; }
      catch (e) { status = "failed"; summary = `Dry run failed: ${e instanceof Error ? e.message : String(e)}`; }
    }
    const nxt = c.steps[k + 1];
    let next = "End of the chain.";
    if (nxt) {
      const nn = await stepLabel(nxt);
      const when = nxt.when ?? "ok";
      const goes = when === "any" || (when === "ok" ? status === "ok" : status === "failed");
      next = !goes ? `${nn} would not run (${when === "ok" ? "only after a step that worked" : "only after a failure"}).`
        : `${nn} would run next${nxt.days && nxt.days !== "daily" ? ` ${dayWords(nxt.days)}` : ""}${nxt.notBefore ? `, not before ${nxt.notBefore}` : ""}${nxt.check ? `, if ${nxt.check.metric} ${nxt.check.op} ${nxt.check.value} (a dry run reports no numbers, so not tested)` : ""}${nxt.passAlong ? `, with ${name}’s summary passed along` : ""}.`;
      if (!goes) { steps.push({ agent: s.agent ?? (s.ok ? "ok" : s.image ? "image" : "ask"), name, summary, next }); break; }
    }
    steps.push({ agent: s.agent ?? (s.ok ? "ok" : s.image ? "image" : "ask"), name, summary, next });
  }
  return { ok: true, text: `Previewed ${c.name}: ${steps.length} step${steps.length === 1 ? "" : "s"}. Nothing was written or sent.`, steps };
}

// ---- Caps, vendors and suppressed addresses (Settings). Agents never call
// these: only a signed-in the owner. Tightening is always allowed; loosening needs a confirm and
// DASHBOARD_CONTROLS=on, and never passes the limit in code (CAPS in core/gateway/policy.ts).

export async function setCap(key: string, value: number, confirmed: boolean): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    const caps = await loadCaps();
    const now = caps[key as CapKey]?.value;
    if (now === undefined) return { ok: false, text: `Unknown cap ${key}.` };
    const v = Number(value);
    const ch = capChange(key, now, v);
    if ("refuse" in ch) return { ok: false, text: ch.refuse };
    if (ch.looser && !controlsOn()) return { ok: false, text: CONTROLS_OFF };
    if (ch.looser && !confirmed) return { ok: false, text: `Confirm first: ${CAPS[key as CapKey].label} from ${fmtCap(key as CapKey, now)} to ${fmtCap(key as CapKey, v)}.` };
    const { error } = await db().from("policies").upsert({ key, value_json: v, updated_at: new Date().toISOString() });
    if (error) return fail(error.message);
    await db().from("policy_log").insert({ key, old_value: caps[key as CapKey].raw ?? null, new_value: v, changed_by: me.email });
    revalidatePath("/", "layout");
    await audit(me, "set_cap", key, { value });
    return { ok: true, text: `${CAPS[key as CapKey].label}: ${fmtCap(key as CapKey, v)}. The gateway uses it from the next check.` };
  } catch (e) { return fail(e); }
}

const KINDS = ["importer", "packaging", "other"] as const;

/** Adds a payee. Only here, only the owner, DASHBOARD_CONTROLS=on. A first payment to a vendor always waits for approval. */
export async function addVendor(form: { name: string; kind: string; mercuryRecipientId: string; contactEmail: string }): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!controlsOn()) return { ok: false, text: CONTROLS_OFF };
  const name = String(form.name ?? "").trim(), kind = KINDS.includes(form.kind as (typeof KINDS)[number]) ? form.kind : "other";
  const rid = String(form.mercuryRecipientId ?? "").trim(), email = String(form.contactEmail ?? "").trim().toLowerCase();
  if (!name || name.length > 120) return { ok: false, text: "Give the vendor a name (up to 120 characters)." };
  if (rid && !/^[0-9a-f-]{36}$/i.test(rid)) return { ok: false, text: "The Mercury recipient id is the long id from Mercury (Payments, Recipients). Leave it empty if the recipient isn’t in Mercury yet." };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, text: "That contact email doesn’t look right." };
  const { error } = await db().from("vendors").insert({ name, kind, mercury_recipient_id: rid || null, contact_email: email || null, added_by: me.email });
  if (error) return fail(error.code === "23505" ? "That Mercury recipient is already a vendor." : error.message);
  revalidatePath("/settings", "layout");
  await audit(me, "add_vendor", form.name, { kind: form.kind });
  return { ok: true, text: `${name} added to vendors.${rid ? "" : " Add its Mercury recipient id before anything can be paid to it."}` };
}

/** Stops all email to an address. Always allowed: it only takes power away. */
export async function suppressEmail(address: string, reason: string): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  const email = String(address ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, text: "That isn’t an email address." };
  const { error } = await db().from("email_suppressions").upsert({ email, reason: String(reason ?? "").trim().slice(0, 200) || `Added by ${me.email}`, source: "owner" });
  if (error) return fail(error.message);
  revalidatePath("/settings", "layout");
  await audit(me, "suppress_email", address);
  return { ok: true, text: `No agent will email ${email}.` };
}

// ---- Agent builder (docs/agent-builder.md, docs/builder-flow.md). An agent built in the app is a
// versioned spec that picks from the tool list and models in code. Saving adds a draft, which
// spends nothing and changes nothing that runs, so it needs only the login. Try it is a real run of
// the draft that sends and saves nothing: it needs DASHBOARD_CONTROLS=on and counts against the
// agent's daily budget, even off duty. Go live makes the draft the version that runs, only after a
// try of that version where every step worked, with Controls on and a confirm for anything that
// lets it do or spend more. Going back to an earlier version is one tap, with the same confirm.
// The tool check is free. Being on or off duty is never changed here.


/** The active spec of an agent built in the app. Throws when the agent wasn't built here. */
async function builtAgent(agentId: string) {
  if (typeof agentId !== "string" || !/^[a-z0-9_]{1,60}$/.test(agentId)) throw new Error("Unknown agent.");
  const { data, error } = await db().from("agent_defs").select("version").eq("agent_id", agentId).limit(1);
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error("That agent wasn’t built in the app, so the builder can’t change it.");
  return loadSpec(agentId);
}

/** Tools from servers the owner added that aren't turned on now (or whose server is gone). */
async function customGone(spec: AgentSpec): Promise<string[]> {
  const ids = spec.tools.filter(isAddedToolId);
  if (!ids.length) return [];
  const on = new Set([...(await customMenu()), ...(await hostedMenu())].flatMap((s) => s.tools.map((t) => t.id)));
  return ids.filter((id) => !on.has(id)).map(() => "a tool from a server you added is no longer turned on (Connections)");
}

/** A model on another provider whose key isn't saved (or is paused) on Connections > Other models. */
async function modelGone(spec: AgentSpec): Promise<string[]> {
  if (modelDef(spec.model)?.provider === "anthropic") return [];
  const keys = await modelKeysReady().catch(() => NO_MODEL_KEYS);
  return modelReady(spec.model, keys) ? [] : [`${modelDef(spec.model)?.label ?? spec.model} needs its provider’s key on Connections > Other models`];
}

/** An action's name for the owner. */
const toolLabel = (id: string) => CATALOG[id]?.label ?? id;

/** A draft from the builder, checked against code and, for tools from servers you added, against what is turned on. Problems refuse it; nothing is clamped. */
async function checkedDraft(draft: unknown, agentId: string): Promise<{ spec: AgentSpec } | { error: string }> {
  const { spec, problems } = readSpec(draft, agentId);
  const all = [...problems, ...(await customGone(spec)), ...(await modelGone(spec))];
  return all.length ? { error: `This draft asks for something code doesn’t offer: ${all.join("; ")}.` } : { spec };
}

/** Saves the flow's draft as the next version, a draft: today's version keeps running until Go live. */
export async function saveSpec(agentId: string, draft: unknown, note: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const why = String(note ?? "").trim().slice(0, 300) || "Edited in the builder";
  try {
    await builtAgent(agentId);
    const got = await checkedDraft(draft, agentId);
    if ("error" in got) return { ok: false, text: `Not saved. ${got.error}` };
    const versions = await listSpecVersions(agentId);
    const base = draftOf(versions) ?? versions.find((v) => v.active);
    if (base && JSON.stringify(base.spec) === JSON.stringify(got.spec)) return { ok: false, text: `Nothing changed from v${base.version}.` };
    // a store action turned on that Shopify hasn't allowed yet (Shopify connect slice 3)
    const gap = await shopifyScopeProblem(base?.spec.tools ?? [], got.spec.tools, toolLabel);
    if (gap) return { ok: false, text: `Not saved. ${gap}.` };
    const v = await saveSpecVersion(agentId, got.spec, why, me.email);
    revalidatePath("/", "layout");
    await audit(me, "save_spec", agentId, { version: v });
    return { ok: true, text: `Saved as draft v${v}. Try it, then go live; what runs today hasn’t changed.` };
  } catch (e) { return fail(e); }
}

/**
 * Its one-line summary (agent page summary slice 1). It is only shown to people, never sent to the model, so changing
 * it alone goes live at once: a new version that is the live one with the new line, made active. This holds with
 * Controls off too: nothing it may do or spend changes. An open draft keeps its changes and its author: it is saved
 * again on top with the same line, so it stays the draft (and needs its try again). A version with problems, or a
 * live version that changed while this ran, is refused.
 */
export async function saveSummary(agentId: string, raw: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const text = readSummary(raw);
  if (!text) return { ok: false, text: "Write what it does in one line first." };
  try {
    await builtAgent(agentId);
    const versions = await listSpecVersions(agentId);
    const live = versions.find((v) => v.active) ?? null;
    const draft = draftOf(versions);
    const liveNeeds = !!live && live.spec.mandate !== text, draftNeeds = !!draft && draft.spec.mandate !== text;
    if (!liveNeeds && !draftNeeds) return { ok: false, text: "Nothing changed." };
    if ([live, draft].some((v) => v && v.problems.length)) return { ok: false, text: "Not saved: this agent’s version asks for something code no longer offers. Change it in How it works first." };
    let liveV: number | null = null, draftV: number | null = null;
    if (live && liveNeeds) {
      const next = { ...live.spec, mandate: text };
      if (!sameButSummary(live.spec, next)) return { ok: false, text: "Not saved: only the summary may change here." };
      // the live version must still be the one read above (a Go live or Go back in another tab wins)
      const still = (await loadSpec(agentId))?.version;
      if (still !== live.version) return { ok: false, text: "Its live version just changed. Reload the page and try again." };
      liveV = await saveSpecVersion(agentId, next, "Summary changed on the agent page", me.email);
      await activateSpecVersion(agentId, liveV);
    }
    if (draft && (draftNeeds || liveV != null)) {
      const starts = await versionStarts(agentId, draft.version).catch(() => null);
      draftV = await saveSpecVersion(agentId, { ...draft.spec, mandate: text }, draft.note ?? "Summary changed on the agent page", draft.createdBy || me.email, (starts as object | null) ?? null);
    }
    revalidatePath("/", "layout");
    await audit(me, "save_summary", agentId, { live: liveV, draft: draftV });
    return { ok: true, text: draftV != null ? "Summary saved. The open draft has it too; try it again before Go live." : "Summary saved." };
  } catch (e) { return fail(e); }
}

/**
 * Picks an agent's number for its Scoreboard (scoreboard slice 1), or clears it (null). Owner only. The pick is one of
 * the numbers its runs counted in the last 30 days (never a bookkeeping key) or one of its own department's goals,
 * checked in code (core/scoreboard-rules.ts). It is only what the page shows first: it never changes what it may do.
 */
export async function setAgentNumber(agentId: string, input: ScoreInput | null): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!/^[a-z0-9_]{1,60}$/.test(agentId)) return { ok: false, text: "That agent isn’t here." };
  if (input !== null && (typeof input !== "object" || Array.isArray(input))) return { ok: false, text: "Pick a number." };
  try {
    // the agent, its chart and its last 30 days of runs in one round; its department's goals only for a goal pick
    const [{ data: agent, error: ae }, org, runs] = await Promise.all([
      db().from("agents").select("id").eq("id", agentId).maybeSingle(),
      input?.source === "goal" ? loadOrgChart() : Promise.resolve(null),
      input?.source === "run" ? db().from("agent_runs").select("started_at, trigger, status, metrics").eq("agent_id", agentId).gte("started_at", new Date(Date.now() - 30 * 864e5).toISOString()).order("started_at", { ascending: false }).limit(1000) : Promise.resolve(null),
    ]);
    if (ae || !agent) return { ok: false, text: "That agent isn’t here." };
    let score: Score | null = null;
    if (input) {
      const dept = org ? seatOf(org, agentId)?.departmentId ?? null : null;
      const goals = dept ? (await listGoals([dept])) ?? [] : [];
      const rows = (runs?.data ?? []).map((r) => ({ at: String(r.started_at), trigger: String(r.trigger), status: String(r.status), costUsd: 0, metrics: r.metrics }));
      const plan = planScore(input, { keys: countedKeys(rows, Date.now()), goals: goals.filter((g) => g.state === "active").map((g) => ({ id: g.id, title: g.title })) });
      if ("error" in plan) return { ok: false, text: plan.error };
      score = plan.score;
    }
    const { error } = await db().from("agents").update({ score }).eq("id", agentId);
    if (error) return { ok: false, text: /score/.test(error.message) ? "The Scoreboard isn’t in Supabase yet: apply the migration 20270128090000_agent_score.sql." : "Couldn’t save it. Try again." };
    revalidatePath(`/agents/${agentId}`);
    await audit(me, "set_agent_number", agentId, score ? { source: score.source, label: score.label } : { cleared: true });
    return { ok: true, text: score ? `${score.label} is its number now.` : "Its number is cleared." };
  } catch (e) { return fail(e); }
}

/** Goes back to an earlier version in one tap. Anything that lets it do or spend more needs Controls on and a confirm. */
export async function goBack(agentId: string, version: number, confirmed: boolean): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!Number.isInteger(version) || version < 1) return { ok: false, text: "Unknown version." };
  try {
    const now = await builtAgent(agentId);
    const target = (await listSpecVersions(agentId)).find((v) => v.version === version);
    if (!target) return { ok: false, text: `There is no v${version}.` };
    if (now && version >= now.version) return { ok: false, text: `v${version} is newer than the live v${now.version}: try it, then go live.` };
    if (target.problems.length) return { ok: false, text: `v${version} asks for something code no longer offers: ${target.problems.join("; ")}.` };
    const looser = specLooser(now?.spec ?? null, target.spec);
    if (looser.length && !controlsOn()) return { ok: false, text: `${CONTROLS_OFF} v${version} lets a run do or spend more: ${looser.join("; ")}.` };
    if (looser.length && !confirmed) return { ok: false, text: `Confirm first: ${looser.join("; ")}.` };
    await activateSpecVersion(agentId, version);
    revalidatePath("/", "layout");
    await audit(me, "go_back", agentId, { version });
    return { ok: true, text: `Back on v${version}. The next run uses it.` };
  } catch (e) { return fail(e); }
}

/**
 * Run length (docs/desk.md, "Long runs"; agent desk slice 3): Quick (the spec's own limits) or Long (80 steps, 30 minutes,
 * the owner's cap up to $5). Owner only. Anything that lets a run do or spend more needs Controls on and a confirm.
 */
export async function setRunLength(agentId: string, length: string, capUsd: number, confirmed: boolean): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const next = checkRunLength(length, capUsd);
  if ("problem" in next) return { ok: false, text: next.problem };
  try {
    const now = await builtAgent(agentId);
    if (!now) return { ok: false, text: "This agent has no saved version, so it has no run length." };
    if ((await runsOn(agentId)).on === "claude") return { ok: false, text: "It runs in Claude, so its routine sets how long a run takes." };
    const was = await runLengthOf(agentId);
    const looser = lengthLooser(was, next, now.spec.limits);
    if (looser.length && !controlsOn()) return { ok: false, text: `${CONTROLS_OFF} This lets a run do or spend more: ${looser.join("; ")}.` };
    if (looser.length && !confirmed) return { ok: false, text: `Confirm first: ${looser.join("; ")}. Its daily budget still holds.` };
    await saveRunLength(agentId, next);
    revalidatePath(`/agents/${agentId}`);
    await audit(me, "set_run_length", agentId, { length: next.length, cap_usd: next.capUsd });
    return { ok: true, text: next.length === "long" ? `Long runs from the next run: up to ${LONG.maxSteps} steps, ${LONG.maxMinutes} minutes and $${next.capUsd.toFixed(2)}.` : "Quick runs from the next run." };
  } catch (e) { return fail(e); }
}

/** Stop on the live card: the long run wraps up at its next turn, saves its work and writes where it left off. Owner only. */
export async function stopLongRun(agentId: string, runId: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (typeof runId !== "string" || !/^[0-9a-f-]{36}$/.test(runId)) return { ok: false, text: "Unknown run." };
  try {
    if (!(await crewAgent(agentId))) return { ok: false, text: "Unknown agent." };
    const stopped = await askStop(agentId, runId);
    revalidatePath(`/agents/${agentId}`);
    if (stopped) await audit(me, "stop_run", agentId, { run: runId });
    return stopped ? { ok: true, text: "Stopping. It wraps up at its next step and writes where it left off." } : { ok: false, text: "That run already ended." };
  } catch (e) { return fail(e); }
}

/** A built agent's daily budget. Lowering is always allowed; raising needs DASHBOARD_CONTROLS=on. */
export async function setBuiltBudget(agentId: string, value: number): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!(Number.isFinite(value) && value >= 0 && value <= BUDGET_CEILING)) return { ok: false, text: `Pick a budget between $0 and $${BUDGET_CEILING} a day. $${BUDGET_CEILING} is the ceiling in code.` };
  try {
    await builtAgent(agentId);
    const { data: cur, error: e1 } = await db().from("agents").select("daily_budget_usd").eq("id", agentId).single();
    if (e1) return fail(e1.message);
    if (value > Number(cur.daily_budget_usd) && !controlsOn()) return { ok: false, text: CONTROLS_OFF };
    const v = Math.round(value * 100) / 100;
    const { error } = await db().from("agents").update({ daily_budget_usd: v }).eq("id", agentId);
    if (error) return fail(error.message);
    revalidatePath("/", "layout");
    await audit(me, "set_agent_budget", agentId, { usd: v });
    return { ok: true, text: `Budget saved: $${v.toFixed(2)} a day.` };
  } catch (e) { return fail(e); }
}

/**
 * Try it (step 5): one real run of the draft (or the live version when there is no draft) on
 * today's data, logged with trigger "preview" and its spec version, its steps saved as they happen
 * so the map can play it. It sends nothing, queues nothing and saves no output for other agents.
 * It follows the approved routine unless `fresh` asks the model to pick its own calls; afterwards
 * code drafts or updates the routine (core/playbook.ts), which Go live approves.
 */
export async function tryBuilt(agentId: string, fresh = false): Promise<ActionResult & { runId?: string }> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!controlsOn()) return { ok: false, text: `${CONTROLS_OFF} A try makes real model calls.` };
  try {
    const t = await tryTarget(agentId);
    if (typeof t === "string") return { ok: false, text: t };
    const { res, note, rid, version } = await tryOnce(agentId, t, fresh);
    revalidatePath("/", "layout");
    await audit(me, "try_agent", agentId, { version, cost_usd: res.costUsd ?? 0 });
    return { ok: res.status === "ok", text: `Try of v${version} done ($${(res.costUsd ?? 0).toFixed(4)}).${note}`, runId: rid ?? undefined };
  } catch (e) { revalidatePath("/", "layout"); return fail(e); }
}

/** A first try (card 194) in the background, like startRun: it answers once the run is logged. */
async function startTry(agentId: string, name: string): Promise<ActionResult> {
  const t = await tryTarget(agentId);
  if (typeof t === "string") return { ok: false, text: t };
  try {
    const first = await startTryRun(agentId, t, true);
    if (first.started) return { ok: true, text: `${name} is on a first try: it reads, sends nothing, and drafts the routine you approve.` };
    return { ok: first.done.res.status === "ok", text: `${name}: ${first.done.res.summary}${first.done.note}` };
  } catch (e) { return fail(e); }
}

/**
 * Go live (step 6): makes a version the one that runs, only after its latest try worked on every
 * step. It approves the routine that try drafted (with the steps the owner kept). On or off duty,
 * schedules and chains don't change.
 */
export async function goLive(agentId: string, version: number, keep: number[] | null, confirmed: boolean): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!controlsOn()) return { ok: false, text: `${CONTROLS_OFF} Going live changes what runs.` };
  if (!Number.isInteger(version) || version < 1) return { ok: false, text: "Unknown version." };
  try {
    const now = await builtAgent(agentId);
    const target = (await listSpecVersions(agentId)).find((v) => v.version === version);
    if (!target) return { ok: false, text: `There is no v${version}.` };
    if (target.problems.length) return { ok: false, text: `v${version} asks for something code no longer offers: ${target.problems.join("; ")}.` };
    const t = await lastTry(agentId, version);
    if (!t) return { ok: false, text: `Try v${version} first. Go live unlocks after a try where every step worked.` };
    if (!t.clean) return { ok: false, text: `Go live is locked: the latest try of v${version} ${t.why}. Try it again.` };
    // when it starts, if this version carries it (a draft from Claude, docs/operator-mcp.md slice 4): worked
    // out from today's flow, checked like any flow save, and listed on the confirm with the actions
    const starts = target.active ? null : readStored(await versionStarts(agentId, version));
    let plan: { flow: Flow; changed: boolean; manual: boolean; was: number; lines: string[] } | null = null;
    if (starts) {
      const [crew, roster] = await Promise.all([loadCrew(), getRoster()]);
      const fl = await loadFlow(crew);
      const r = flowWithStarts(fl.flow, crew.manualOnly.has(agentId), agentId, target.spec.name, starts);
      if ("refuse" in r) return { ok: false, text: `Go live is locked: ${r.refuse}. Save a new draft without that change, or change the schedule on Crew first.` };
      const manualOnly = new Set(crew.manualOnly);
      if (r.manual) manualOnly.add(agentId); else manualOnly.delete(agentId);
      const problems = flowProblems(r.flow, { ids: crew.ids.includes(agentId) ? crew.ids : [...crew.ids, agentId], manualOnly });
      if (problems.length) return { ok: false, text: `Go live is locked: ${problems.join(" ")}` };
      const names = Object.fromEntries(Object.values(roster.byId).map((a) => [a.id, a.name]));
      plan = { flow: r.flow, changed: JSON.stringify(r.flow) !== JSON.stringify(fl.flow), manual: r.manual, was: fl.version, lines: startsWords(starts, names) };
    }
    const gap = target.active ? null : await shopifyScopeProblem(now?.spec.tools ?? [], target.spec.tools, toolLabel);
    if (gap) return { ok: false, text: `Go live is locked: ${gap}.` };
    const looser = target.active ? [] : specLooser(now?.spec ?? null, target.spec);
    const asks = [...looser, ...(plan?.lines ?? [])];
    if (asks.length && !confirmed) return { ok: false, text: `Confirm first: ${asks.join("; ")}.` };
    const all = await listPlaybooks(agentId);
    const pending = pendingPlaybook(all);
    let routine = "";
    if (pending) {
      const v = await withActor(me.email, () => approvePlaybook(agentId, pending.id, Array.isArray(keep) ? keep.map(Number).filter(Number.isInteger) : pending.steps.map((_, i) => i)));
      routine = ` Routine v${v} approved.`;
    } else if (!activePlaybook(all)) return { ok: false, text: `Nothing for it to follow yet: its latest try ${NOTHING_READ}. Try it again; if it still reads nothing, give it a tool that reaches its work.` };
    if (!target.active) await activateSpecVersion(agentId, version);
    let sched = "";
    if (plan) {
      // like setAgentTime: allow schedules first, then the flow; by hand: the flow first, then mark it by hand
      try {
        if (!plan.manual) { const { error } = await db().from("agents").update({ manual_only: false }).eq("id", agentId); if (error) throw new Error(error.message); }
        if (plan.changed) await saveFlowVersion(plan.flow, `${target.spec.name}: from v${version}`.slice(0, 300), me.email, plan.was);
        if (plan.manual) { const { error } = await db().from("agents").update({ manual_only: true }).eq("id", agentId); if (error) throw new Error(error.message); }
        sched = ` ${plan.lines.join(". ")}.`;
      } catch (e) { sched = ` Its schedule didn’t change: ${e instanceof Error ? e.message : String(e)}. Set it on Crew.`; }
    }
    revalidatePath("/", "layout");
    await audit(me, "go_live", agentId, { version, playbook: routine ? "approved" : "unchanged", ...(plan ? { starts: plan.lines } : {}) });
    return { ok: true, text: `v${version} is live.${routine}${sched} On or off duty hasn’t changed.` };
  } catch (e) { return fail(e); }
}


/**
 * An approver approves the playbook that waits for them (a pack's agent's first one, or one held after a rejection),
 * keeping the steps they left ticked. It runs nothing and puts no one on duty: that stays the owner's tap.
 */
export async function approvePlaybookNow(agentId: string, id: number, keep: number[]): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (!controlsOn()) return { ok: false, text: `${CONTROLS_OFF} Approving a playbook changes what runs.` };
  if (!Number.isInteger(id) || !Array.isArray(keep)) return { ok: false, text: "Unknown playbook." };
  const who = await crewAgent(agentId);
  if (!who) return { ok: false, text: "Unknown agent." };
  try {
    const v = await withActor(me.email, () => approvePlaybook(agentId, id, keep.map(Number).filter(Number.isInteger)));
    revalidatePath("/", "layout");
    await audit(me, "approve_playbook", agentId, { version: v, kept: keep.length });
    const on = (await db().from("agents").select("enabled").eq("id", agentId).maybeSingle()).data?.enabled;
    return { ok: true, text: on ? `${who.name}’s playbook v${v} is approved. Its next run follows it.` : `${who.name}’s playbook is approved. Press Run now to try ${who.name} once, then put it on duty.` };
  } catch (e) { return fail(e); }
}


// ---- Trust levels (card 7, docs/trust.md)

const TRUST_KEY = /^[a-z0-9_]{1,60}$/;
const toolOk = (t: string) => Object.prototype.hasOwnProperty.call(WRITE_TOOLS, t);

/** The owner accepts a promotion card: that agent's tool moves up one level, if its record still earns it. */
export async function acceptPromotion(agentId: string, tool: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!TRUST_KEY.test(agentId) || !toolOk(tool)) return { ok: false, text: "Unknown promotion." };
  try {
    const to = await acceptOffer(agentId, tool, me.email);
    revalidatePath("/", "layout");
    await audit(me, "accept_promotion", `${agentId}:${tool}`, { to });
    return { ok: true, text: `Switched to ${LEVEL_WORDS[to]}. Back to Ask me any time on Connections or Approvals.` };
  } catch (e) { revalidatePath("/", "layout"); return fail(e); }
}

/** "Not yet" on a promotion card: offered again after more decisions. */
export async function declinePromotion(agentId: string, tool: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!TRUST_KEY.test(agentId) || !toolOk(tool)) return { ok: false, text: "Unknown promotion." };
  try {
    await declineOffer(agentId, tool);
    revalidatePath("/", "layout");
    await audit(me, "decline_promotion", `${agentId}:${tool}`);
    return { ok: true, text: "Not yet. It stays where it is and is offered again after 10 more decisions." };
  } catch (e) { return fail(e); }
}

/** Back to Ask me by hand: every one waits for an approval again, and anything in its undo window is cancelled. A safety stop anyone who approves may pull. */
export async function trustToDraft(agentId: string, tool: string): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (!TRUST_KEY.test(agentId) || !toolOk(tool)) return { ok: false, text: "Unknown action type." };
  try {
    const moved = await demote(agentId, tool, `Put back to Ask me by ${me.email}.`, me.email);
    revalidatePath("/", "layout");
    await audit(me, "trust_to_draft", `${agentId}:${tool}`);
    return { ok: true, text: moved ? "Back to Ask me: every one waits for your approval again." : "It was already at Ask me." };
  } catch (e) { return fail(e); }
}

// ---- What each agent may do with each tool (connections at a glance slice 2, decided 2026-12-05, docs/trust.md)

/**
 * The owner's pick for one agent and one tool row: Off, Ask me or Allow. It changes the live version at once (no
 * draft or try: nothing here changes what the agent is told to do, only what it may use), on top of which an open
 * draft gets the same change. Anything that lets the agent do more needs real runs on and a confirm; Off and Ask me
 * never do. Owner only, logged on Audit. The safety floor holds at every level, in the gateway.
 */
async function applyUse(me: { email: string }, agentId: string, row: { kind: "write" | "read" | "report"; label: string; defs: { id: string; label: string; kind: string; becomes?: string; agents?: readonly string[] | "granted" }[] }, use: OwnerUse, confirmed: boolean): Promise<ActionResult & { log?: Record<string, unknown> }> {
  const live = await builtAgent(agentId);
  if (!live) return { ok: false, text: "This agent has no live version yet. Go live with one first." };
  const versions = await listSpecVersions(agentId);
  const draft = draftOf(versions);
  if (versions.find((v) => v.active)?.problems.length) return { ok: false, text: "Not saved: this agent’s version asks for something code no longer offers. Change it on the agent page first." };
  const action = row.kind === "write" ? (row.defs.find((d) => d.kind === "action" && d.becomes)?.becomes ?? null) : null;
  if (action && !Object.prototype.hasOwnProperty.call(WRITE_TOOLS, action)) return { ok: false, text: "The gateway doesn’t know this write tool." };
  const [level, st, names] = await Promise.all([action ? levelOf(agentId, action as ToolName) : null, stageOf(agentId), agentNames([agentId])]);
  const plan = planUse({ kind: row.kind, defs: row.defs, agentId, tools: live.spec.tools, level, use, stage: st?.stage ?? null, name: names[agentId] ?? agentId });
  if ("problem" in plan) return { ok: false, text: plan.problem };
  if (plan.looser.length && !controlsOn()) return { ok: false, text: CONTROLS_OFF };
  if (plan.looser.length && !confirmed) return { ok: false, text: `Confirm first: this ${plan.looser.join(" and ")}.` };
  let liveV: number | null = null, draftV: number | null = null;
  if (plan.added.length || plan.removed.length) {
    const got = await checkedDraft({ ...live.spec, tools: plan.tools }, agentId);
    if ("error" in got) return { ok: false, text: `Not saved. ${got.error}` };
    const gap = await shopifyScopeProblem(live.spec.tools, got.spec.tools, toolLabel);
    if (gap) return { ok: false, text: `Not saved. ${gap}.` };
    // the live version must still be the one read above (a Go live in another tab wins)
    if ((await loadSpec(agentId))?.version !== live.version) return { ok: false, text: "Its live version just changed. Reload the page and try again." };
    liveV = await saveSpecVersion(agentId, got.spec, `${row.label}: ${USE_WORDS[use]}, set on Connections`, me.email);
    await activateSpecVersion(agentId, liveV);
    if (draft) {
      const tools = [...draft.spec.tools.filter((t) => !plan.removed.includes(t)), ...plan.added.filter((t) => !draft.spec.tools.includes(t))];
      const starts = await versionStarts(agentId, draft.version).catch(() => null);
      draftV = await saveSpecVersion(agentId, { ...draft.spec, tools }, draft.note ?? "Tools set on Connections", draft.createdBy || me.email, (starts as object | null) ?? null);
    }
  }
  if (plan.level) await setLevel(agentId, plan.level.action as ToolName, plan.level.to, me.email);
  revalidatePath("/", "layout");
  const log = { tool: row.defs.map((d) => d.id), use, live: liveV, draft: draftV, level: plan.level?.to ?? null };
  const who = (await agentNames([agentId]))[agentId] ?? agentId;
  return { ok: true, text: `${row.label} is ${USE_WORDS[use]} for ${who}.${draftV != null ? " The open draft has it too." : ""}`, log };
}

/** On a connection's Tools tab: the row is read again from code by its connection, sign-in and tool name. */
export async function setRowUse(connId: string, server: string | null, tool: string, agentId: string, use: string, confirmed: boolean): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (typeof connId !== "string" || !isConnId(connId) || typeof tool !== "string" || !isOwnerUse(use) || (server !== null && typeof server !== "string")) return { ok: false, text: "Unknown tool." };
  try {
    const extras = server && isExtraServer(server) ? await hostedExtras(server) : null;
    const row = rowDefs(CONN_BY_ID[connId], server, tool, extras);
    if (!row) return { ok: false, text: "Unknown tool." };
    const { log, ...r } = await applyUse(me, agentId, row, use, !!confirmed);
    if (log) await audit(me, "set_tool_use", agentId, log);
    return r;
  } catch (e) { return fail(e); }
}

/** On the agent page's Can do: one action by its catalog id. */
export async function setAgentToolUse(agentId: string, catalogId: string, use: string, confirmed: boolean): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const t = typeof catalogId === "string" && Object.prototype.hasOwnProperty.call(CATALOG, catalogId) ? CATALOG[catalogId] : null;
  if (!t || t.kind !== "action" || !isOwnerUse(use)) return { ok: false, text: "Unknown tool." };
  try {
    const { log, ...r } = await applyUse(me, agentId, { kind: "write", label: t.label, defs: [t] }, use, !!confirmed);
    if (log) await audit(me, "set_tool_use", agentId, log);
    return r;
  } catch (e) { return fail(e); }
}

/**
 * Give it, on a project task stuck on a tool (docs/needs.md, slice 1): the tool its run named, read again from the task and
 * from code, given to that task's agent through the same code as Can do. A write tool lands at Ask me and needs the confirm;
 * a read tool is simply on. Owner only, logged on Audit and in the project's log. It never starts the task again.
 */
export async function giveNeededTool(taskId: string, tool: string, confirmed: boolean): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (typeof taskId !== "string" || !UUID.test(taskId) || typeof tool !== "string") return { ok: false, text: "Unknown tool." };
  const t = Object.prototype.hasOwnProperty.call(CATALOG, tool) ? CATALOG[tool] : null;
  if (!t || !(t.kind === "action" || t.kind === "read" || t.kind === "calculate")) return { ok: false, text: "That isn’t a tool you can give." };
  try {
    const got = await taskNeed(taskId, tool);
    if (!got) return { ok: false, text: "That task isn’t waiting on this tool any more." };
    const { log, ...r } = await applyUse(me, got.agentId, { kind: t.kind === "action" ? "write" : "read", label: t.label, defs: [t] }, t.kind === "action" ? "ask" : "allow", !!confirmed);
    if (log) {
      await audit(me, "set_tool_use", got.agentId, { ...log, from: "needs", task: taskId });
      await logGive(got.projectId, me.email, `Gave ${(await agentNames([got.agentId]))[got.agentId] ?? got.agentId} “${t.label}”${t.kind === "action" ? " at Ask me" : ""} for “${got.title}”.`);
      revalidatePath(`/projects/${got.projectId}`);
    }
    return r;
  } catch (e) { return fail(e); }
}

/** Cancels an action in its undo window. "Wrong" or "against the rules" holds back OPERATOR's suggestion; the level stays the owner's. */
export async function cancelAction(actionId: string, kind: string): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (!UUID.test(actionId) || !isRejectKind(kind)) return { ok: false, text: "Unknown action." };
  try {
    const text = await cancelScheduled(actionId, kind, me.email);
    revalidatePath("/", "layout");
    if (!text) return { ok: false, text: "Too late: its undo window already ended, or it was cancelled." };
    await audit(me, "cancel_action", actionId, { kind });
    return { ok: true, text };
  } catch (e) { return fail(e); }
}

// ---- Agents that run in Claude (docs/live-events.md, slice 2): the routine a linked agent fires, and moving it in

/** Seals a linked agent's routine id and token. Owner only: it lets OPERATOR start sessions on the owner's Claude account. */
export async function routineSave(agentId: string, routine: string, token: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const who = await crewAgent(agentId);
  if (!who) return { ok: false, text: "Unknown agent." };
  if ((await runsOn(agentId)).on !== "claude") return { ok: false, text: `${who.name} runs in OPERATOR, so it has no Claude routine.` };
  try { await saveRoutine(agentId, routine, token); } catch (e) { return fail(e); }
  await audit(me, "routine_save", agentId);
  revalidatePath("/", "layout");
  return { ok: true, text: `Saved. Each run of ${who.name} now fires that routine. The token is locked away and isn't shown again.` };
}

/** Forgets a linked agent's routine token and takes it off duty, since it can't fire any more. Approvers may: it only stops things. */
export async function routineRemove(agentId: string): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  const who = await crewAgent(agentId);
  if (!who) return { ok: false, text: "Unknown agent." };
  try {
    await removeRoutine(agentId);
    const { error } = await db().from("agents").update({ enabled: false }).eq("id", agentId);
    if (error) throw new Error(error.message);
  } catch (e) { return fail(e); }
  await audit(me, "routine_remove", agentId);
  revalidatePath("/", "layout");
  return { ok: true, text: `${who.name}'s routine token is forgotten and ${who.name} is off duty. To revoke it at Claude too, delete the token on the routine at claude.ai.` };
}

/**
 * Code work (engineering isolation slice 2): the repo an agent that runs in Claude works in, from the repos turned on
 * for GitHub, and how many pull requests it may have open at once (1 to MAX_OPEN_PRS). Approvers may: it only narrows
 * what each run is told. Branch protection in GitHub is the real lock.
 */
export async function setCodeWork(agentId: string, repo: string | null, maxOpen: number): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  const who = await crewAgent(agentId);
  if (!who) return { ok: false, text: "Unknown agent." };
  try {
    if ((await runsOn(agentId)).on !== "claude") return { ok: false, text: `${who.name} runs in OPERATOR, where agents only read GitHub.` };
    const c = checkCodeWork(repo, maxOpen, await githubTurnedOn());
    if ("problem" in c) return { ok: false, text: c.problem };
    const { error } = await db().from("agents").update({ repo: c.repo, max_open_prs: c.maxOpen }).eq("id", agentId);
    if (error) throw new Error(/column .*(repo|max_open_prs)/i.test(error.message) ? "Code work isn't set up yet: apply supabase/migrations/20270118090000_agent_code_work.sql." : error.message);
    await audit(me, "set_code_work", agentId, { repo: c.repo, max_open_prs: c.maxOpen });
    revalidatePath("/", "layout");
    return { ok: true, text: c.repo ? `Saved. Each run of ${who.name} works on its own branch in ${c.repo}, with at most ${c.maxOpen} open at a time.` : `Saved. ${who.name}'s runs aren't given a repo.` };
  } catch (e) { return fail(e); }
}

/**
 * Where it runs (card 405, the Runs on picker): moves an agent to a Claude routine, or back into OPERATOR. Owner
 * only, since a routine starts sessions on the owner's Claude account. Either way it goes off duty and keeps its
 * runs, history, schedule and chains; its saved reads and can do stay in its versions (unused while in Claude, and
 * never carried there). A new model inside OPERATOR isn't this: it is a draft version (saveSpec), tried, then live.
 */
export async function setRunsOn(agentId: string, raw: unknown, confirmed: boolean): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const who = await crewAgent(agentId);
  if (!who) return { ok: false, text: "Unknown agent." };
  try {
    const [where, spec, keys] = await Promise.all([runsOn(agentId), loadSpec(agentId), modelKeysReady()]);
    const current = spec?.spec.model ?? null;
    const models = MODEL_LIST.map((m) => ({ id: m.id, label: m.label, provider: m.provider, ready: modelReady(m.id, keys) }));
    const to = readRunsOn(raw, models, current);
    if ("problem" in to) return { ok: false, text: to.problem };
    const kind = switchKind({ on: where.on, model: current }, to);
    if (kind === "same" || kind === "model") return { ok: true, text: "" };
    const ask = switchConfirm(kind, who.name);
    if (ask && !confirmed) return { ok: false, text: ask };
    const { error } = await db().from("agents").update({ enabled: false }).eq("id", agentId);
    if (error) throw new Error(error.message);
    const toClaude = to.on === "claude";
    if (to.on === "claude") await markLinked(agentId);
    else await moveAgentIntoOperator(agentId);
    await audit(me, toClaude ? "move_into_claude" : "move_into_operator", agentId, to.on === "claude" ? {} : { model: to.model });
    revalidatePath("/", "layout");
    return { ok: true, text: toClaude
      ? `${who.name} now runs in Claude, off duty. Connect its routine below, then put it on duty.`
      : `${who.name} now runs in OPERATOR, off duty. Give it the reads its job needs, try it, and go live.` };
  } catch (e) { return fail(e); }
}

/**
 * New agent (card 420): the owner builds an agent by hand on the blank agent sheet. The form is checked in code
 * (dashboard/new-agent-rules.ts), its spec like any builder save (readSpec, model keys, tools turned on), and its
 * actions only those open to any agent an approver grants. It is created off duty as v1 (createBuiltAgent), then
 * marked as running in Claude, seated, given its start and budget, each through the same code and checks as its
 * sheet. Nothing here puts it on duty. `tryIt` also starts one try in the background (Controls on).
 */
export async function createAgentByHand(raw: unknown, tryIt = false): Promise<ActionResult & { agentId?: string }> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const read = readNewAgent(raw, BUDGET_CEILING);
  if ("problem" in read) return { ok: false, text: read.problem };
  const f = read.form;
  const closed = closedActions(f.tools, (id) => (CATALOG[id]?.kind === "action" ? (CATALOG[id].agents === "granted" ? "granted" : CATALOG[id].agents ?? null) : undefined));
  if (closed.length) return { ok: false, text: `Not created. ${closed.map((id) => CATALOG[id]?.label ?? id).join(", ")} can’t be given to a new agent here.` };
  const gap = await shopifyScopeProblem([], f.tools, toolLabel).catch((e) => `Shopify can’t be read right now (${e instanceof Error ? e.message : String(e)})`);
  if (gap) return { ok: false, text: `Not created. ${gap}.` };
  const linked = f.runsOn.on === "claude";
  if (tryIt && linked) return { ok: false, text: "An agent that runs in Claude tries once after its routine is connected. Press Create." };
  if (tryIt && !controlsOn()) return { ok: false, text: `${CONTROLS_OFF} A try makes real model calls. Press Create instead.` };
  try {
    const got = await checkedDraft(newSpecDraft(f, "claude-haiku-5-5", { maxSteps: RUN_LIMITS.maxSteps.default, maxCostUsd: RUN_LIMITS.maxCostUsd.default }), "");
    if ("error" in got) return { ok: false, text: `Not created. ${got.error}` };
    // the department and seat, named before anything is made, so a wrong pick makes nothing
    if (f.place) {
      const org = await loadOrgChart();
      const d = org?.departments.find((x) => x.id === f.place!.deptId);
      if (!org || !d) return { ok: false, text: "Not created. That department isn’t on the chart any more." };
      if (f.place.seatId && !org.seats.some((s) => s.id === f.place!.seatId && s.departmentId === d.id && s.holder === "open")) return { ok: false, text: "Not created. That seat isn’t open any more." };
    }
    if (f.start.kind === "after" && !(await crewAgent(f.start.agentId))) return { ok: false, text: "Not created. The agent it runs after isn’t on the crew." };
    const id = await createBuiltAgent(got.spec, me.email, linked ? "Created by hand, runs in Claude" : "Created by hand on its sheet");
    await audit(me, "create_agent", id, { name: got.spec.name, via: "new_agent_sheet", ...(linked ? { runs_on: "claude" } : {}) });
    const misses: string[] = [];
    const miss = (what: string, e: unknown) => misses.push(`${what} wasn’t set: ${e instanceof Error ? e.message : String(e)}`);
    if (f.role) { const { error } = await db().from("agents").update({ role: f.role }).eq("id", id); if (error) miss("Its role", error.message); }
    if (linked) {
      try {
        await markLinked(id);
        // its trigger and key, when typed on the New agent sheet: sealed the same way as on its sheet (routineSave)
        if (f.runsOn.on === "claude" && f.runsOn.routine) { await saveRoutine(id, f.runsOn.routine.routine, f.runsOn.routine.token); await audit(me, "routine_save", id); }
      } catch (e) { miss("Its Claude routine", e); }
    }
    let where: string | null = null;
    if (f.place) {
      try {
        const r = await withActor(me.email, () => placeAgent(id, f.place!.deptId, { seatId: f.place!.seatId, title: seatTitleFor({ name: f.name, role: f.role }), sub: f.summary.slice(0, 120) }));
        where = `in ${r.words}`;
      } catch (e) { miss("Its seat", e); }
    }
    if (f.budget !== 1) { const r = await setBuiltBudget(id, f.budget); if (!r.ok) misses.push(`Its budget stays $1.00 a day: ${r.text}`); }
    // its start, through the sheet's own actions; off duty, so it takes effect only once it is put on duty
    if (f.start.kind === "schedule") { const r = await setAgentTime(id, { days: f.start.days, time: f.start.time }, true); if (!r.ok) misses.push(`Its schedule wasn’t set: ${r.text}`); }
    if (f.start.kind === "after") { const r = await followAgent(id, f.start.agentId, f.start.passAlong, true); if (!r.ok) misses.push(`It doesn’t run after another agent yet: ${r.text}`); }
    let tried: string | null = null;
    if (tryIt) { const t = await startTry(id, f.name); tried = t.text; }
    revalidatePath("/", "layout");
    return { ok: true, text: createdWords(f.name, where, misses, tried), agentId: id };
  } catch (e) { return fail(e); }
}
