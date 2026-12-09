import "server-only";
// Hire, train and retire (docs/lifecycle.md, slice 1): reading and moving an agent's stage. The rules are pure, in
// core/lifecycle-rules.ts. Only owner-only server actions move a stage up (dashboard/actions.ts graduateAgent,
// skipTraining, and setEnabled / startFirstJob putting a new hire on duty); the gateway's cap breach moves one down.
// Before the migration every read here is null and every move is a no-op, so nothing breaks.
import { db } from "@/core/db";
import { demote } from "@/core/trust";
import { audit } from "@/core/audit";
import { actor } from "@/core/actor";
import { loadCrew } from "@/agents/registry";
import { loadFlow, saveFlowVersion } from "@/core/flow";
import { agentNames, loadOrg, reportsTo, seatOf, unseat } from "@/core/org";
import {
  breachStage, chainsOff, chainsUsing, onDutyStage, planMove, readStage, retiredRows, retireWhy, streak, turnedDownOf, verdictsOf,
  type RetireFacts, type Stage, type Streak,
} from "@/core/lifecycle-rules";

/** The agent's stage and when it last moved, or null before the migration. */
export async function stageOf(agentId: string): Promise<{ stage: Stage; at: string } | null> {
  const { data, error } = await db().from("agents").select("stage, stage_at").eq("id", agentId).maybeSingle();
  if (error || !data) return null;
  const stage = readStage(data.stage);
  return stage ? { stage, at: String(data.stage_at) } : null;
}

/** Moves the agent from one stage to another, only if it is still in `from` (two tabs never both move it). */
export async function moveStage(agentId: string, from: Stage, to: Stage): Promise<boolean> {
  const { data, error } = await db().from("agents").update({ stage: to, stage_at: new Date().toISOString() }).eq("id", agentId).eq("stage", from).select("id");
  if (error) return false;
  return !!data?.length;
}

/** After agents go on duty: each new hire starts its training. Never throws (before the migration it does nothing). */
export async function startTraining(agentIds: readonly string[]): Promise<void> {
  if (!agentIds.length) return;
  const to = onDutyStage("new");
  await Promise.resolve(db().from("agents").update({ stage: to, stage_at: new Date().toISOString() }).in("id", [...agentIds]).eq("stage", "new")).catch(() => null);
}

/**
 * Back to training (down only): from On its own to In training, and every write it has on Allow back to Ask me (whatever
 * waits in an undo window is cancelled), since in training every action asks first. A cap breach does it at once; an
 * approver can too (sendBackToTraining). Returns whether it moved. Never throws on the stage before the migration.
 */
export async function backToTraining(agentId: string, why: string, by = "system"): Promise<boolean> {
  const to = breachStage("own");
  if (!to || !(await moveStage(agentId, "own", to).catch(() => false))) return false;
  await dropAllows(agentId, why, by);
  return true;
}

/** Every write it has on Allow back to Ask me, through the gateway's own demote (which cancels what waits in an undo window). */
async function dropAllows(agentId: string, why: string, by: string): Promise<number> {
  // an Off row (Hand out work, Ask you questions) stays Off: demoting it to draft would read as a level up
  const { data } = await db().from("trust_levels").select("tool").eq("agent_id", agentId).neq("level", "draft").neq("level", "off");
  let n = 0;
  for (const r of data ?? []) if (await demote(agentId, String(r.tool), why.slice(0, 300), by).catch(() => false)) n += 1;
  return n;
}

// ---- Retire and rehire (slice 2). Owner only (dashboard/actions.ts retireAgent, rehireAgent), or a head's retire
// proposal the owner said yes to (core/proposals.ts). Nothing is deleted.

