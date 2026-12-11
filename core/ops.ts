import "server-only";
// The Ops check (docs/ops.md): reads what core/ops-rules.ts judges, for the top of Activity and for the scheduler's
// alert emails. One parallel round of small reads, all through db() for the current org. Alerts go only through
// integrations/email.ts, to the org's own owner email (Settings); an org without one sees its findings on Activity only.
import { db } from "@/core/db";
import { MCP_SERVERS } from "@/core/mcp-rules";
import { isCustomId } from "@/core/custom-mcp-rules";
import { loadOrg } from "@/core/org";
import { companySeat, deptAgentIds, headOf } from "@/core/org-rules";
import { orgState } from "@/core/org-switch";
import { orgTz } from "@/core/tz";
import { emailOwner, hasEmail } from "@/integrations/email";
import { firingsBetween, type Chain } from "@/core/flow-rules";
import { OPS_RULES, alertEmail, alertsDue, opsFindings, opsFine, spendOf, type Finding, type Fine, type OpsFacts } from "@/core/ops-rules";
import { cache } from "react";

const DAY = 864e5;
type Res = { data: unknown; error: { message: string } | null; count?: number | null };

/** Everything the Ops check needs, in one round. A table it can't read is named in `unread`, never counted as fine. */
export async function readOpsFacts(now = Date.now()): Promise<OpsFacts> {
  const unread: string[] = [];
  const read = async <T>(what: string, q: PromiseLike<Res>, map: (data: unknown, count: number) => T, empty: T): Promise<T> => {
    const { data, error, count } = await q;
    if (error) { unread.push(what); return empty; }
    return map(data, count ?? 0);
  };
  const iso = (ms: number) => new Date(ms).toISOString();
  const [agents, runs, failedJobs, overdueJobs, conns, refused, sw, flowRaw, org, hidden, tz, ledger, fires, goals, readings] = await Promise.all([
    read<OpsFacts["agents"]>("agents", db().from("agents").select("id, name, enabled, daily_budget_usd, stage, created_at"),
      (d) => (d as { id: string; name: string; enabled: boolean; daily_budget_usd: number; stage: string | null; created_at: string }[]).map((a) => ({ id: a.id, name: a.name, enabled: !!a.enabled, dailyBudgetUsd: Number(a.daily_budget_usd) || 0, retired: a.stage === "retired", createdAt: a.created_at })), []),
    read<OpsFacts["runs"]>("runs", db().from("agent_runs").select("id, agent_id, status, error, started_at, trigger, cost_usd, summary, hops").gte("started_at", iso(now - OPS_RULES.COST_DAYS * DAY)).order("started_at", { ascending: false }).limit(2000),
      (d) => (d as { id: string; agent_id: string; status: string; error: string | null; started_at: string; trigger: string; cost_usd: number | null; summary: string | null; hops: number | null }[])
        .map((r) => ({ id: r.id, agentId: r.agent_id, status: r.status, error: r.error, startedAt: r.started_at, trigger: r.trigger, costUsd: Number(r.cost_usd) || 0, summary: r.status === "skipped" ? (r.summary ?? "").slice(0, 60) : null, hops: r.hops })), []),
    read<OpsFacts["failedJobs"]>("jobs", db().from("jobs").select("kind, outcome, failed_at").gte("failed_at", iso(now - OPS_RULES.JOB_DAYS * DAY)).order("failed_at", { ascending: false }).limit(200),
      (d) => (d as { kind: string; outcome: string | null; failed_at: string }[]).map((j) => ({ kind: j.kind, outcome: j.outcome, failedAt: j.failed_at })), []),
    read<OpsFacts["overdueJobs"]>("jobs", db().from("jobs").select("run_after", { count: "exact" }).is("claimed_at", null).is("done_at", null).is("failed_at", null).lt("run_after", iso(now - OPS_RULES.OVERDUE_MIN * 6e4)).order("run_after").limit(1),
      (d, n) => ({ count: n, oldestDue: (d as { run_after: string }[])[0]?.run_after ?? null }), { count: 0, oldestDue: null }),
    read<{ id: string; last_error: string | null; paused_at: string | null }[]>("connections", db().from("mcp_connections").select("id, last_error, paused_at"), (d) => d as { id: string; last_error: string | null; paused_at: string | null }[], []),
    read<OpsFacts["refused"]>("approvals", db().from("agent_actions").select("reason", { count: "exact" }).eq("status", "refused").gte("created_at", iso(now - DAY)).order("created_at", { ascending: false }).limit(1),
      (d, n) => ({ count: n, latest: (d as { reason: string | null }[])[0]?.reason ?? null }), { count: 0, latest: null }),
    orgState(),
    read<unknown>("chains", db().from("crew_flow").select("flow").eq("active", true).maybeSingle(), (d) => (d as { flow?: unknown } | null)?.flow ?? null, null),
    loadOrg().catch(() => null),
    // Not now taps; before the inbox_done migration there are none, and that is not a check that failed
    db().from("inbox_done").select("card_key").like("card_key", "ops:%").gte("done_at", iso(now - OPS_RULES.HIDE_DAYS * DAY))
      .then((x) => (x.error ? [] : ((x.data ?? []) as { card_key: string }[]).map((r) => r.card_key)), () => [] as string[]),
    orgTz().catch(() => "UTC"),
    // spend from the usage ledger (the database writes it from agent_runs): this month and last, bucketed by day in code
    read<{ agent_id: string; cost_usd: number; at: string }[] | null>("spend", db().from("usage_ledger").select("agent_id, cost_usd, at").gte("at", iso(now - 63 * DAY)).limit(50000), (d) => d as { agent_id: string; cost_usd: number; at: string }[], null),
    read<{ chain_key: string; fire_at: string }[]>("chains", db().from("chain_fires").select("chain_key, fire_at").gte("fire_at", iso(now - (OPS_RULES.SILENT_HOURS + 2) * 3.6e6)).limit(2000), (d) => d as { chain_key: string; fire_at: string }[], []),
    read<{ id: string; title: string; department_id: string; created_at: string }[] | null>("goals", db().from("goals").select("id, title, department_id, created_at").eq("state", "active").limit(200), (d) => d as { id: string; title: string; department_id: string; created_at: string }[], null),
    read<{ goal_id: string; day: string }[]>("goals", db().from("goal_readings").select("goal_id, day").gte("day", new Date(now - 30 * DAY).toISOString().slice(0, 10)).order("day", { ascending: false }).limit(5000), (d) => d as { goal_id: string; day: string }[], []),
  ]);
  const chains = chainsOf(flowRaw);
  const started = new Set(chains.filter((c) => c.on !== false).flatMap((c) => (c.steps ?? []).map((st) => st.agent)));
  for (const a of agents) a.started = started.has(a.id);
  const onSince = sw.on && sw.at ? Date.parse(sw.at) : 0;
  const spend = ledger ? spendOf(ledger.map((x) => ({ agentId: x.agent_id, cents: Math.round(Number(x.cost_usd) * 100), at: x.at })), now, tz) : null;
  const pausedRows = conns.filter((c) => c.paused_at);
  const custom = pausedRows.filter((r) => isCustomId(r.id)).map((r) => r.id);
  const names: Record<string, string> = {};
  if (custom.length) {
    const c = await db().from("mcp_custom_servers").select("id, name").in("id", custom);
    for (const r of (c.data ?? []) as { id: string; name: string }[]) names[r.id] = r.name;
  }
  const onDuty = new Set(agents.filter((a) => a.enabled).map((a) => a.id));
  const held = (s: ReturnType<typeof headOf>) => (s?.holder === "agent" && s.agentId ? s.agentId : null);
  return {
    now, tz, agents, runs, failedJobs, overdueJobs, refused,
    paused: pausedRows.map((r) => ({ id: r.id, why: r.last_error, custom: isCustomId(r.id), name: names[r.id] ?? (MCP_SERVERS as Record<string, { name: string }>)[r.id]?.name ?? r.id })),
    connections: conns.length,
    orgOn: sw.failed ? null : sw.on, orgSince: sw.at, scheduledChains: chains.filter((c) => c.on !== false && c.start?.type === "schedule").length,
    depts: org ? org.departments.map((d) => ({ id: d.id, name: d.name, staffed: deptAgentIds(org, d.id).some((id) => onDuty.has(id)), headAgent: held(headOf(org, d.id)) })) : null,
    companyAgent: org ? held(companySeat(org)) : null,
    hidden, unread: [...new Set(unread)],
    spend,
    budgets: org && spend ? org.departments.filter((d) => d.monthlyBudgetUsd != null).map((d) => ({ id: d.id, name: d.name, budgetUsd: d.monthlyBudgetUsd ?? 0, spentCents: deptAgentIds(org, d.id).reduce((t, id) => t + (spend.byAgent[id] ?? 0), 0) })) : undefined,
    schedules: chains.filter((c) => c.on !== false && c.start?.type === "schedule").map((c) => {
      // only firings since the switch last went on count: nothing starts while it is off
      const due = firingsBetween(c, Math.max(now - OPS_RULES.SILENT_HOURS * 3.6e6, onSince), now - 30 * 6e4, tz);
      const fired = new Set(fires.filter((x) => x.chain_key === c.key).map((x) => Date.parse(x.fire_at)));
      return { key: c.key, name: c.name, due: due.length, fired: due.filter((t) => fired.has(t)).length, lastDue: due.length ? due[due.length - 1] : null };
    }),
    goals: goals ? goals.map((g) => ({ id: g.id, title: g.title, deptId: g.department_id, createdAt: g.created_at, lastDay: readings.find((x) => x.goal_id === g.id)?.day ?? null })) : undefined,
  };
}

