import "server-only";
// The org chart store (docs/org-chart.md): departments and seats in Supabase. The rules (tree,
// limits, who reports to whom) are in core/org-rules.ts, which the browser can use too.
// Callers check the login and that an agent id is one the Control Room knows.
import { db } from "@/core/db";
import { spendByAgent } from "@/core/usage";
import { localDate, startOf } from "@/core/time";
import { orgTz } from "@/core/tz";
import {
  checkerOf, agentsIn, deptOf,
  type Department, type Holder, type Org, type Seat,
} from "@/core/org-rules";

export * from "@/core/org-rules";

interface DeptRow { id: string; name: string; sort: number; monthly_budget_usd: number | string | null; max_emails_per_day: number | null; lead_checks_drafts: boolean | null }
interface SeatRow { id: string; department_id: string | null; parent_id: string | null; title: string; sub: string; holder: Holder; agent_id: string | null; sort: number }

const toDept = (r: DeptRow): Department => ({ id: r.id, name: r.name, sort: r.sort, monthlyBudgetUsd: r.monthly_budget_usd == null ? null : Number(r.monthly_budget_usd), maxEmailsPerDay: r.max_emails_per_day, leadChecksDrafts: !!r.lead_checks_drafts });
const toSeat = (r: SeatRow): Seat => ({ id: r.id, departmentId: r.department_id, parentId: r.parent_id, title: r.title, sub: r.sub ?? "", holder: r.holder, agentId: r.agent_id, sort: r.sort });

/** The chart. Null when the org chart migration isn't applied yet. */
export async function loadOrg(): Promise<Org | null> {
  const [d, s] = await Promise.all([
    // lead_checks_drafts is slice 4; until that migration is applied the chart loads without it (off)
    db().from("departments").select("id, name, sort, monthly_budget_usd, max_emails_per_day, lead_checks_drafts").order("sort")
      .then((r) => (r.error ? db().from("departments").select("id, name, sort, monthly_budget_usd, max_emails_per_day").order("sort") : r)),
    db().from("seats").select("id, department_id, parent_id, title, sub, holder, agent_id, sort").order("sort"),
  ]);
  if (d.error || s.error) return null;
  return { departments: ((d.data ?? []) as DeptRow[]).map(toDept), seats: ((s.data ?? []) as SeatRow[]).map(toSeat) };
}

/** Takes an agent off the chart: its seat opens. */
export async function unseat(agentId: string) {
  const { error } = await db().from("seats").update({ holder: "open", agent_id: null, updated_at: new Date().toISOString() }).eq("agent_id", agentId);
  if (error) throw new Error(error.message);
}

// ---- Teams (slice 3)

/** Agents that exist (rows in agents), as opposed to planned ones on the chart. */
export async function liveAgentIds(): Promise<Set<string>> {
  const { data, error } = await db().from("agents").select("id");
  if (error) throw new Error(error.message);
  return new Set((data ?? []).map((r) => r.id as string));
}

/** Each agent's name from its active spec, or its id. */
export async function agentNames(agentIds: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = Object.fromEntries(agentIds.map((id) => [id, id]));
  if (!agentIds.length) return out;
  const { data } = await db().from("agent_defs").select("agent_id, spec").in("agent_id", agentIds).eq("active", true);
  for (const r of data ?? []) { const n = (r.spec as { name?: unknown } | null)?.name; if (typeof n === "string" && n.trim()) out[r.agent_id] = n.trim().slice(0, 60); }
  return out;
}

export interface RunStats { runs: number; ok: number; failed: number; skipped: number; costUsd: number; lastError: string | null }

