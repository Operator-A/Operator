import "server-only";
// The Scoreboard card's rows (docs/scoreboard.md, slice 2; moved to core in slice 3 so OPERATOR's MCP reads the same rows): every listed agent's number, cost this month, approvals
// and results, read in one parallel round however many agents there are (never a read per agent), then worked out in
// code by core/scoreboard-rules.ts with the same views as the agent page's tiles. The card streams in its own frame,
// so the Overview's shell never waits on these reads.
import { db } from "@/core/db";
import { listGoals } from "@/core/goals";
import { readingsFor } from "@/core/goal-readings";
import { measureOf } from "@/core/goal-rules";
import { TOOLS } from "@/core/tools/catalog";
import { boardRow, readScore, type RunRow, type ScoreRow } from "@/core/scoreboard-rules";

/** What the rows need of the roster: the pages pass theirs (dashboard/data.ts), OPERATOR's MCP (list_agents, get_agent) builds one. */
export interface BoardRoster {
  /** When this request read the floor. */
  now: number;
  /** Tool ids in each agent's live version. */
  grants: Record<string, string[]>;
  byId: Record<string, { name: string; role: string; hue?: string | null }>;
  agents: Record<string, { enabled: boolean; daily_budget_usd: number } | undefined>;
}

const DAY = 864e5;
/** Rows the database serves a request. The card reads more pages only when a page comes back full. */
export const BOARD_PAGE = 1000;
/** Agent runs the card reads at most, over every agent (5 pages); past it, each row's cost says so. */
export const BOARD_RUN_CAP = 5000;

type RunRead = { agent_id: string; cost_usd: number | null; started_at: string; trigger: string; status: string; metrics: unknown };
/** Every listed agent's runs since `from`, newest first: one query, and a next page only while a page comes back full. */
async function runsOf(list: readonly string[], from: string): Promise<{ rows: RunRead[]; capped: boolean }> {
  const rows: RunRead[] = [];
  for (let page = 0; page * BOARD_PAGE < BOARD_RUN_CAP; page++) {
    const { data, error } = await db().from("agent_runs").select("agent_id, cost_usd, started_at, trigger, status, metrics").in("agent_id", [...list]).gte("started_at", from)
      .order("started_at", { ascending: false }).order("id", { ascending: false }).range(page * BOARD_PAGE, page * BOARD_PAGE + BOARD_PAGE - 1);
    if (error) throw new Error("runs can't be read");
    rows.push(...((data ?? []) as RunRead[]));
    if ((data ?? []).length < BOARD_PAGE) return { rows, capped: false };
  }
  return { rows, capped: true };
}

/** Rows for these agents, in the order given (core/scoreboard-rules.ts sorts them). `dept` names each one's department, or null. */
export async function scoreRows(ids: readonly string[], roster: BoardRoster, dept: (agentId: string) => string | null, tz: string): Promise<ScoreRow[]> {
  const list = ids.filter((id) => roster.byId[id]);
  if (!list.length) return [];
  const now = roster.now;
  // 32 days covers this calendar month and the last 30 days, as on the agent page
  const month = new Date(now - 32 * DAY).toISOString();
  const thirty = new Date(now - 30 * DAY).toISOString();
  const [runs, agents, decided, reacted, applied, goals] = await Promise.all([
    runsOf(list, month),
    // each one's number (null before the scoreboard migration: the row says Not picked yet) and where it runs
    db().from("agents").select("id, score, runs_on").in("id", list),
    db().from("approvals").select("agent_id, status, decided_at").in("agent_id", list).in("status", ["approved", "edited", "rejected"]).gte("decided_at", thirty).order("decided_at", { ascending: false }).limit(BOARD_PAGE),
    db().from("reactions").select("agent_id, verdict, created_at").in("agent_id", list).gte("created_at", month).order("created_at", { ascending: false }).limit(BOARD_PAGE),
    db().from("agent_actions").select("agent_id, tool, executed_at").in("agent_id", list).eq("status", "applied").gte("executed_at", month).order("executed_at", { ascending: false }).limit(BOARD_PAGE),
    // goals a number may name (active and paused), with their last 31 days of daily readings
    // (null when they can't be read: a goal number then says so, never that its goal was closed)
    listGoals().then(async (gs) => gs == null ? null : { goals: gs, readings: await readingsFor(gs.map((x) => x.id), new Date(now - 31 * DAY).toISOString().slice(0, 10)) }).catch(() => null),
  ]);
  // a count read that failed would pass for "none": the card says it can't be read instead
  if (decided.error || reacted.error || applied.error) throw new Error("the scoreboard can't be read");
  const capped = runs.capped;
  const group = <T extends { agent_id: unknown }>(rows: readonly T[] | null) => {
    const out = new Map<string, T[]>();
    for (const r of rows ?? []) { const k = String(r.agent_id); const a = out.get(k); if (a) a.push(r); else out.set(k, [r]); }
    return out;
  };
  const runsBy = group(runs.rows), decidedBy = group(decided.data), reactedBy = group(reacted.data), appliedBy = group(applied.data);
  const row = new Map((agents.error ? [] : agents.data ?? []).map((a) => [String(a.id), a]));
  return list.map((id) => {
    const a = roster.byId[id], r = row.get(id);
    const picked = r ? readScore(r.score) : null;
    const g = picked?.source === "goal" && goals ? goals.goals.find((x) => x.id === picked.goalId) ?? null : null;
    const tools = roster.grants[id] ?? [];
    return boardRow({
      id, name: a.name, role: a.role, hue: a.hue ?? "#C9C9D0", dept: dept(id),
      onDuty: !!roster.agents[id]?.enabled, claude: r?.runs_on === "claude",
      budget: Number(roster.agents[id]?.daily_budget_usd ?? 0),
      holdsWrites: tools.some((t) => TOOLS[t]?.kind === "action"),
      picked, capped, goalUnread: picked?.source === "goal" && goals == null,
      runs: (runsBy.get(id) ?? []).map((x): RunRow => ({ at: String(x.started_at), trigger: String(x.trigger), status: String(x.status), costUsd: Number(x.cost_usd ?? 0), metrics: x.metrics })),
      goal: g ? { title: g.title, target: g.target, unit: measureOf(g.measure)?.unit ?? "count", paused: g.state === "paused" } : null,
      readings: g && goals ? goals.readings[g.id] ?? [] : [],
      decided: (decidedBy.get(id) ?? []).map((x) => ({ status: String(x.status), at: String(x.decided_at ?? "") })).filter((x) => x.at),
      applied: (appliedBy.get(id) ?? []).filter((x) => x.executed_at).map((x) => ({ label: TOOLS[String(x.tool)]?.label ?? String(x.tool), at: String(x.executed_at) })),
      ratings: (reactedBy.get(id) ?? []).map((x) => ({ verdict: String(x.verdict), at: String(x.created_at) })),
      tz, now,
    });
  });
}