/** What retiring would do, read fresh for the confirm: its seat, the chains it turns off, its waiting drafts, its Allows. */
export async function retireFacts(agentId: string): Promise<RetireFacts> {
  const [names, org, flow, drafts, allows, row] = await Promise.all([
    agentNames([agentId]),
    loadOrg().catch(() => null),
    loadCrew().then(loadFlow),
    db().from("approvals").select("title").eq("agent_id", agentId).eq("status", "pending").order("created_at", { ascending: false }).limit(50),
    // writes on Allow only: the Can do rows that aren't gateway actions (Hand out work, Ask you questions) aren't counted
    db().from("trust_levels").select("tool", { count: "exact", head: true }).eq("agent_id", agentId).neq("level", "draft").neq("level", "off").not("tool", "in", "(hand_out_work,ask_owner)"),
    db().from("agents").select("enabled").eq("id", agentId).maybeSingle(),
  ]);
  if (drafts.error) throw new Error(drafts.error.message);
  const seat = org ? seatOf(org, agentId) : null;
  const boss = org && seat ? reportsTo(org, seat) : null;
  const bossName = boss ? (boss.holder === "agent" && boss.agentId ? (await agentNames([boss.agentId]))[boss.agentId] : boss.holder === "owner" ? "you" : boss.title) : null;
  return {
    name: names[agentId] ?? agentId,
    seat: org && seat ? { title: seat.title, dept: org.departments.find((d) => d.id === seat.departmentId)?.name ?? "the company", boss: bossName } : null,
    chains: chainsUsing(flow.flow.chains, agentId).map((c) => c.name),
    drafts: (drafts.data ?? []).map((d) => String(d.title ?? "A draft").slice(0, 80)),
    allow: allows.count ?? 0,
    onDuty: !!row.data?.enabled,
  };
}

/**
 * Retires an agent: off duty, stage Retired, its seat opens, chains with a step it runs turn off, its drafts waiting on an
 * approver expire (reason "retired"), every Allow goes back to Ask me. Writes its own audit row (the department's Retired
 * list reads it), as the member doing it. Returns the words for the owner.
 */
export async function retireNow(agentId: string, whyIn: unknown, by = actor()): Promise<string> {
  const [st, facts, org] = await Promise.all([stageOf(agentId), retireFacts(agentId), loadOrg().catch(() => null)]);
  const plan = planMove("retire", st?.stage ?? null, 0, facts.name);
  if ("problem" in plan) throw new Error(plan.problem);
  const why = retireWhy(whyIn);
  const seat = org ? seatOf(org, agentId) : null;
  // off duty first: from here nothing starts a run of it
  const off = await db().from("agents").update({ enabled: false }).eq("id", agentId);
  if (off.error) throw new Error(off.error.message);
  if (!(await moveStage(agentId, st!.stage, plan.to))) throw new Error(`${facts.name} changed just now. Open its page again.`);
  await unseat(agentId);
  const crew = await loadCrew();
  const flow = await loadFlow(crew);
  const using = chainsUsing(flow.flow.chains, agentId);
  if (using.length) await saveFlowVersion({ chains: chainsOff(flow.flow.chains, using.map((c) => c.key)) }, `${facts.name} retired: ${using.map((c) => c.name).join(", ")} off`.slice(0, 300), by, flow.version);
  const now = new Date().toISOString();
  const gone = await db().from("approvals").update({ status: "expired", decided_at: now, reject_reason: "retired" }).eq("agent_id", agentId).eq("status", "pending").select("action_id");
  const ids = (gone.data ?? []).map((a) => a.action_id as string).filter(Boolean);
  if (ids.length) await db().from("agent_actions").update({ status: "expired", reason: "retired", decided_at: now }).in("id", ids).eq("status", "proposed");
  const allow = await dropAllows(agentId, `${facts.name} was retired.`, by);
  await audit({ email: by }, "retire_agent", agentId, {
    dept: seat?.departmentId ?? null, seat: seat?.title ?? null, why: why || null, chains: using.map((c) => c.key), drafts: ids.length, allow,
  });
  const parts = [seat ? "its seat is open" : "", using.length ? `${using.length} chain${using.length === 1 ? "" : "s"} off` : "", ids.length ? `${ids.length} draft${ids.length === 1 ? "" : "s"} dropped` : ""].filter(Boolean);
  return `${facts.name} is retired${parts.length ? `: ${parts.join(", ")}` : ""}. Nothing was deleted.`;
}