/** How each agent's runs went since a time (tries from the builder and Avery's chat left out). Counted and added up in code. */
export async function runStats(agentIds: string[], since: string): Promise<Record<string, RunStats>> {
  const out: Record<string, RunStats> = Object.fromEntries(agentIds.map((id) => [id, { runs: 0, ok: 0, failed: 0, skipped: 0, costUsd: 0, lastError: null }]));
  if (!agentIds.length) return out;
  const { data, error } = await db().from("agent_runs").select("agent_id, status, cost_usd, error, started_at").in("agent_id", agentIds).gte("started_at", since).not("trigger", "in", "(preview,chat,interview)").order("started_at").limit(2000);
  if (error) throw new Error(error.message);
  const cents: Record<string, number> = {};
  for (const r of data ?? []) {
    const s = out[r.agent_id];
    if (!s) continue;
    s.runs++;
    if (r.status === "ok") s.ok++; else if (r.status === "failed") { s.failed++; s.lastError = (r.error ?? "").slice(0, 200) || "no error recorded"; } else if (r.status === "skipped") s.skipped++;
    cents[r.agent_id] = (cents[r.agent_id] ?? 0) + Math.round(Number(r.cost_usd) * 100);
  }
  for (const id of agentIds) out[id].costUsd = (cents[id] ?? 0) / 100;
  return out;
}

/** The latest finished saved output of each agent (core/runner.ts writes agent_outputs). Words are the agent's, so untrusted. */
export async function latestOutputs(agentIds: string[]): Promise<Record<string, { name: string; summary: string; numbers: { label: string; value: number }[]; at: string }>> {
  if (!agentIds.length) return {};
  const { data, error } = await db().from("agent_outputs").select("agent_id, name, summary, numbers, created_at").in("agent_id", agentIds).eq("finished", true).order("created_at", { ascending: false }).limit(200);
  if (error) throw new Error(error.message);
  const out: Record<string, { name: string; summary: string; numbers: { label: string; value: number }[]; at: string }> = {};
  for (const r of data ?? []) {
    if (out[r.agent_id]) continue;
    const nums = (Array.isArray(r.numbers) ? r.numbers : []) as { label: string; value: number }[];
    out[r.agent_id] = { name: r.name, summary: String(r.summary ?? "").slice(0, 800), numbers: nums.filter((n) => Number.isFinite(n.value)).slice(0, 12), at: r.created_at };
  }
  return out;
}

// ---- Department limits (slice 2)

/** AI spend this calendar month (the business's time zone) per agent, from the usage ledger (core/usage.ts). */
export async function monthSpendByAgent(agentIds: string[], now = new Date()): Promise<Record<string, number>> {
  return spendByAgent(agentIds, startOf("month", await orgTz(), now));
}

/**
 * The department an agent sits in, with what its agents spent this month. Null when the agent
 * isn't in a department, or the org chart tables aren't there.
 */
export async function agentDepartment(agentId: string, opts: { spend?: boolean } = {}): Promise<{ dept: Department; spentUsd: number } | null> {
  const o = await loadOrg();
  const d = o ? deptOf(o, agentId) : null;
  if (!o || !d) return null;
  if (!opts.spend) return { dept: d, spentUsd: 0 };
  const ids = agentsIn(o, d.id);
  const by = await monthSpendByAgent(ids);
  return { dept: d, spentUsd: ids.reduce((s, id) => s + Math.round((by[id] ?? 0) * 100), 0) / 100 };
}

/**
 * Marks that the owner was told this month that the department is at its budget. True only for the
 * first caller this month, so a department sends one alert a month however many runs it skips.
 */
export async function claimBudgetAlert(deptId: string, now = new Date()): Promise<boolean> {
  const month = localDate(await orgTz(), 0, now).slice(0, 7);
  const { data, error } = await db().from("departments").update({ budget_alerted: month }).eq("id", deptId).or(`budget_alerted.is.null,budget_alerted.neq.${month}`).select("id");
  return !error && !!data?.length;
}

/** Who checks this agent's next draft first, read fresh from the chart; null when nobody does (or the chart can't be read). */
export async function draftChecker(agentId: string): Promise<{ reviewer: string; departmentId: string } | null> {
  const o = await loadOrg().catch(() => null);
  if (!o) return null;
  const live = await liveAgentIds().catch(() => new Set<string>());
  const { data } = await db().from("agent_defs").select("agent_id").eq("active", true).contains("spec", { tools: ["check_team_draft"] });
  return checkerOf(o, agentId, live, new Set((data ?? []).map((r) => r.agent_id as string)));
}

/** The department an agent's draft is tagged with on Approvals: the one its seat is in now. */
export async function draftDepartment(agentId: string): Promise<string | null> {
  const o = await loadOrg().catch(() => null);
  return o ? deptOf(o, agentId)?.id ?? null : null;
}
