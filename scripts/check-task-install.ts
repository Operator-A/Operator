// Installing a task (core/task-install-rules.ts, core/pack-install.ts installTask, docs/tasks.md, task-first
// onboarding slice 2). Run: npm run check:task-install. Pure: no database, no network.
// Picking a task creates its department when the business doesn't have it (the department and an open head seat
// only), then a seat for the task under the head, or an open seat there that fits; the agent goes in off duty with
// nothing granted, under its pack's fixed id when it names one. A task picked twice, a fixed id taken, a task coming
// soon or a full chart is refused with a reason. All or nothing; the owner only, audited.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { taskPlan } from "../core/task-install-rules";
import { seatPlan } from "../core/pack-install-rules";
import { AGENT_PACKS } from "../core/packs";
import { DEPT_SHELLS, TASKS, taskById } from "../core/tasks";
import { MAX_DEPARTMENTS, MAX_SEATS, type Org } from "../core/org-rules";

let n = 0;
const ok = (v: unknown, msg: string) => { assert.ok(v, msg); n++; };
const eq = <T>(a: T, b: T, msg: string) => { assert.deepEqual(a, b, msg); n++; };
const throws = (f: () => unknown, re: RegExp, msg: string) => { assert.throws(f, re, msg); n++; };
const ids = () => { let i = 0; return () => `00000000-0000-4000-8000-${String(++i).padStart(12, "0")}`; };
const company = { id: "c0", departmentId: null, parentId: null, title: "Owner", sub: "", holder: "owner" as const, agentId: null, sort: 0 };
const blank: Org = { departments: [], seats: [company] };
const none = new Set<string>();
const plan = (taskId: string, org: Org = blank, agents = none, packs = none) => taskPlan(taskById(taskId)!, DEPT_SHELLS, AGENT_PACKS, org, agents, packs, ids());

// ---- a business with nothing: the department and its head seat are made, the agent gets a seat under the head
{
  const p = plan("orders-recap");
  eq(p.newDept, { id: "orders_stock", name: "Orders and stock", sort: 1 }, "the shell's department, id from its key");
  eq(p.newSeats.map((s) => [s.title, s.parent_id === null ? "top" : s.parent_id === p.newSeats[0].id ? "under head" : "?"]), [["Head of orders and stock", "top"], ["Orders recap", "under head"]], "an open head seat, then the task's seat under it");
  ok(p.newSeats.every((s) => s.holder === "open" && s.agent_id === null), "every new seat starts open (the agent is seated after it is written)");
  eq(p.seat.id, p.newSeats[1].id, "the agent sits in the task's seat, not the head (a head is offered at two agents)");
  eq(p.newSeats[1].sub, taskById("orders-recap")!.back, "the seat's line says what comes back");
  eq(p.pack.id, "orders-clerk", "the task's pack");
  const s = seatPlan(p.pack, p.seat, none, []);
  eq([s.agent.enabled, s.grants, s.playbook?.status], [false, [], "proposed"], "the agent lands off duty, nothing granted, playbook proposed");
}

// ---- a business that has the department (by key or by name): no new department, a new seat under its head
const withMoney: Org = {
  departments: [{ id: "money", name: "Money", sort: 3, monthlyBudgetUsd: null, maxEmailsPerDay: null, leadChecksDrafts: false }],
  seats: [company, { id: "h1", departmentId: "money", parentId: null, title: "Head of money", sub: "", holder: "open", agentId: null, sort: 0 },
    { id: "s1", departmentId: "money", parentId: "h1", title: "Analyst", sub: "", holder: "agent", agentId: "b_someone", sort: 1 }],
};
{
  const p = plan("cash-runway", withMoney, new Set(["b_someone"]));
  eq([p.newDept, p.deptId], [null, "money"], "the department there is used");
  eq(p.newSeats.map((s) => [s.parent_id, s.sort]), [["h1", 2]], "one new seat under its head, after the seats there");
  const renamed: Org = { ...withMoney, departments: [{ ...withMoney.departments[0], id: "finance_dept", name: "money" }], seats: withMoney.seats.map((s) => ({ ...s, departmentId: s.departmentId && "finance_dept" })) };
  eq(plan("cash-runway", renamed).deptId, "finance_dept", "a department with the shell's name counts, whatever its id");
  const fits: Org = { ...withMoney, seats: [...withMoney.seats, { id: "s2", departmentId: "money", parentId: "h1", title: "Bookkeeping", sub: "", holder: "open", agentId: null, sort: 2 }] };
  const b = plan("bank-transactions", fits);
  eq([b.newSeats, b.seat.id], [[], "s2"], "an open seat there that fits the pack is filled instead of adding one");
  const headOnly: Org = { ...withMoney, seats: [company, { ...withMoney.seats[1], title: "Head of bookkeeping" }] };
  eq(plan("bank-transactions", headOnly).newSeats.length, 1, "an open head seat is never taken, even when its title fits");
}