/** Rehire: back to New hire, still off duty, so it needs a try and Put on duty (which starts its training again). */
export async function rehireNow(agentId: string): Promise<string> {
  const [st, names] = await Promise.all([stageOf(agentId), agentNames([agentId])]);
  const name = names[agentId] ?? agentId;
  const plan = planMove("rehire", st?.stage ?? null, 0, name);
  if ("problem" in plan) throw new Error(plan.problem);
  if (!(await moveStage(agentId, "retired", plan.to))) throw new Error(`${name} changed just now. Open its page again.`);
  return `${name} is back as a new hire, off duty. Try it, then put it on duty.`;
}

/** The department's retired agents, newest first: from the retire audit rows that name it, only agents still retired. */
export async function retiredIn(deptId: string): Promise<{ id: string; name: string; at: string; why: string }[]> {
  const { data, error } = await db().from("audit_log").select("at, target, detail").eq("action", "retire_agent").eq("detail->>dept", deptId).order("at", { ascending: false }).limit(100);
  if (error || !data?.length) return [];
  const ids = [...new Set(data.map((r) => String(r.target)))];
  const { data: rows } = await db().from("agents").select("id, stage").in("id", ids);
  const still = new Set((rows ?? []).filter((r) => r.stage === "retired").map((r) => r.id as string));
  const list = retiredRows(data, still);
  const names = await agentNames(list.map((r) => r.id));
  return list.map((r) => ({ ...r, name: names[r.id] ?? r.id }));
}

/**
 * Its training count, read fresh (graduateAgent checks it again on the server): its runs since training began (at
 * most the newest 200), the owner's ratings on them, and their turned-down drafts.
 */
export async function trainingOf(agentId: string, since: string): Promise<Streak> {
  const [runs, rated, down] = await Promise.all([
    db().from("agent_runs").select("id, started_at, trigger, status").eq("agent_id", agentId).gte("started_at", since).order("started_at", { ascending: false }).limit(200),
    db().from("reactions").select("run_id, verdict").eq("agent_id", agentId).is("item_id", null).gte("created_at", since).limit(1000),
    db().from("approvals").select("agent_actions(run_id)").eq("agent_id", agentId).eq("status", "rejected").gte("decided_at", since).limit(1000),
  ]);
  if (runs.error) throw new Error(runs.error.message);
  return streak(
    (runs.data ?? []).map((r) => ({ id: String(r.id), at: String(r.started_at), trigger: String(r.trigger), status: String(r.status) })),
    verdictsOf(rated.error ? [] : rated.data ?? []),
    turnedDownOf(down.error ? [] : (down.data ?? []) as unknown as { agent_actions: { run_id: string | null } | null }[]),
    since,
  );
}

/**
 * Each agent's stage and, in training, its count (slice 3, for OPERATOR's MCP; read only). Null when the stage column
 * can't be read (the migration isn't applied). One read for the stages, then one count per agent in training.
 */
export async function stagesFor(ids: readonly string[]): Promise<Record<string, { stage: Stage; good: number | null }> | null> {
  if (!ids.length) return {};
  const { data, error } = await db().from("agents").select("id, stage, stage_at").in("id", [...ids]);
  if (error) return null;
  const out: Record<string, { stage: Stage; good: number | null }> = {};
  await Promise.all((data ?? []).map(async (r) => {
    const stage = readStage(r.stage);
    if (!stage) return;
    const good = stage === "training" ? (await trainingOf(String(r.id), String(r.stage_at)).catch(() => null))?.good ?? null : null;
    out[String(r.id)] = { stage, good };
  }));
  return out;
}
