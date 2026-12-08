import "server-only";
// What the goal form shows (goals from connector numbers slice 2, docs/company-mode.md): every number a goal in this
// department can track, grouped by connector, each with today's value as code last saved it. Nothing here calls a
// connector: own numbers carry the value the tool check saved (`seen`), core measures the latest daily goal reading.
// A number counts as the department's when one of its agents is given the tool that reads it (active versions only);
// the rest show under "Show all connectors". The rules for the form itself are in core/goal-form-rules.ts.
import { db } from "@/core/db";
import { agentNames, agentsIn, headOf, loadOrg } from "@/core/org";
import { readSpec } from "@/core/agent-spec";
import { MEASURES, shapesFor, type MeasureShape } from "@/core/goal-rules";
import { numberDefs, numberSources } from "@/core/goal-number-rules";
import { customToolId } from "@/core/custom-mcp-rules";
import { TOOLS } from "@/core/tools/catalog";
import { NEED_SERVER } from "@/core/builtin-number-rules";
import { builtinNumberSources } from "@/core/builtin-numbers";
import { MCP_SERVERS, isMcpId } from "@/core/mcp-rules";
import { listCustomServers, mcpStatuses } from "@/integrations/mcp";
import { getGoal, listGoals, type Goal } from "@/core/goals";
import { getProposal } from "@/core/proposals";
import type { FormGroup, FormMetric, FormStart } from "@/core/goal-form-rules";

/** Tools that work the leads list, so a department that holds one tracks Accounts won. */
const LEAD_TOOLS = ["leads_list", "wholesale_leads_recent", "report_leads", "gmail_draft_lead", "gmail_send_lead"];

export interface GoalForm {
  deptId: string; deptName: string;
  /** The head's name, which sees the goal in every run; null when no agent holds the head seat. */
  head: string | null;
  groups: FormGroup[];
  start: FormStart;
  /** Goals the department has now, for the cap. */
  open: number;
  /** The proposal this form came from, when a head's card opened it. */
  fromProposal: string | null;
}

/** The tools this department's agents hold now (their live versions), in one read. */
async function deptTools(agentIds: readonly string[]): Promise<Set<string>> {
  if (!agentIds.length) return new Set();
  const { data } = await db().from("agent_defs").select("agent_id, spec").in("agent_id", [...agentIds]).eq("active", true).limit(200);
  const out = new Set<string>();
  for (const r of (data ?? []) as { agent_id: string; spec: unknown }[]) for (const t of readSpec(r.spec, r.agent_id).spec.tools) out.add(t);
  return out;
}

/** The latest daily reading of each core measure, from any goal that tracks it. */
async function coreValues(): Promise<Record<string, number>> {
  const keys = MEASURES.map((m) => m.key);
  const { data: goals } = await db().from("goals").select("id, measure").in("measure", keys).limit(100);
  const byGoal = new Map(((goals ?? []) as { id: string; measure: string }[]).map((g) => [g.id, g.measure]));
  if (!byGoal.size) return {};
  const { data } = await db().from("goal_readings").select("goal_id, day, value").in("goal_id", [...byGoal.keys()]).order("day", { ascending: false }).limit(byGoal.size * 3);
  const out: Record<string, number> = {};
  for (const r of (data ?? []) as { goal_id: string; value: number }[]) {
    const m = byGoal.get(r.goal_id);
    if (m && !(m in out)) out[m] = Number(r.value);
  }
  return out;
}

