import "server-only";
// The Scoreboard card's rows (docs/scoreboard.md, slice 2): every listed agent's number, cost this month, approvals
// and results, read in one parallel round however many agents there are (never a read per agent), then worked out in
// code by core/scoreboard-rules.ts with the same views as the agent page's tiles. The card streams in its own frame,
// so the Overview's shell never waits on these reads.
import { db } from "@/core/db";
import { listGoals } from "@/core/goals";
import { readingsFor } from "@/core/goal-readings";
import { measureOf } from "@/core/goal-rules";
import { TOOLS } from "@/core/tools/catalog";
import { boardRow, readScore, type RunRow, type ScoreRow } from "@/core/scoreboard-rules";
import type { Roster } from "./data";

const DAY = 864e5;
/** Agent runs the card reads at most (the database serves at most 1,000 rows a request); past it, cost says so. */
export const BOARD_RUN_CAP = 1000;

/** Rows for these agents, in the order given (core/scoreboard-rules.ts sorts them). `dept` names each one's department, or null. */
export async function scoreRows(ids: readonly string[], roster: Roster, dept: (agentId: string) => string | null, tz: string): Promise<ScoreRow[]> {
  const list = ids.filter((id) => roster.byId[id]);
  if (!list.length) return [];
  const now = roster.now;
  // 32 days covers this calendar month and the last 30 days, as on the agent page
  const month = new Date(now - 32 * DAY).toISOString();
  const thirty = new Date(now - 30 * DAY).toISOString();
  const [runs, agents, decided, reacted, applied, goals] = await Promise.all([
    db().from("agent_runs").select("agent_id, cost_usd, started_at, trigger, status, metrics").in("agent_id", list).gte("started_at", month).order("started_at", { ascending: false }).limit(BOARD_RUN_CAP),
    // each one's number (null before the scoreboard migration: the row says Not picked yet) and where it runs
    db().from("agents").select("id, score, runs_on").in("id", list),
    db().from("approvals").select("agent_id, status, decided_at").in("agent_id", list).in("status", ["approved", "edited", "rejected"]).gte("decided_at", thirty).limit(2000),
    db().from("reactions").select("agent_id, verdict, created_at").in("agent_id", list).gte("created_at", month).limit(2000),
    db().from("agent_actions").select("agent_id, tool, executed_at").in("agent_id", list).eq("status", "applied").gte("executed_at", month).limit(2000),
    // goals a number may name (active and paused), with their last 31 days of daily readings
    listGoals().then(async (gs) => {
      const g = gs ?? [];
      return { goals: g, readings: await readingsFor(g.map((x) => x.id), new Date(now - 31 * DAY).toISOString().slice(0, 10)) };
    }).catch(() => ({ goals: [], readings: {} as Record<string, { day: string; value: number; status: string }[]> })),
  ]);
  const capped = (runs.data ?? []).length >= BOARD_RUN_CAP;
  const group = <T extends { agent_id: unknown }>(rows: readonly T[] | null) => {
    const out = new Map<string, T[]>();
    for (const r of rows ?? []) { const k = String(r.agent_id); const a = out.get(k); if (a) a.push(r); else out.set(k, [r]); }
    return out;
  };
  const runsBy = group(runs.data), decidedBy = group(decided.data), reactedBy = group(reacted.data), appliedBy = group(applied.data);
  const row = new Map((agents.error ? [] : agents.data ?? []).map((a) => [String(a.id), a]));
  return list.map((id) => {
    const a = roster.byId[id], r = row.get(id);
    const picked = r ? readScore(r.score) : null;
    const g = picked?.source === "goal" ? goals.goals.find((x) => x.id === picked.goalId) ?? null : null;
    const tools = roster.grants[id] ?? [];
    return boardRow({
      id, name: a.name, role: a.role, hue: a.hue ?? "#C9C9D0", dept: dept(id),
      onDuty: !!roster.agents[id]?.enabled, claude: r?.runs_on === "claude",
      budget: Number(roster.agents[id]?.daily_budget_usd ?? 0),
      holdsWrites: tools.some((t) => TOOLS[t]?.kind === "action"),
      picked, capped,
      runs: (runsBy.get(id) ?? []).map((x): RunRow => ({ at: String(x.started_at), trigger: String(x.trigger), status: String(x.status), costUsd: Number(x.cost_usd ?? 0), metrics: x.metrics })),
      goal: g ? { title: g.title, target: g.target, unit: measureOf(g.measure)?.unit ?? "count", paused: g.state === "paused" } : null,
      readings: g ? goals.readings[g.id] ?? [] : [],
      decided: (decidedBy.get(id) ?? []).map((x) => ({ status: String(x.status), at: String(x.decided_at ?? "") })).filter((x) => x.at),
      applied: (appliedBy.get(id) ?? []).filter((x) => x.executed_at).map((x) => ({ label: TOOLS[String(x.tool)]?.label ?? String(x.tool), at: String(x.executed_at) })),
      ratings: (reactedBy.get(id) ?? []).map((x) => ({ verdict: String(x.verdict), at: String(x.created_at) })),
      tz, now,
    });
  });
}