// ---- a different department of the same id: the new one gets a number
{
  const clash: Org = { departments: [{ id: "growth", name: "Expansion", sort: 1, monthlyBudgetUsd: null, maxEmailsPerDay: null, leadChecksDrafts: false }], seats: [company, { id: "h", departmentId: "growth", parentId: null, title: "Head", sub: "", holder: "open", agentId: null, sort: 0 }] };
  eq(plan("business-leads", clash).deptId, "growth", "a department with the shell's key counts as the shell's");
}

// ---- fixed agent ids
{
  const p = plan("bank-transactions");
  eq(seatPlan(p.pack, p.seat, none, []).agentId, "bookkeeper", "the bookkeeper goes in under the id the gateway allows");
  eq(seatPlan(plan("email-campaign").pack, plan("email-campaign").seat, none, []).agentId, "campaign_writer", "the campaign writer too");
  eq(seatPlan(plan("business-leads").pack, plan("business-leads").seat, none, []).agentId, "wholesale_hunter", "and the lead finder");
  throws(() => plan("bank-transactions", blank, new Set(["bookkeeper"])), /already have an agent with the id bookkeeper/, "refused when that id is taken");
  ok(plan("orders-recap", blank, new Set(["bookkeeper"])), "another task isn't held up by it");
}

// ---- refusals
eq(plan("sell-out-warning").pack.id, "stock-watcher", "the sell-out warning is live and installs its pack (slice 4)");
throws(() => plan("customer-emails"), /coming soon/, "a task with no department yet");
throws(() => plan("orders-recap", blank, none, new Set(["orders-clerk"])), /already have Orders clerk/, "a task picked twice");
{
  const full: Org = { departments: Array.from({ length: MAX_DEPARTMENTS }, (_, i) => ({ id: `d${i}`, name: `D${i}`, sort: i, monthlyBudgetUsd: null, maxEmailsPerDay: null, leadChecksDrafts: false })), seats: [company] };
  throws(() => plan("orders-recap", full), new RegExp(`${MAX_DEPARTMENTS} departments`), "a chart with no room for a department");
  const seats: Org = { ...withMoney, seats: [...withMoney.seats, ...Array.from({ length: MAX_SEATS - withMoney.seats.length }, (_, i) => ({ ...withMoney.seats[2], id: `x${i}`, agentId: `b_${i}` }))] };
  throws(() => plan("cash-runway", seats), new RegExp(`${MAX_SEATS} seats`), "or for a seat");
  const noHead: Org = { ...withMoney, seats: [company] };
  throws(() => plan("cash-runway", noHead), /no head seat/, "a department with no head seat");
}

// ---- every task that can be picked plans in an empty business
for (const t of TASKS.filter((x) => x.pack)) ok(plan(t.id).seat, `${t.id} plans`);

// ---- the wiring: all or nothing, the owner only, audited
const inst = readFileSync("core/pack-install.ts", "utf8");
ok(/export async function installTask[\s\S]*?taskPlan\(task, DEPT_SHELLS, AGENT_PACKS, live\.chart/.test(inst), "installTask plans from the business as it is");
ok(/catch \(e\) \{\s*await undo\(\);/.test(inst), "a failed department or seat write takes back what it made");
ok(/fillSeat\(plan\.pack, plan\.seat, live, \[\], undefined, by, undo\)/.test(inst), "the agent goes in with nothing granted, and a failure there undoes the department and seats too");
ok(/await rollBack\(\[\], \[plan\.agentId\]\);\s*await undo\(\);/.test(inst), "agent rows first, then the seats and department");
const acts = readFileSync("dashboard/packActions.ts", "utf8");
ok(/export async function pickTask[\s\S]{0,200}await asRole\("owner"\)/.test(acts), "pickTask: the owner only");
ok(/export async function pickTask[\s\S]*?await audit\(me, "install_task"/.test(acts), "pickTask: audited");
ok(!/enabled: true|on: true|status: "approved"/.test(readFileSync("core/task-install-rules.ts", "utf8")), "nothing is switched on or approved");

console.log(`check:task-install ok (${n} checks)`);