/** The form for a new goal (`goalId` null) or an edit, filled from a head's proposal when `from` names one. Null when the department isn't there. */
export async function goalForm(deptId: string | null, goalId: string | null, from: string | null): Promise<GoalForm | null> {
  const [org, goal] = await Promise.all([loadOrg(), goalId ? getGoal(goalId) : Promise.resolve(null)]);
  if (!org || (goalId && (!goal || goal.state === "dropped"))) return null;
  const dept = org.departments.find((d) => d.id === (goal?.department_id ?? deptId));
  if (!dept) return null;
  const h = headOf(org, dept.id);
  const headId = h?.holder === "agent" ? h.agentId ?? null : null;
  const [tools, servers, statuses, values, open, proposal, names, builtin] = await Promise.all([
    deptTools(agentsIn(org, dept.id)),
    listCustomServers().catch(() => []),
    mcpStatuses().catch(() => ({} as Awaited<ReturnType<typeof mcpStatuses>>)),
    coreValues().catch(() => ({} as Record<string, number>)),
    listGoals([dept.id]),
    from ? getProposal(from).catch(() => null) : Promise.resolve(null),
    headId ? agentNames([headId]).catch(() => ({} as Record<string, string>)) : Promise.resolve({} as Record<string, string>),
    builtinNumberSources().catch(() => []),
  ]);
  // the connectors this department's agents read, from each held tool's needs
  const needs = new Set([...tools].flatMap((t) => ((TOOLS[t]?.needs ?? []) as readonly string[]).map((n) => NEED_SERVER[n] as string | undefined).filter((x): x is string => !!x)));

  const groups: FormGroup[] = [];
  // own numbers, by server: scoped when an agent here holds the tool
  const sources = numberSources(servers);
  const defs = new Map(numberDefs(sources).map((d) => [d.key, d]));
  for (const c of servers) {
    const rows: FormMetric[] = sources.filter((s) => s.serverId === c.id).map((s) => {
      const d = defs.get(s.key)!;
      return { key: s.key, label: d.label, sub: s.toolLabel, unit: d.unit, shape: d.shape, shapes: shapesFor(d), value: s.value ?? null, scoped: tools.has(customToolId(c.id, s.tool)) };
    });
    if (rows.length) groups.push({ id: c.id, name: c.name, note: "a server you added", mark: { custom: c.name, url: c.url }, rows });
  }
  // numbers from built-in connectors' tools (slice 3), by connector: scoped when an agent here holds the tool
  const bdefs = new Map(numberDefs(builtin).map((d) => [d.key, d]));
  for (const s of builtin) {
    if (!statuses[s.serverId]?.connected) continue;
    const d = bdefs.get(s.key)!;
    let g = groups.find((x) => x.id === s.serverId);
    if (!g) groups.push(g = { id: s.serverId, name: s.server, note: "", mark: { server: s.serverId }, rows: [] });
    g.rows.push({ key: s.key, label: d.label, sub: s.toolLabel, unit: d.unit, shape: d.shape, shapes: shapesFor(d), value: s.value ?? null, scoped: tools.has(s.tool) });
  }
  // core measures, by the connector they read; only connected ones, scoped when an agent here reads that connector
  for (const m of MEASURES.filter((x) => x.available)) {
    const src = m.source ?? null;
    if (src && !statuses[src]?.connected) continue;
    const id = src ?? "leads";
    let g = groups.find((x) => x.id === id);
    if (!g) groups.push(g = { id, name: src && isMcpId(src) ? MCP_SERVERS[src].name : "Leads list", note: "", mark: src ? { server: src } : null, rows: [] });
    g.rows.push({ key: m.key, label: m.label, sub: "Built in", unit: m.unit, shape: m.shape, shapes: shapesFor(m), value: values[m.key] ?? null, scoped: src ? needs.has(src) : LEAD_TOOLS.some((t) => tools.has(t)) });
  }

  // a goal on a number its tool no longer lists keeps it as a row, so an edit doesn't lose it
  const m = goal?.metric;
  if (goal?.measure && m && !groups.some((g) => g.rows.some((r) => r.key === goal.measure))) {
    const row: FormMetric = { key: goal.measure, label: m.label, sub: `${m.toolLabel} · not in its reply now`, unit: m.unit, shape: m.shape, shapes: shapesFor(m), value: null, scoped: true };
    const g = groups.find((x) => x.id === m.serverId);
    if (g) g.rows.push(row); else groups.push({ id: m.serverId, name: m.server, note: "a server you added", mark: null, rows: [row] });
  }

  return { deptId: dept.id, deptName: dept.name, head: headId ? names[headId] ?? null : null, groups, start: startOf(goal, proposal, dept.id), open: open?.length ?? 0, fromProposal: proposal && startFromProposal(proposal, dept.id, goal) ? proposal.id : null };
}

type Prop = NonNullable<Awaited<ReturnType<typeof getProposal>>>;
/** A head's pending goal proposal for this department, new or a change, as the form's start. */
function startFromProposal(pr: Prop, deptId: string, goal: Goal | null): FormStart | null {
  const p = pr.payload;
  if (pr.state !== "pending" || p.kind !== "goal" || (p.deptId ?? pr.department_id) !== deptId) return null;
  // a new goal opens the new-goal form; a change opens the edit form of the goal it changes
  if (!(p.change === "new" ? !goal : p.change === "change" && !!goal && p.goalId === goal.id)) return null;
  const n = p.target == null ? null : Number(String(p.target).replace(/[$,\s]/g, ""));
  return { measure: p.measure && p.measure !== "none" ? p.measure : null, shape: null, target: n != null && Number.isFinite(n) ? n : null, dueOn: p.dueOn ?? null, title: p.title ?? null };
}

function startOf(goal: Goal | null, pr: Prop | null, deptId: string): FormStart {
  const base: FormStart = goal
    ? { measure: goal.measure, shape: goal.shape ?? null, target: goal.target, dueOn: goal.due_on, title: goal.title }
    : { measure: null, shape: null, target: null, dueOn: null, title: null };
  const p = pr ? startFromProposal(pr, deptId, goal) : null;
  if (!p) return base;
  // a change keeps what it doesn't name
  return { measure: p.measure ?? base.measure, shape: p.measure && p.measure !== base.measure ? null : base.shape, target: p.target ?? base.target, dueOn: p.dueOn ?? base.dueOn, title: p.title ?? base.title };
}

export type { MeasureShape };