/** The saved chains, read straight from the flow (no crew needed, so the scheduler can read them); anything malformed is left out. */
function chainsOf(raw: unknown): Chain[] {
  const chains = (raw as { chains?: unknown } | null)?.chains;
  if (!Array.isArray(chains)) return [];
  return chains.filter((c): c is Chain => !!c && typeof c === "object" && typeof (c as Chain).key === "string" && !!(c as Chain).start && Array.isArray((c as Chain).steps));
}

/** The Ops check for this org: findings (Fix now first) and what was checked and is fine. */
export async function readOps(now = Date.now()): Promise<{ facts: OpsFacts; findings: Finding[]; fine: Fine[] }> {
  const facts = await readOpsFacts(now);
  const findings = opsFindings(facts);
  return { facts, findings, fine: opsFine(facts, findings) };
}

/** The same, read once per request: Activity, the Inbox and Today's line share one round. */
export const readOpsOnce = cache(() => readOps());

/**
 * How many things are broken right now (failed jobs, late jobs, paused connections), for the red dot on Activity in the
 * menu. Three counts, no rows, so every page's frame stays fast; a table it can't read counts 0.
 */
export async function alertCount(now = Date.now()): Promise<number> {
  const since = new Date(now - DAY).toISOString(), overdue = new Date(now - OPS_RULES.OVERDUE_MIN * 6e4).toISOString();
  const n = (r: { count: number | null; error: unknown }) => (r.error ? 0 : r.count ?? 0);
  const [dead, late, paused] = await Promise.all([
    db().from("jobs").select("id", { count: "exact", head: true }).gte("failed_at", since),
    db().from("jobs").select("id", { count: "exact", head: true }).is("claimed_at", null).is("done_at", null).is("failed_at", null).lt("run_after", overdue),
    db().from("mcp_connections").select("id", { count: "exact", head: true }).not("paused_at", "is", null),
  ]);
  return (n(dead) ? 1 : 0) + (n(late) ? 1 : 0) + n(paused);
}

/**
 * Emails the owner the Fix-now findings that are due (the scheduler calls this for each org). Each goes out once, then
 * at most once a day while it lasts; one hidden with Not now doesn't email. Returns the keys emailed.
 */
export async function sendOpsAlerts(origin: string, now = Date.now()): Promise<string[]> {
  if (!(await hasEmail())) return [];
  const { findings } = await readOps(now);
  if (!findings.some((p) => p.level === "fix")) return [];
  const { data, error } = await db().from("status_alerts").select("key, sent_at");
  if (error) return [];
  const lastSent = Object.fromEntries(((data ?? []) as { key: string; sent_at: string }[]).map((r) => [r.key, r.sent_at]));
  const due = alertsDue(findings, lastSent, now);
  if (!due.length) return [];
  // mark first, so two schedulers at once can't both send; a send that fails is retried next day
  const at = new Date(now).toISOString();
  const { error: e2 } = await db().from("status_alerts").upsert(due.map((p) => ({ key: p.key, sent_at: at })), { onConflict: "key" });
  if (e2) return [];
  const m = alertEmail(due, origin);
  await emailOwner(m.subject, m.html, m.text);
  return due.map((p) => p.key);
}
