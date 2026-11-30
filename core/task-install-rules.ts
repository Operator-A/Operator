// Installing a task (docs/tasks.md, task-first onboarding slice 2, decided 2026-11-30): picking a task creates its
// department if the business doesn't have it (the department and an open head seat only, never a department pack's
// crew), then adds that one agent in a seat of its own. Worked out here with no database, so `npm run
// check:task-install` can test it. The agent itself goes in through seatPlan (core/pack-install-rules.ts): off duty,
// its playbook proposed, no action granted, and under the fixed id the gateway allows when its pack names one.
import type { AgentPack } from "@/core/pack-rules";
import { seatFits } from "@/core/pack-install-rules";
import { MAX_DEPARTMENTS, MAX_SEATS, cleanSub, cleanTitle, deptSlug, headOf, type Org } from "@/core/org-rules";
import type { DeptShell, Task } from "@/core/task-rules";

/** Where the task's agent goes, and what has to be made first. Ids are made here so a rollback knows them. */
export interface TaskPlan {
  pack: AgentPack;
  /** The department's id, new or there already. */
  deptId: string;
  deptName: string;
  /** The department row to insert, when the business doesn't have it yet. */
  newDept: { id: string; name: string; sort: number } | null;
  /** Seats to insert, parents first: the new department's open head seat, then the task's own seat. */
  newSeats: { id: string; department_id: string; parent_id: string | null; title: string; sub: string; holder: "open"; agent_id: null; sort: number }[];
  /** The open seat the agent sits in (one of newSeats, or one already on the chart). */
  seat: { id: string; holder: "open"; title: string; sub: string; departmentId: string };
}

/**
 * The plan for one task in this business. `packsHere` is the pack ids the business's agents came from
 * (agents.pack), so a task picked twice is refused rather than hiring a second copy. Throws with a reason.
 */
export function taskPlan(task: Task, shells: readonly DeptShell[], packs: readonly AgentPack[], org: Org, agentIds: ReadonlySet<string>, packsHere: ReadonlySet<string>, makeId: () => string): TaskPlan {
  if (!task.pack || !task.dept) throw new Error(`“${task.title}” is coming soon: it can’t be picked yet.`);
  const pack = packs.find((p) => p.id === task.pack);
  const shell = shells.find((s) => s.key === task.dept);
  if (!pack || !shell) throw new Error(`“${task.title}” can’t be installed: its agent or department is missing.`);
  if (packsHere.has(pack.id)) throw new Error(`You already have ${pack.agent.name} for “${task.title}”.`);
  const fixed = pack.agent.id;
  if (fixed && agentIds.has(fixed)) throw new Error(`You already have an agent with the id ${fixed}, and only that id can do “${task.title}”.`);

  // the shell's department when the business has one by that id or name; otherwise a new one
  const have = org.departments.find((d) => d.id === shell.key || d.name.toLowerCase() === shell.name.toLowerCase());
  const newSeats: TaskPlan["newSeats"] = [];
  let deptId: string, deptName: string, newDept: TaskPlan["newDept"] = null, headId: string;
  if (have) {
    deptId = have.id; deptName = have.name;
    const head = headOf(org, have.id);
    if (!head) throw new Error(`${have.name} has no head seat to add a seat under.`);
    headId = head.id;
  } else {
    if (org.departments.length >= MAX_DEPARTMENTS) throw new Error(`A chart holds ${MAX_DEPARTMENTS} departments at most.`);
    deptName = cleanTitle(shell.name);
    deptId = shell.key;
    for (let i = 2; org.departments.some((d) => d.id === deptId); i++) deptId = `${deptSlug(shell.key).slice(0, 36)}_${i}`;
    newDept = { id: deptId, name: deptName, sort: Math.max(0, ...org.departments.map((d) => d.sort)) + 1 };
    headId = makeId();
    newSeats.push({ id: headId, department_id: deptId, parent_id: null, title: `Head of ${deptName.toLowerCase()}`.slice(0, 60), sub: "", holder: "open", agent_id: null, sort: 0 });
  }

  // an open seat in the department that fits the pack (not the head: a head is offered at two agents), or a new one under the head
  const open = have ? org.seats.find((s) => s.departmentId === have.id && s.holder === "open" && s.parentId !== null && seatFits(pack, s)) : undefined;
  let seat: TaskPlan["seat"];
  if (open) seat = { id: open.id, holder: "open", title: open.title, sub: open.sub, departmentId: deptId };
  else {
    const id = makeId(), title = cleanTitle(pack.seat.title), sub = cleanSub(task.back);
    const siblings = org.seats.filter((s) => s.parentId === headId).map((s) => s.sort);
    newSeats.push({ id, department_id: deptId, parent_id: headId, title, sub, holder: "open", agent_id: null, sort: Math.max(0, ...siblings) + 1 });
    seat = { id, holder: "open", title, sub, departmentId: deptId };
  }
  if (org.seats.length + newSeats.length > MAX_SEATS) throw new Error(`A chart holds ${MAX_SEATS} seats at most.`);
  return { pack, deptId, deptName, newDept, newSeats, seat };
}
