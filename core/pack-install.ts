import "server-only";
// Installing a pack into a business that already runs (docs/packs.md, packs slice 3). The rows are worked out in
// core/pack-install-rules.ts; this reads what's there, writes them in order and takes them back out if a write
// fails, so a half-installed department is never left behind. Everything starts switched off: agents off duty,
// playbooks proposed, chains off, no action granted unless the owner turned it on on the confirm sheet.
import { db } from "@/core/db";
import { loadCrew } from "@/agents/registry";
import { loadFlow, saveFlowVersion, type Flow } from "@/core/flow";
import { loadOrg, setHolder } from "@/core/org";
import { seatFlow, seatPlan, type LiveOrg} from "@/core/pack-install-rules";
import { keepCommunityCopy, orgPackById } from "@/core/org-packs";
import { installPackSkills } from "@/core/skills";
import type { InstallRows } from "@/core/install-rules";
import { readTag} from "@/core/pack-update-rules";
import type { AgentPack} from "@/core/pack-rules";
import { randomUUID } from "node:crypto";
import { AGENT_PACKS, packById } from "@/core/packs";
import { DEPT_SHELLS, taskById } from "@/core/tasks";
import { taskPlan } from "@/core/task-install-rules";

const noOverview = (rows: Record<string, unknown>[]) => rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "overview" && k !== "pack")));

/** Agent columns newer than some databases: pack (20270115090000_agent_pack.sql) and score (20270128090000_agent_score.sql). */
const NEWER_AGENT_COLS = ["pack", "score"] as const;

async function insert(table: keyof InstallRows, rows: Record<string, unknown>[]) {
  let { error } = await db().from(table).insert(rows);
  // before those migrations: leave out each column the database names as missing, in whatever order it names them
  let left = rows;
  for (let tries = 0; error && table === "agents" && tries < NEWER_AGENT_COLS.length; tries++) {
    const col = NEWER_AGENT_COLS.find((c) => error!.message.includes(c) && left.some((r) => c in r));
    if (!col) break;
    left = left.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== col)));
    ({ error } = await db().from(table).insert(left));
  }
  if (error && table === "departments" && /overview|pack/.test(error.message)) ({ error } = await db().from(table).insert(noOverview(rows)));
  if (error) throw new Error(error.message);
}

/** What's in the business now, as the plan needs it. */
async function liveOrg(): Promise<{ org: LiveOrg; chart: NonNullable<Awaited<ReturnType<typeof loadOrg>>>; flow: Flow; flowVersion: number }> {
  const [o, a, crew] = await Promise.all([loadOrg(), db().from("agents").select("id"), loadCrew()]);
  if (!o) throw new Error("The org chart tables aren’t up to date.");
  if (a.error) throw new Error(a.error.message);
  const f = await loadFlow(crew);
  return {
    org: {
      deptIds: o.departments.map((d) => d.id), deptNames: o.departments.map((d) => d.name),
      agentIds: (a.data ?? []).map((r) => String(r.id)), chainKeys: f.flow.chains.map((c) => c.key),
      seats: o.seats.length, topSort: Math.max(0, ...o.departments.map((d) => d.sort)),
    },
    chart: o, flow: f.flow, flowVersion: f.version,
  };
}

/** Takes back out what an install wrote, newest first. Best effort: the error that stopped it is what's shown. */
async function rollBack(depts: string[], agents: string[]) {
  const steps: [string, string, string[]][] = [
    ["goals", "department_id", depts], ["seats", "department_id", depts], ["agent_playbooks", "agent_id", agents],
    ["agent_defs", "agent_id", agents], ["agents", "id", agents], ["departments", "id", depts],
  ];
  for (const [t, col, ids] of steps) if (ids.length) await db().from(t).delete().in(col, ids).then(() => undefined, () => undefined);
}

/**
 * The agent into the seat, the playbook and schedule with it; on a failed write, `undo` takes back what the caller
 * made first (a task's department and seats), after the agent's own rows.
 */
