import "server-only";
// Hire, train and retire (docs/lifecycle.md, slice 1): reading and moving an agent's stage. The rules are pure, in
// core/lifecycle-rules.ts. Only owner-only server actions move a stage up (dashboard/actions.ts graduateAgent,
// skipTraining, and setEnabled / startFirstJob putting a new hire on duty); the gateway's cap breach moves one down.
// Before the migration every read here is null and every move is a no-op, so nothing breaks.
import { db } from "@/core/db";
import { demote } from "@/core/trust";
import { breachStage, onDutyStage, readStage, streak, turnedDownOf, verdictsOf, type Stage, type Streak } from "@/core/lifecycle-rules";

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
  const { data } = await db().from("trust_levels").select("tool").eq("agent_id", agentId).neq("level", "draft");
  for (const r of data ?? []) await demote(agentId, String(r.tool), why.slice(0, 300), by).catch(() => false);
  return true;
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
