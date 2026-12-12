import "server-only";
// The Ops check (docs/ops.md): reads what core/ops-rules.ts judges, for the top of Activity and for the scheduler's
// alert emails. One parallel round of small reads, all through db() for the current org. Alerts go only through
// integrations/email.ts, to the org's own owner email (Settings); an org without one sees its findings on Activity only.
import { isDoerId } from "@/core/jobmap-rules";
import { db } from "@/core/db";
import { MCP_SERVERS, isMcpId, type McpId } from "@/core/mcp-rules";
import { TOOLS } from "@/core/tools/catalog";
import { serverOfTool } from "@/core/builtin-number-rules";
import { serverOfAction } from "@/core/connection-marks";
import { LESSON_CAPS } from "@/core/learning-rules";
import { SKILL_CAPS } from "@/core/skill-rules";
import { loadDeptPages, loadHandbookRows } from "@/core/handbook";
import { staleDays, staleSections } from "@/core/handbook-rules";
import { isCustomId } from "@/core/custom-mcp-rules";
import { loadOrg } from "@/core/org";
import { agentsIn, companySeat, deptAgentIds, headOf } from "@/core/org-rules";
import { orgState } from "@/core/org-switch";
import { orgTz } from "@/core/tz";
import { emailOwner, hasEmail } from "@/integrations/email";
import { firingsBetween } from "@/core/flow-rules";
import { loadFlow } from "@/core/flow";
import { loadCrew } from "@/agents/registry";
import { unusedCandidates } from "@/core/ops-rules";
import { OPS_RULES, alertEmail, alertsDue, opsFindings, opsFine, spendOf, type Finding, type Fine, type OpsFacts } from "@/core/ops-rules";
import { cache } from "react";

const DAY = 864e5;
type Res = { data: unknown; error: { message: string } | null; count?: number | null };
const PAGE = 1000;

/** Each built-in server's agent tools (the catalog ids a run's steps record), from each tool's `needs`. */
let toolsByServer: Map<McpId, string[]> | null = null;
function serverTools(): Map<McpId, string[]> {
  if (toolsByServer) return toolsByServer;
  const m = new Map<McpId, string[]>();
  for (const t of Object.values(TOOLS)) { const sv = serverOfTool(t); if (sv) m.set(sv, [...(m.get(sv) ?? []), t.id]); }
  return (toolsByServer = m);
}
 // the API returns at most this many rows a request, whatever the limit asks

/** Reads up to `max` rows a page at a time (the query must be ordered), so nothing is cut at the API's row cap. */
async function paged(make: (from: number, to: number) => PromiseLike<Res>, max: number): Promise<Res & { cut: boolean }> {
  const rows: unknown[] = [];
  for (let from = 0; from < max; from += PAGE) {
    const { data, error } = await make(from, Math.min(from + PAGE, max) - 1);
    if (error) return { data: null, error, cut: false };
    const got = (data ?? []) as unknown[];
    rows.push(...got);
    if (got.length < PAGE) return { data: rows, error: null, cut: false };
  }
  return { data: rows, error: null, cut: true };
}

/**
 * Everything the Ops check needs, in one round. A table it can't read is named in `unread`, never counted as fine.
 * `light` skips what only Worth-a-look rows use (spend, chain fires, goals): the scheduler's alerts and the Inbox's
 * Fix-now cards need none of it.
 */
