import "server-only";
// The first run (docs/setup.md, task-first onboarding slice 3): what First run on /start and the Company page's card show,
// read for the current business. The rows and the phases are in core/first-job-rules.ts; this reads the setup row,
// the installed agents, the playbooks waiting and the connected tools.
import { orgTz } from "@/core/tz";
import { db } from "@/core/db";
import { AGENT_PACKS } from "@/core/packs";
import { DEPT_SHELLS, taskById } from "@/core/tasks";
import { TOOLS } from "@/core/tools/catalog";
import { setupState } from "@/core/setup";
import { SETUP_AGENT } from "@/core/setup-rules";
import { firstJobPhase, firstRunRows, type FirstRunRow } from "@/core/first-job-rules";
import type { ToolTileId } from "@/core/tools-step-rules";
import { usd, type MonthCost } from "@/core/cost-rules";
import { toolLabel } from "./company";
import { billing, monthCostOf } from "./cost";
import { connectedTiles } from "./toolsStep";
import { RUN_COLS, type Floor, type Run } from "./data";

export const needsOf = (id: string): readonly string[] => (TOOLS as Record<string, { needs?: readonly string[] }>)[id]?.needs ?? [];

/** A row as shown: its steps in words and its cost for one run, from its pack's estimate. */
export type FirstRunView = FirstRunRow & { stepWords: string[]; perRun: string | null };
export interface FirstJobOffer { phase: "offer"; rows: FirstRunView[]; averyWaits: boolean }
/** `rows`: every pick, the first one's included. */
export interface FirstJobRunning { phase: "running" | "done"; agentId: string; name: string; title: string; run: Run | null; approvalsPending: number | null; rows: FirstRunView[]; tz: string }
export type FirstJobView = FirstJobOffer | FirstJobRunning;

/** What the first run reads from the floor. The Company page passes its floor; /start reads this much only (jobFloor), never getFloor. */
export type JobFloor = Pick<Floor, "now" | "tz" | "agents" | "runs" | "health" | "approvalsPending">;

/** A small floor for First run: the agents, the last two days of runs and the approvals waiting. */
export async function jobFloor(health: Floor["health"]): Promise<JobFloor> {
  const now = Date.now();
  const [a, r, ap, tz] = await Promise.all([
    db().from("agents").select("id, name, model, enabled, daily_budget_usd"),
    db().from("agent_runs").select(RUN_COLS).gte("started_at", new Date(now - 2 * 86400e3).toISOString()).order("started_at", { ascending: false }).limit(200),
    db().from("approvals").select("id", { count: "exact", head: true }).eq("status", "pending"),
    orgTz(),
  ]);
  if (a.error) throw new Error(`Agents: ${a.error.message}`);
  const agents = Object.fromEntries(((a.data ?? []) as Floor["agents"][string][]).map((x) => [x.id, x]));
  return { now, tz, agents, runs: r.error ? [] : (r.data ?? []) as Run[], health, approvalsPending: ap.error ? null : ap.count ?? 0 };
}

/** The picked tasks' rows now, with what a tap needs: each agent's newest proposed playbook and the connected tools. */
export async function currentRows(f: Pick<JobFloor, "agents" | "health">): Promise<{ rows: FirstRunRow[]; pending: Map<string, string[]>; connected: Set<ToolTileId> }> {
  const [pb, st, connected] = await Promise.all([
    db().from("agent_playbooks").select("agent_id, steps, status").eq("status", "proposed").order("version", { ascending: false }),
    setupState(),
    connectedTiles(f.health),
  ]);
  if (pb.error) throw new Error(`Playbooks: ${pb.error.message}`);
  const pending = new Map<string, string[]>();
  for (const r of pb.data ?? []) {
    const id = String(r.agent_id);
    if (!pending.has(id)) pending.set(id, (Array.isArray(r.steps) ? r.steps : []).map((x: { tool?: unknown }) => String(x?.tool ?? "")));
  }
  const taskOf = (id: string) => {
    const t = taskById(id);
    return t ? { title: t.title, back: t.back, dept: DEPT_SHELLS.find((s) => s.key === t.dept)?.name ?? "" } : null;
  };
  return { rows: firstRunRows(st.picked, { taskOf, agents: f.agents, pending, needsOf, connected }), pending, connected };
}

/** Each row's steps in words and its cost for one run (its pack's model and limits, never run yet). */
async function viewRows(rows: readonly FirstRunRow[]): Promise<FirstRunView[]> {
  const bill = await billing();
  return rows.map((r) => {
    const pack = AGENT_PACKS.find((p) => p.id === taskById(r.task)?.pack);
    const s = (pack?.spec ?? {}) as { model?: string; effort?: string; tools?: string[]; limits?: { maxSteps?: number; maxCostUsd?: number } };
    const cost: MonthCost | null = pack ? monthCostOf({ model: s.model ?? "", effort: s.effort, tools: s.tools ?? [], maxSteps: s.limits?.maxSteps, maxCostUsd: s.limits?.maxCostUsd }, null, 0, bill) : null;
    return { ...r, stepWords: r.steps.map(toolLabel), perRun: cost?.perRun != null ? usd(cost.perRun) : null };
  });
}

export async function firstJobView(f: JobFloor): Promise<FirstJobView | null> {
  const st = await setupState();
  const ph = firstJobPhase(st, f.runs, f.now);
  if (!ph) return null;
  const { rows, pending } = await currentRows(f);
  const views = await viewRows(rows);
  if (ph.phase === "offer") return { phase: "offer", rows: views, averyWaits: pending.has(SETUP_AGENT) };
  const agentId = st.firstJob!.agentId;
  const run = ph.run;
  return {
    phase: !!run && run.status !== "running" ? "done" : "running", agentId, name: f.agents[agentId]?.name ?? agentId,
    title: rows.find((r) => r.agentId === agentId)?.title ?? "", run, approvalsPending: f.approvalsPending, rows: views, tz: f.tz,
  };
}
