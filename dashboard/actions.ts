"use server";
// Control Room actions. Each one checks the signed-in member's role first (asRole, docs/tenancy.md). Anything that can spend money
// or wake an agent also needs DASHBOARD_CONTROLS=on; stopping things never does.
import { linkedOnDutyProblem, onDutyProblem } from "@/core/on-duty-rules";
import { zoneLabel } from "@/core/time";
import { audit } from "@/core/audit";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { withActor } from "@/core/actor";
import { after } from "next/server";
import { jobOf, loadCrew } from "@/agents/registry";
import { db } from "@/core/db";
import { withRun } from "@/core/runs";
import { discardLesson, forgetMemory} from "@/core/memory";
import { keepLessonFor} from "@/core/lessons";
import { saveReaction } from "@/core/reactions";
import { applyApproved, cancelScheduled, decide, decideWithTrust, loadCaps, retry } from "@/core/gateway";
import { acceptOffer, declineOffer, demote, levelOf, setLevel } from "@/core/trust";
import { backToTraining, moveStage, rehireNow, retireNow, stageOf, startTraining, trainingOf } from "@/core/lifecycle";
import { planMove} from "@/core/lifecycle-rules";
import { LEVEL_WORDS, USE_WORDS, isOwnerUse, isRejectKind, type OwnerUse } from "@/core/trust-rules";
import { planUse } from "@/core/tool-use-rules";
import { rowDefs } from "./connection-page";
import { CONN_BY_ID, isConnId } from "./connections";
import { TOOLS as WRITE_TOOLS, type ToolName } from "@/core/gateway/policy";
import { CAPS, capChange, fmtCap, type CapKey } from "@/core/gateway/policy";
import { env } from "@/core/env";
import { MAX_FOLD, likeIds, type LikeRow } from "./inbox-rules";
import { approvalDecided, continueChain} from "@/core/chain";
import { decideOk } from "@/core/chain-ok";
import { orgId, withOrg } from "@/core/tenancy";
import { flowLooser, flowProblems, loadFlow, saveFlowVersion, withAgentTime, type AgentTime, type Chain} from "@/core/flow";
import { ANNOTATE } from "@/core/gateway";
import { LOST_MS, QUICK_LIVE_MS} from "@/core/long-run-rules";
import { BUDGET_CEILING, NO_MODEL_KEYS, activateSpecVersion, versionStarts, draftOf, listSpecVersions, loadSpec, modelReady, readSpec, saveSpecVersion, specLooser, type AgentSpec } from "@/core/agent-spec";
import { MODEL_LIST, modelDef } from "@/integrations/models";
import { chainInFlow } from "@/core/chain-save";
import { dropChainDraft, getChainDraft } from "@/core/chain-drafts";
import { draftStale } from "@/core/chain-draft-rules";
import { hostedExtras, modelKeysReady, routineState, shopifyScopeProblem } from "@/integrations/mcp";
import { markLinked, moveIntoOperator as moveAgentIntoOperator, runsOn } from "@/core/claude-agents";
import { readRunsOn, switchConfirm, switchKind } from "./runs-on-rules";
import { TOOLS as CATALOG } from "@/core/tools/catalog";
import { agentNames } from "@/core/org";
import { atLeast } from "@/core/roles";
import { isKeepWhere, keepNeedsOwner, lessonEvidence, type Rated } from "@/core/learning-rules";
import { customMenu, hostedMenu } from "@/core/tools/custom";
import { isAddedToolId, isExtraServer } from "@/core/hosted-tool-rules";
import { approvePlaybook, holdAfterRejection, listPlaybooks, pendingPlaybook } from "@/core/playbook";
import { tryOnce, tryTarget } from "@/core/agent-try";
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

/** The org switch back on (Settings > Schedule): saved job schedules start on their own again (docs/job-maps.md). */
export async function turnOrgBackOn(): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!controlsOn()) return { ok: false, text: CONTROLS_OFF };
  try {
    await setOrg(true, me.email);
    revalidatePath("/", "layout");
    await audit(me, "turn_org_back_on");
    return { ok: true, text: "Your business is on. Scheduled jobs start at their next time." };
  } catch (e) { return fail(e); }
}

export async function turnOffOrg(): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try {
    // the dispatcher reads the switch before every scheduled start, so nothing starts on its own from now on; job steps'
    // doers stay as they are, so a job started by hand still runs (jobs slice 2 part 3: the old agents are hidden)
    await setOrg(false, me.email);
    revalidatePath("/", "layout");
    await audit(me, "turn_off_org");
    return { ok: true, text: "Your business is off. Nothing starts on its own." };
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

// ---- Chains (chains slice 1, card 430): one chain saved from where it lives (a department's Chains tab, Settings >
// Schedule), merged into the saved flow so two places never overwrite each other's chains.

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

export interface ChainPreviewStep { agent: string; name: string; summary: string; next: string }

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