export async function readOpsFacts(now = Date.now(), opts: { light?: boolean } = {}): Promise<OpsFacts> {
  const light = !!opts.light;
  const skip = <T>(v: T) => Promise.resolve({ data: v, error: null } as Res);
  const unread: string[] = [];
  const read = async <T>(what: string, q: PromiseLike<Res>, map: (data: unknown, count: number) => T, empty: T): Promise<T> => {
    const { data, error, count } = await q;
    if (error) { unread.push(what); return empty; }
    return map(data, count ?? 0);
  };
  const iso = (ms: number) => new Date(ms).toISOString();
  let runsFrom: number | undefined;
  const soon = (OPS_RULES.EXPIRE_SOON_DAYS) * DAY, sinceUnused = iso(now - OPS_RULES.UNUSED_DAYS * DAY);
  const count = (x: Res) => (x.error ? null : x.count ?? 0);
  const [agents, runs, failedJobs, overdueJobs, conns, refused, sw, flowRaw, org, hidden, tz, ledger, fires, goals, readings, expired, expiryHours, lessonsSoon, skillsSoon, hbRows, hbDepts, acted, customNames] = await Promise.all([
    read<OpsFacts["agents"]>("agents", db().from("agents").select("id, name, enabled, daily_budget_usd, stage, created_at"),
      (d) => (d as { id: string; name: string; enabled: boolean; daily_budget_usd: number; stage: string | null; created_at: string }[]).filter((a) => !isDoerId(a.id)).map((a) => ({ id: a.id, name: a.name, enabled: !!a.enabled, dailyBudgetUsd: Number(a.daily_budget_usd) || 0, retired: a.stage === "retired", createdAt: a.created_at })), []),
    read<OpsFacts["runs"]>("runs", paged((a, b) => db().from("agent_runs").select("id, agent_id, status, error, started_at, trigger, cost_usd, summary, hops").gte("started_at", iso(now - OPS_RULES.COST_DAYS * DAY)).order("started_at", { ascending: false }).range(a, b), light ? 2 * PAGE : 5 * PAGE)
      .then((x) => { const d = (x.data ?? []) as { started_at: string }[]; if (x.cut && d.length) runsFrom = Date.parse(d[d.length - 1].started_at); return x; }),
      (d) => (d as { id: string; agent_id: string; status: string; error: string | null; started_at: string; trigger: string; cost_usd: number | null; summary: string | null; hops: number | null }[])
        .map((r) => ({ id: r.id, agentId: r.agent_id, status: r.status, error: r.error, startedAt: r.started_at, trigger: r.trigger, costUsd: Number(r.cost_usd) || 0, summary: r.status === "skipped" ? (r.summary ?? "").slice(0, 60) : null, hops: r.hops })), []),
    read<OpsFacts["failedJobs"]>("jobs", db().from("jobs").select("kind, outcome, failed_at").gte("failed_at", iso(now - OPS_RULES.JOB_DAYS * DAY)).order("failed_at", { ascending: false }).limit(200),
      (d) => (d as { kind: string; outcome: string | null; failed_at: string }[]).map((j) => ({ kind: j.kind, outcome: j.outcome, failedAt: j.failed_at })), []),
    read<OpsFacts["overdueJobs"]>("jobs", db().from("jobs").select("run_after", { count: "exact" }).is("claimed_at", null).is("done_at", null).is("failed_at", null).lt("run_after", iso(now - OPS_RULES.OVERDUE_MIN * 6e4)).order("run_after").limit(1),
      (d, n) => ({ count: n, oldestDue: (d as { run_after: string }[])[0]?.run_after ?? null }), { count: 0, oldestDue: null }),
    read<{ id: string; last_error: string | null; paused_at: string | null; connected_at: string | null }[]>("connections", db().from("mcp_connections").select("id, last_error, paused_at, connected_at"), (d) => d as { id: string; last_error: string | null; paused_at: string | null; connected_at: string | null }[], []),
    read<OpsFacts["refused"]>("approvals", db().from("agent_actions").select("reason", { count: "exact" }).eq("status", "refused").gte("created_at", iso(now - DAY)).order("created_at", { ascending: false }).limit(1),
      (d, n) => ({ count: n, latest: (d as { reason: string | null }[])[0]?.reason ?? null }), { count: 0, latest: null }),
    orgState(),
    // the chains as the scheduler reads them (a chain with a problem, or one that is off, never starts)
    loadCrew().then(loadFlow).catch(() => { unread.push("chains"); return null; }),
    loadOrg().catch(() => null),
    // Not now taps; before the inbox_done migration there are none, and that is not a check that failed
    db().from("inbox_done").select("card_key").like("card_key", "ops:%").gte("done_at", iso(now - OPS_RULES.HIDE_DAYS * DAY))
      .then((x) => (x.error ? [] : ((x.data ?? []) as { card_key: string }[]).map((r) => r.card_key)), () => [] as string[]),
    orgTz().catch(() => "UTC"),
    // spend from the usage ledger (the database writes it from agent_runs): this month and last, bucketed by day in code
    read<{ agent_id: string; cost_usd: number; at: string }[] | null>("spend", light ? skip(null) : paged((a, b) => db().from("usage_ledger").select("agent_id, cost_usd, at").eq("kind", "run").gte("at", iso(now - 63 * DAY)).order("at", { ascending: false }).range(a, b), 40 * PAGE), (d) => d as { agent_id: string; cost_usd: number; at: string }[], null),
    read<{ chain_key: string; fire_at: string }[]>("chains", light ? skip([]) : db().from("chain_fires").select("chain_key, fire_at").gte("fire_at", iso(now - (OPS_RULES.SILENT_HOURS + 2) * 3.6e6)).limit(PAGE), (d) => d as { chain_key: string; fire_at: string }[], []),
    read<{ id: string; title: string; department_id: string; created_at: string; metric?: unknown }[] | null>("goals", light ? skip(null) : db().from("goals").select("id, title, department_id, created_at, metric").eq("state", "active").limit(200), (d) => d as { id: string; title: string; department_id: string; created_at: string; metric?: unknown }[], null),
    read<{ goal_id: string; day: string }[]>("goals", light ? skip([]) : db().from("goal_readings").select("goal_id, day").gte("day", new Date(now - 30 * DAY).toISOString().slice(0, 10)).order("day", { ascending: false }).limit(PAGE), (d) => d as { goal_id: string; day: string }[], []),
    // upkeep (slice 3), all skipped by the light read: cards that expired unanswered, suggestions about to, the Handbook, what each connection did
    light ? null : db().from("approvals").select("id", { count: "exact", head: true }).eq("status", "expired").eq("reject_reason", "stale").gte("decided_at", iso(now - 7 * DAY)).then(count, () => null),
    light ? null : db().from("policies").select("value_json").eq("key", "approval_expiry_hours").maybeSingle().then((x) => { const n = Number((x.data as { value_json?: unknown } | null)?.value_json); return Number.isFinite(n) && n > 0 ? n : 72; }, () => 72),
    light ? null : db().from("agent_memory").select("id", { count: "exact", head: true }).eq("grp", "lesson").eq("state", "proposed").lte("created_at", iso(now - LESSON_CAPS.days * DAY + soon)).gt("created_at", iso(now - LESSON_CAPS.days * DAY)).then(count, () => null),
    light ? null : db().from("skill_suggestions").select("id", { count: "exact", head: true }).eq("state", "proposed").lte("created_at", iso(now - SKILL_CAPS.suggestDays * DAY + soon)).gt("created_at", iso(now - SKILL_CAPS.suggestDays * DAY)).then(count, () => null),
    // loadHandbookRows reads an error as no rows, so a head count tells "can't read" apart
    light ? null : db().from("handbook_sections").select("id", { count: "exact", head: true }).eq("state", "kept").then((x) => (x.error ? null : loadHandbookRows()), () => null),
    light ? null : loadDeptPages().catch(() => null),
    light ? null : db().from("agent_actions").select("action_type").gte("created_at", sinceUnused).order("created_at", { ascending: false }).limit(PAGE).then((x) => (x.error ? null : ((x.data ?? []) as { action_type: string }[]).map((r) => r.action_type)), () => null),
    light ? ({} as Record<string, string>) : db().from("mcp_custom_servers").select("id, name").then((x) => Object.fromEntries(((x.data ?? []) as { id: string; name: string }[]).map((r) => [r.id, r.name])), () => ({} as Record<string, string>)),
  ]);
  const chains = (flowRaw?.flow.chains ?? []).filter((c) => c.on);
  const flowSince = flowRaw?.createdAt ? Date.parse(flowRaw.createdAt) : 0;
  const started = new Set(chains.flatMap((c) => c.steps.map((st) => st.agent)));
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
  // connections signed in for over UNUSED_DAYS that no run's tool step or card used in that time (skipped by the light read)
  let unused: { id: string; name: string }[] | undefined, connChecked = 0;
  if (!light && acted) {
    const byServer = serverTools();
    // a goal's number or a saved event chain that names a connection uses it, though no run's step shows it
    const named = JSON.stringify([(goals ?? []).map((g) => g.metric ?? null), chains.map((c) => (c.start.type === "event" ? c.start : null))]);
    const toolsOf = (id: string) => (isCustomId(id) ? [] : isMcpId(id) && !(MCP_SERVERS[id].reportTools as readonly string[]).length && byServer.get(id)?.length ? byServer.get(id)! : null);
    const cands = unusedCandidates(conns, now, { toolsOf, actedOn: new Set(acted.map((t) => serverOfAction(t)).filter((x): x is McpId => !!x)), named });
    connChecked = cands.length;
    // one look per candidate, stopping at the first step found (a used connection costs one row)
    const used = await Promise.all(cands.map((id) => {
      const q = db().from("run_steps").select("id").gte("at", sinceUnused);
      const f = isCustomId(id) ? q.like("tool", `${id}__%`) : q.or(`tool.in.(${toolsOf(id)!.join(",")}),tool.like.h_${id}__*`);
      return f.limit(1).then((r) => (r.error ? true : (r.data ?? []).length > 0), () => true);
    }));
    unused = cands.filter((_, i) => !used[i]).map((id) => ({ id, name: customNames[id] ?? (MCP_SERVERS as Record<string, { name: string }>)[id]?.name ?? id }));
  }
  const stalePages = hbRows && hbDepts && org ? [
    ...Object.values(staleSections(hbRows, now)).map((x) => x!.days),
    ...org.departments.flatMap((d) => { const pg = hbDepts[d.id]; const n = pg ? staleDays(pg.row, now) : null; return n == null ? [] : [n]; }),
  ] : null;
  const onDuty = new Set(agents.filter((a) => a.enabled).map((a) => a.id));
  const held = (s: ReturnType<typeof headOf>) => (s?.holder === "agent" && s.agentId ? s.agentId : null);
  return {
    now, tz, agents, runs, failedJobs, overdueJobs, refused,
    paused: pausedRows.map((r) => ({ id: r.id, why: r.last_error, custom: isCustomId(r.id), name: names[r.id] ?? (MCP_SERVERS as Record<string, { name: string }>)[r.id]?.name ?? r.id })),
    connections: conns.length,
    orgOn: sw.failed ? null : sw.on, orgSince: sw.at, scheduledChains: chains.filter((c) => c.start.type === "schedule").length,
    depts: org ? org.departments.map((d) => ({ id: d.id, name: d.name, staffed: deptAgentIds(org, d.id).some((id) => onDuty.has(id)), headAgent: held(headOf(org, d.id)) })) : null,
    companyAgent: org ? held(companySeat(org)) : null,
    hidden, unread: [...new Set(unread)], runsFrom,
    expiredApprovals: expired == null || expiryHours == null ? undefined : { count: expired, hours: expiryHours },
    expiring: lessonsSoon == null && skillsSoon == null ? undefined : { lessons: lessonsSoon ?? 0, skills: skillsSoon ?? 0 },
    handbookStale: stalePages ? { count: stalePages.length, days: stalePages.length ? Math.max(...stalePages) : 0 } : undefined,
    unused, connChecked,
    spend,
    budgets: org && spend ? org.departments.filter((d) => d.monthlyBudgetUsd != null).map((d) => ({ id: d.id, name: d.name, budgetUsd: d.monthlyBudgetUsd ?? 0, spentCents: agentsIn(org, d.id).reduce((t, id) => t + (spend.byAgent[id] ?? 0), 0) })) : undefined,
    schedules: light || !flowRaw ? undefined : chains.filter((c) => c.start.type === "schedule").map((c) => {
      // only firings since the switch last went on, and since the chains were last saved, count
      const due = firingsBetween(c, Math.max(now - OPS_RULES.SILENT_HOURS * 3.6e6, onSince, flowSince), now - 30 * 6e4, tz);
      const fired = new Set(fires.filter((x) => x.chain_key === c.key).map((x) => Date.parse(x.fire_at)));
      return { key: c.key, name: c.name, due: due.length, fired: due.filter((t) => fired.has(t)).length, lastDue: due.length ? due[due.length - 1] : null };
    }),
    goals: goals ? goals.map((g) => ({ id: g.id, title: g.title, deptId: g.department_id, createdAt: g.created_at, lastDay: readings.find((x) => x.goal_id === g.id)?.day ?? null })) : undefined,
  };
}

/** The Ops check for this org: findings (Fix now first) and what was checked and is fine. */
export async function readOps(now = Date.now(), opts: { light?: boolean } = {}): Promise<{ facts: OpsFacts; findings: Finding[]; fine: Fine[] }> {
  const facts = await readOpsFacts(now, opts);
  const findings = opsFindings(facts);
  return { facts, findings, fine: opsFine(facts, findings) };
}

/** The same, read once per request: Activity, the Inbox and Today's line share one round. */
export const readOpsOnce = cache(() => readOps());
/** Only what Fix-now rows need, once per request: the Inbox's Ops check cards. */
export const readOpsLight = cache(() => readOps(Date.now(), { light: true }));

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
  const { findings } = await readOps(now, { light: true });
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
