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
import { OPS_RULES, alertEmail, alertsDue, opsFindings, opsFine, type Finding, type Fine, type OpsFacts } from "@/core/ops-rules";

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
  const [agents, runs, failedJobs, overdueJobs, conns, refused, sw, flow, org, hidden, tz] = await Promise.all([
    read<OpsFacts["agents"]>("agents", db().from("agents").select("id, name, enabled, daily_budget_usd, stage"),
      (d) => (d as { id: string; name: string; enabled: boolean; daily_budget_usd: number; stage: string | null }[]).map((a) => ({ id: a.id, name: a.name, enabled: !!a.enabled, dailyBudgetUsd: Number(a.daily_budget_usd) || 0, retired: a.stage === "retired" })), []),
    read<OpsFacts["runs"]>("runs", db().from("agent_runs").select("agent_id, status, error, started_at, trigger").gte("started_at", iso(now - OPS_RULES.RUN_DAYS * DAY)).order("started_at", { ascending: false }).limit(600),
      (d) => (d as { agent_id: string; status: string; error: string | null; started_at: string; trigger: string }[]).map((r) => ({ agentId: r.agent_id, status: r.status, error: r.error, startedAt: r.started_at, trigger: r.trigger })), []),
    read<OpsFacts["failedJobs"]>("jobs", db().from("jobs").select("kind, outcome, failed_at").gte("failed_at", iso(now - OPS_RULES.JOB_DAYS * DAY)).order("failed_at", { ascending: false }).limit(200),
      (d) => (d as { kind: string; outcome: string | null; failed_at: string }[]).map((j) => ({ kind: j.kind, outcome: j.outcome, failedAt: j.failed_at })), []),
    read<OpsFacts["overdueJobs"]>("jobs", db().from("jobs").select("run_after", { count: "exact" }).is("claimed_at", null).is("done_at", null).is("failed_at", null).lt("run_after", iso(now - OPS_RULES.OVERDUE_MIN * 6e4)).order("run_after").limit(1),
      (d, n) => ({ count: n, oldestDue: (d as { run_after: string }[])[0]?.run_after ?? null }), { count: 0, oldestDue: null }),
    read<{ id: string; last_error: string | null; paused_at: string | null }[]>("connections", db().from("mcp_connections").select("id, last_error, paused_at"), (d) => d as { id: string; last_error: string | null; paused_at: string | null }[], []),
    read<OpsFacts["refused"]>("approvals", db().from("agent_actions").select("reason", { count: "exact" }).eq("status", "refused").gte("created_at", iso(now - DAY)).order("created_at", { ascending: false }).limit(1),
      (d, n) => ({ count: n, latest: (d as { reason: string | null }[])[0]?.reason ?? null }), { count: 0, latest: null }),
    orgState(),
    read<number>("chains", db().from("crew_flow").select("flow").eq("active", true).maybeSingle(), (d) => scheduledChains((d as { flow?: unknown } | null)?.flow), 0),
    loadOrg().catch(() => null),
    // Not now taps; before the inbox_done migration there are none, and that is not a check that failed
    db().from("inbox_done").select("card_key").like("card_key", "ops:%").gte("done_at", iso(now - OPS_RULES.HIDE_DAYS * DAY))
      .then((x) => (x.error ? [] : ((x.data ?? []) as { card_key: string }[]).map((r) => r.card_key)), () => [] as string[]),
    orgTz().catch(() => "UTC"),
  ]);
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
    orgOn: sw.failed ? null : sw.on, orgSince: sw.at, scheduledChains: flow,
    depts: org ? org.departments.map((d) => ({ id: d.id, name: d.name, staffed: deptAgentIds(org, d.id).some((id) => onDuty.has(id)), headAgent: held(headOf(org, d.id)) })) : null,
    companyAgent: org ? held(companySeat(org)) : null,
    hidden, unread: [...new Set(unread)],
  };
}

/** Scheduled chains that are on, read straight from the saved flow (no crew needed, so the scheduler can count them). */
export function scheduledChains(raw: unknown): number {
  const chains = (raw as { chains?: unknown } | null)?.chains;
  if (!Array.isArray(chains)) return 0;
  return chains.filter((c) => c && typeof c === "object" && (c as { on?: unknown }).on !== false && (c as { start?: { type?: unknown } }).start?.type === "schedule").length;
}

/** The Ops check for this org: findings (Fix now first) and what was checked and is fine. */
export async function readOps(now = Date.now()): Promise<{ facts: OpsFacts; findings: Finding[]; fine: Fine[] }> {
  const facts = await readOpsFacts(now);
  const findings = opsFindings(facts);
  return { facts, findings, fine: opsFine(facts, findings) };
}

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