async function fillSeat(pack: AgentPack, seat: { id: string; holder: string; title: string; sub: string }, live: Awaited<ReturnType<typeof liveOrg>>, grants: readonly string[], name: string | undefined, by: string, undo: () => Promise<void>): Promise<{ agentId: string; name: string }> {
  const plan = seatPlan(pack, seat, new Set(live.org.agentIds), grants, name);
  const sched = seatFlow(live.flow, plan.agentId, String(plan.agent.name), plan.starts);
  if (sched && "refuse" in sched) { await undo(); throw new Error(sched.refuse); }
  try {
    await insert("agents", [plan.agent]);
    await insert("agent_defs", [plan.def]);
    if (plan.playbook) await insert("agent_playbooks", [plan.playbook]);
    await setHolder(seat.id, "agent", plan.agentId);
    if (sched) await saveFlowVersion(sched.flow, `${plan.agent.name}: from the ${pack.id} pack`, by, live.flowVersion);
  } catch (e) {
    await db().from("seats").update({ holder: "open", agent_id: null }).eq("agent_id", plan.agentId).then(() => undefined, () => undefined);
    await rollBack([], [plan.agentId]);
    await undo();
    throw new Error(`The ${pack.name} pack wasn’t installed, and nothing it added was kept: ${e instanceof Error ? e.message : String(e)}`);
  }
  await keepCommunityCopy(pack, by).catch(() => undefined);
  // the skills it brings (skills slice 3): words in the library, on for this agent; never a tool or action, never failing the install
  if (pack.skills?.length) {
    const own = packById(pack.id, "agent") ? null : await orgPackById(pack.id, "agent").catch(() => null);
    const source = packById(pack.id, "agent") ? "builtin" : own && own.source !== "community" ? "own" : "community";
    await installPackSkills(pack.skills, plan.agentId, { source, packId: pack.id, author: pack.author }, by).catch(() => 0);
  }
  return { agentId: plan.agentId, name: String(plan.agent.name) };
}

/**
 * A task from the task list (docs/tasks.md, task-first onboarding slice 2): its department if the business doesn't
 * have it (the department and an open head seat only), a seat for the task, then its one agent, off duty with its
 * playbook proposed, no action granted, its schedule as a chain that starts off. All or nothing. The caller has
 * checked the member is the owner.
 */
export async function installTask(taskId: string, by: string): Promise<{ agentId: string; name: string; deptId: string; deptName: string; newDept: boolean }> {
  const task = taskById(taskId);
  if (!task) throw new Error("There’s no such task.");
  const [live, tags] = await Promise.all([liveOrg(), db().from("agents").select("pack")]);
  // before the agents.pack migration there are no tags: a task picked twice is then refused only by its fixed id
  const packsHere = new Set((tags.error ? [] : tags.data ?? []).map((r) => readTag((r as { pack?: unknown }).pack)?.id).filter((x): x is string => !!x));
  const plan = taskPlan(task, DEPT_SHELLS, AGENT_PACKS, live.chart, new Set(live.org.agentIds), packsHere, randomUUID);
  const seatIds = plan.newSeats.map((s) => s.id);
  const undo = async () => {
    // the task's seat before the head it sits under
    for (const id of [...seatIds].reverse()) await db().from("seats").delete().eq("id", id).then(() => undefined, () => undefined);
    if (plan.newDept) await db().from("departments").delete().eq("id", plan.newDept.id).then(() => undefined, () => undefined);
  };
  try {
    if (plan.newDept) await insert("departments", [plan.newDept]);
    for (const s of plan.newSeats) await insert("seats", [s]);
  } catch (e) {
    await undo();
    throw new Error(`“${task.title}” wasn’t set up, and nothing was kept: ${e instanceof Error ? e.message : String(e)}`);
  }
  const r = await fillSeat(plan.pack, plan.seat, live, [], undefined, by, undo);
  return { ...r, deptId: plan.deptId, deptName: plan.deptName, newDept: !!plan.newDept };
}
