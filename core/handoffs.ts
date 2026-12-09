import "server-only";
// Hand-offs (docs/handoffs.md): an ask, its hand-offs, and the one answer. The rules are in core/handoff-rules.ts.
//
// - planAsk: after Avery's chat run finishes with a Hand out work plan, code checks it against the chart and the caps
//   and saves the ask. At Allow it starts at once; at Ask me it waits for an approver's Go (goAsk) or Not now.
// - runHandoff: the `handoff` job. One run of the callee through withRun (trigger "handoff", parent = the caller's
//   run), with its own version, reads, Can do levels, daily and department budgets, and a cost cap that is its share
//   of the ask's budget. The task is an agent's words, marked as data.
// - rollUp: when every hand-off has ended, one run of the caller (trigger "rollup") writes the answer into the chat.
// - endLostAsks: the scheduler stops asks past their 30 minutes and answers with what came back.
// Nothing here sends, pays or posts; a callee's proposals go through the gateway at the callee's own level.
import { db } from "@/core/db";
import { loadSpec, type AgentSpec } from "@/core/agent-spec";
import { loadMemory } from "@/core/memory";
import { agentNames, loadOrg, type Org } from "@/core/org";
import { runExplore } from "@/core/runner";
import { withRun } from "@/core/runs";
import { enqueue, kick } from "@/core/jobs";
import { env } from "@/core/env";
import { orgTz } from "@/core/tz";
import { dayTitle, localDate } from "@/core/time";
import { TOOLS } from "@/core/tools/catalog";
import {
  HANDOFF_CAPS, HAND_OUT_TOOL, SLICE_DEPTH, allEnded, answerLine, capFor, checkPlan, cleanTask, firstLine, handLevelFor, handReach, handUseOf,
  pastTime, rollupPrompt, shareOf, taskPrompt, type Callee, type DoneTask, type PlanTask, type Reach,
} from "@/core/handoff-rules";
import type { OwnerUse } from "@/core/trust-rules";

export const HANDOFFS_MISSING = "Hand-offs aren’t set up yet: apply the migration 20270206090000_handoffs.sql.";
const missing = (m: string) => (/asks|handoffs|schema cache|trust_levels_level_check|jobs_kind_check/.test(m) ? HANDOFFS_MISSING : m);

export interface AskRow {
  id: string; agent_id: string; run_id: string | null; question: string; asked_by: string; budget_usd: number; state: string;
  spent_usd: number; answer_run_id: string | null; decided_by: string | null; created_at: string; started_at: string | null; ended_at: string | null;
}
export interface HandoffRow {
  id: string; ask_id: string; depth: number; from_agent: string; from_run: string | null; to_agent: string; to_run: string | null; task: string;
  cap_usd: number; state: string; result: string | null; outside: boolean; cost_usd: number; created_at: string; started_at: string | null; ended_at: string | null;
}
const ASK_COLS = "id, agent_id, run_id, question, asked_by, budget_usd, state, spent_usd, answer_run_id, decided_by, created_at, started_at, ended_at";
const HO_COLS = "id, ask_id, depth, from_agent, from_run, to_agent, to_run, task, cap_usd, state, result, outside, cost_usd, created_at, started_at, ended_at";
const num = (v: unknown) => Number(v ?? 0) || 0;
const asAsk = (r: Record<string, unknown>) => ({ ...r, budget_usd: num(r.budget_usd), spent_usd: num(r.spent_usd) }) as AskRow;
const asHo = (r: Record<string, unknown>) => ({ ...r, cap_usd: num(r.cap_usd), cost_usd: num(r.cost_usd) }) as HandoffRow;

// ---- The Can do row

/** The owner's pick for Hand out work: no row (or no table yet) is Ask me. */
export async function handUse(agentId: string): Promise<OwnerUse> {
  const { data, error } = await db().from("trust_levels").select("level").eq("agent_id", agentId).eq("tool", HAND_OUT_TOOL).maybeSingle();
  if (error) return "ask";
  return handUseOf((data as { level?: string } | null)?.level);
}

/** Saves the owner's pick. Only an owner-only server action calls this (dashboard/handoffActions.ts). */
export async function setHandUse(agentId: string, use: OwnerUse, by: string): Promise<void> {
  const level = handLevelFor(use);
  const { error } = await db().from("trust_levels").upsert({
    agent_id: agentId, tool: HAND_OUT_TOOL, level, changed_at: new Date().toISOString(), changed_by: by.slice(0, 120),
    reason: `Hand out work set to ${use === "off" ? "Off" : use === "allow" ? "Allow" : "Ask me"} by ${by}.`.slice(0, 300), offer_level: null, offer_at: null,
  }, { onConflict: "org_id,agent_id,tool" });
  if (error) throw new Error(missing(error.message));
}

/** Who an agent can hand work to now, with names, from the chart. */
export async function reachOf(agentId: string, org?: Org | null): Promise<(Reach & { name: string })[]> {
  const chart = org === undefined ? await loadOrg() : org;
  const reach = handReach(chart, agentId);
  const names = reach.length ? await agentNames(reach.map((r) => r.agentId)) : {};
  return reach.map((r) => ({ ...r, name: names[r.agentId] ?? r.agentId }));
}

// ---- Planning

async function callees(ids: string[]): Promise<Record<string, Callee>> {
  if (!ids.length) return {};
  const [names, rows, specs] = await Promise.all([
    agentNames(ids),
    db().from("agents").select("id, enabled, stage, runs_on").in("id", ids)
      .then((x) => (x.error ? db().from("agents").select("id, enabled").in("id", ids) : x)) as Promise<{ data: { id: string; enabled: boolean; stage?: string | null; runs_on?: string | null }[] | null }>,
    db().from("agent_defs").select("agent_id").eq("active", true).in("agent_id", ids),
  ]);
  const has = new Set((specs.data ?? []).map((s) => s.agent_id as string));
  const out: Record<string, Callee> = {};
  for (const r of rows.data ?? []) out[r.id] = { name: names[r.id] ?? r.id, onDuty: !!r.enabled, retired: r.stage === "retired", claude: r.runs_on === "claude", hasSpec: has.has(r.id) };
  return out;
}

/** Hand-offs the business started in the last hour and day, for the caps. Refused ones don't count. */
async function used(now = Date.now()): Promise<{ hour: number; day: number }> {
  const since = (ms: number) => new Date(now - ms).toISOString();
  const [h, d] = await Promise.all([
    db().from("handoffs").select("id", { count: "exact", head: true }).neq("state", "refused").gte("created_at", since(3600_000)),
    db().from("handoffs").select("id", { count: "exact", head: true }).neq("state", "refused").gte("created_at", since(86_400_000)),
  ]);
  if (h.error || d.error) throw new Error(missing((h.error ?? d.error)!.message));
  return { hour: h.count ?? 0, day: d.count ?? 0 };
}

export interface Planned { askId: string | null; state: "waiting_ok" | "working" | "none"; notes: string[] }

/**
 * Saves the plan from a finished chat run of the agent in the company seat. Each task is checked against the chart
 * and the caps in code; the ones that pass become hand-offs with a share of the ask's budget. At Allow they start at
 * once; at Ask me they wait for an approver's Go. Off never gets here: the tool isn't offered.
 */
export async function planAsk(p: { agentId: string; runId: string; question: string; askedBy: string; tasks: PlanTask[]; spentUsd: number; use: OwnerUse; origin: string }): Promise<Planned> {
  if (p.use === "off") return { askId: null, state: "none", notes: ["Not handed out: Hand out work is Off on its Can do."] };
  const org = await loadOrg();
  const reach = handReach(org, p.agentId, SLICE_DEPTH);
  const [info, counts] = await Promise.all([callees(reach.map((r) => r.agentId)), used()]);
  const checked = checkPlan({ tasks: p.tasks, reach, callees: info, used: counts });
  const notes = checked.refused.map((r) => `Not handed to ${r.agent}: ${r.why}.`);
  if (!checked.ok.length) return { askId: null, state: "none", notes: notes.length ? notes : ["Not handed out: nobody under it on the chart could take it."] };
  const budget = HANDOFF_CAPS.budgetUsd;
  const share = shareOf(budget, p.spentUsd, checked.ok.length);
  if (share < HANDOFF_CAPS.minShareUsd) return { askId: null, state: "none", notes: [...notes, `Not handed out: the question already used the ask’s ${budget.toFixed(2)} dollar budget.`] };
  const specs = await Promise.all(checked.ok.map((t) => loadSpec(t.agentId).catch(() => null)));
  const start = p.use === "allow";
  const now = new Date().toISOString();
  const { data: ask, error } = await db().from("asks").insert({
    agent_id: p.agentId, run_id: p.runId, question: p.question.slice(0, HANDOFF_CAPS.questionChars) || "(no words)", asked_by: p.askedBy.slice(0, 200),
    budget_usd: budget, state: start ? "working" : "waiting_ok", spent_usd: Math.max(0, p.spentUsd), ...(start ? { started_at: now, decided_by: "Allow" } : {}),
  }).select("id").single();
  if (error || !ask) throw new Error(missing(error?.message ?? "the ask wasn’t saved"));
  const rows = checked.ok.map((t, i) => ({
    ask_id: ask.id, depth: 1, from_agent: p.agentId, from_run: p.runId, to_agent: t.agentId, task: cleanTask(t.task),
    cap_usd: capFor(share, specs[i]?.spec.limits.maxCostUsd ?? share), state: start ? "queued" : "waiting_ok",
  }));
  const { data: hos, error: e2 } = await db().from("handoffs").insert(rows).select("id");
  if (e2) { await db().from("asks").update({ state: "failed", ended_at: now }).eq("id", ask.id); throw new Error(missing(e2.message)); }
  if (start) await queueAll(p.origin, (hos ?? []).map((h) => h.id as string));
  return { askId: ask.id as string, state: start ? "working" : "waiting_ok", notes };
}

async function queueAll(origin: string, ids: string[]) {
  const where = origin || env.dashboardUrl || "";
  for (const id of ids) {
    const job = await enqueue("handoff", { handoffId: id }, `handoff:${id}`);
    // without an address to kick, the scheduler starts it within 15 minutes; the ask's own time limit still holds
    if (job && where) await kick(where, job);
  }
}

/** Go on an Ask me plan: an approver's tap. Returns what happened in plain words. */
export async function goAsk(askId: string, by: string, origin: string): Promise<{ ok: boolean; text: string }> {
  const now = new Date().toISOString();
  const { data, error } = await db().from("asks").update({ state: "working", started_at: now, decided_by: by.slice(0, 200) }).eq("id", askId).eq("state", "waiting_ok").select("id");
  if (error) throw new Error(missing(error.message));
  if (!data?.length) return { ok: false, text: "That plan isn’t waiting any more." };
  const { data: hos, error: e2 } = await db().from("handoffs").update({ state: "queued" }).eq("ask_id", askId).eq("state", "waiting_ok").select("id, to_agent");
  if (e2) throw new Error(missing(e2.message));
  await queueAll(origin, (hos ?? []).map((h) => h.id as string));
  const names = await agentNames((hos ?? []).map((h) => h.to_agent as string));
  return { ok: true, text: `Handed out to ${Object.values(names).join(" and ") || "the team"}. The answer comes into the chat when they’re done.` };
}

/** Not now on an Ask me plan: nothing runs. */
export async function skipAsk(askId: string, by: string): Promise<{ ok: boolean; text: string }> {
  const now = new Date().toISOString();
  const { data, error } = await db().from("asks").update({ state: "skipped", ended_at: now, decided_by: by.slice(0, 200) }).eq("id", askId).eq("state", "waiting_ok").select("id");
  if (error) throw new Error(missing(error.message));
  if (!data?.length) return { ok: false, text: "That plan isn’t waiting any more." };
  await db().from("handoffs").update({ state: "stopped", ended_at: now }).eq("ask_id", askId).eq("state", "waiting_ok");
  return { ok: true, text: "Not handed out." };
}

// ---- Running

export const readHandoffPayload = (p: unknown): { handoffId: string } | null => {
  const id = p && typeof p === "object" ? (p as Record<string, unknown>).handoffId : null;
  return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) ? { handoffId: id } : null;
};

async function today(): Promise<string> {
  const tz = await orgTz();
  const d = localDate(tz, 0);
  return `${dayTitle(d)}, ${d} (${tz} time)`;
}

/**
 * The `handoff` job: one run of the callee through withRun. The chart is read again first: a callee no longer
 * directly under the caller, off duty or retired is refused. After it ends, the ask rolls up if nothing else is open.
 */
export async function runHandoff(handoffId: string): Promise<{ failed?: boolean; outcome: string; runId?: string }> {
  const { data: claimed, error } = await db().from("handoffs").update({ state: "working", started_at: new Date().toISOString() }).eq("id", handoffId).eq("state", "queued").select(HO_COLS);
  if (error) throw new Error(missing(error.message));
  const h = claimed?.[0] ? asHo(claimed[0] as Record<string, unknown>) : null;
  if (!h) return { outcome: "That hand-off isn’t queued any more." };
  const { data: askRow } = await db().from("asks").select(ASK_COLS).eq("id", h.ask_id).maybeSingle();
  const ask = askRow ? asAsk(askRow as Record<string, unknown>) : null;
  const end = async (state: "done" | "failed" | "stopped" | "refused", patch: Record<string, unknown>) => {
    await db().from("handoffs").update({ state, ended_at: new Date().toISOString(), ...patch }).eq("id", h.id);
    await rollUp(h.ask_id).catch((e) => console.error(`[handoffs] roll up ${h.ask_id}`, e instanceof Error ? e.message : e));
  };
  if (!ask || ask.state !== "working") { await end("stopped", { result: "Stopped before it started." }); return { outcome: "The ask had already ended." }; }
  // the line is read from the chart again at the hand-off, never from the plan
  const reach = handReach(await loadOrg(), h.from_agent, h.depth);
  if (!reach.some((r) => r.agentId === h.to_agent)) { await end("refused", { result: "No longer directly under the agent that asked, on the org chart." }); return { failed: true, outcome: "Refused: not on a line from the caller." }; }
  const loaded = await loadSpec(h.to_agent).catch(() => null);
  if (!loaded) { await end("refused", { result: "Has no saved version." }); return { failed: true, outcome: "Refused: no saved version." }; }
  const [names, block, when] = await Promise.all([agentNames([h.from_agent]), loadMemory(h.to_agent).then((m) => m.block, () => ""), today()]);
  const base = loaded.spec;
  // a hand-off lends nothing: the callee's own tools, minus report tools (nothing is filed for the owner from a hand-off)
  const spec: AgentSpec = { ...base, tools: base.tools.filter((id) => TOOLS[id]?.kind !== "report"), limits: { maxSteps: base.limits.maxSteps, maxCostUsd: capFor(h.cap_usd, base.limits.maxCostUsd) }, outputName: "hand-off result" };
  let result: string | null = null, outside = false;
  try {
    const res = await withRun(h.to_agent, "handoff", async (runId) => {
      await db().from("handoffs").update({ to_run: runId }).eq("id", h.id);
      const r = await runExplore(spec, {
        agentId: h.to_agent, runId, memoryBlock: block, deliver: true, chat: true,
        prompt: taskPrompt({ from: names[h.from_agent] ?? h.from_agent, task: h.task, question: ask.question, today: when }),
      });
      result = r.finished && r.result ? r.result : r.summary;
      outside = r.outside ?? true;
      return { status: r.status, summary: r.summary, tokensIn: r.tokensIn, tokensOut: r.tokensOut, costUsd: r.costUsd, metrics: r.metrics };
    }, { parent: h.from_run ?? undefined });
    const ok = res.status === "ok";
    await end(ok ? "done" : "failed", { to_run: res.runId, result: String(result ?? res.summary).slice(0, HANDOFF_CAPS.resultChars), outside, cost_usd: res.costUsd ?? 0 });
    return { failed: !ok, outcome: res.summary.slice(0, 900), runId: res.runId };
  } catch (e) {
    const why = (e instanceof Error ? e.message : String(e)).slice(0, 300);
    await end("failed", { result: `Didn’t finish: ${why}` });
    return { failed: true, outcome: why };
  }
}

/** Spend of an ask, worked out in code from its runs: the planning chat run, each hand-off run and the answer. */
async function spentOn(ask: AskRow, hos: HandoffRow[], extraRun?: string | null): Promise<number> {
  const ids = [ask.run_id, ...hos.map((h) => h.to_run), extraRun].filter((x): x is string => !!x);
  if (!ids.length) return 0;
  const { data } = await db().from("agent_runs").select("cost_usd").in("id", ids);
  return (data ?? []).reduce((s, r) => s + num(r.cost_usd), 0);
}

/**
 * When every hand-off of a working ask has ended, the caller runs once more (trigger "rollup", parent = its chat
 * run) and writes the one answer into the chat. Only one worker wins the claim.
 */
export async function rollUp(askId: string, timedOut = false): Promise<boolean> {
  const { data: hoRows, error } = await db().from("handoffs").select(HO_COLS).eq("ask_id", askId).order("created_at");
  if (error) throw new Error(missing(error.message));
  const hos = (hoRows ?? []).map((r) => asHo(r as Record<string, unknown>));
  if (!allEnded(hos)) return false;
  const { data: won } = await db().from("asks").update({ state: "rolling_up" }).eq("id", askId).eq("state", "working").select(ASK_COLS);
  const ask = won?.[0] ? asAsk(won[0] as Record<string, unknown>) : null;
  if (!ask) return false;
  const finish = async (state: "done" | "failed", answerRun: string | null) => {
    const spent = await spentOn(ask, hos, answerRun).catch(() => ask.spent_usd);
    await db().from("asks").update({ state, ended_at: new Date().toISOString(), answer_run_id: answerRun, spent_usd: Math.round(spent * 10000) / 10000 }).eq("id", ask.id);
    return spent;
  };
  const { keepChat } = await import("@/core/avery-chat");
  try {
    const loaded = await loadSpec(ask.agent_id);
    if (!loaded) throw new Error("the agent that asked has no saved version");
    const names = await agentNames(hos.map((h) => h.to_agent));
    const org = await loadOrg();
    const seatName = (id: string) => org?.seats.find((s) => s.holder === "agent" && s.agentId === id)?.title ?? null;
    const tasks: DoneTask[] = hos.map((h) => ({ name: names[h.to_agent] ?? h.to_agent, seat: seatName(h.to_agent), state: h.state, result: h.result, outside: h.outside, costUsd: h.cost_usd }));
    const base = loaded.spec;
    const spec: AgentSpec = {
      ...base, effort: "low", outputName: "ask answer",
      goodResult: "A short plain answer, at most about 150 words. Every number exactly as a result gave it.",
      tools: base.tools.filter((id) => TOOLS[id]?.kind === "read" || TOOLS[id]?.kind === "calculate").filter((id) => !TOOLS[id]?.server),
      limits: { maxSteps: Math.min(base.limits.maxSteps, 4), maxCostUsd: Math.min(base.limits.maxCostUsd, 0.25) },
    };
    let said: string | null = null, finished = false;
    const prompt = rollupPrompt({ question: ask.question, tasks, today: await today(), timedOut });
    const res = await withRun(ask.agent_id, "rollup", async (runId) => {
      const r = await runExplore(spec, { agentId: ask.agent_id, runId, chat: true, deliver: false, prompt });
      said = r.result; finished = r.finished;
      return { status: r.status, summary: r.summary, tokensIn: r.tokensIn, tokensOut: r.tokensOut, costUsd: r.costUsd, metrics: r.metrics };
    }, ask.run_id ? { parent: ask.run_id } : {});
    const spent = await finish(res.status === "ok" ? "done" : "failed", res.runId);
    const reply = res.status === "skipped" ? `The team’s work is back, but I can’t write the answer right now: ${res.summary}` : (finished && said ? String(said) : res.summary);
    await keepChat({ role: "avery", text: reply, run_id: res.runId, notes: [answerLine({ runs: hos.filter((h) => !!h.to_run).length + 1, spentUsd: spent, budgetUsd: ask.budget_usd })] });
    return true;
  } catch (e) {
    const runs = hos.filter((h) => !!h.to_run).length;
    const spent = await finish("failed", null);
    await keepChat({ role: "avery", text: `The team’s work is back, but I couldn’t write one answer (${(e instanceof Error ? e.message : String(e)).slice(0, 160)}). What came back: ${hos.map((h) => `${h.to_agent}, ${firstLine(h.result, 100) || h.state}`).join("; ")}.`, run_id: null, notes: [answerLine({ runs, spentUsd: spent, budgetUsd: ask.budget_usd })] }).catch(() => false);
    return false;
  }
}

/**
 * The scheduler's sweep: an ask past its 30 minutes stops its open hand-offs and answers with what came back, and an
 * Ask me plan nobody answered in a day is closed. Returns how many asks it ended.
 */
export async function endLostAsks(now = Date.now()): Promise<number> {
  const old = new Date(now - HANDOFF_CAPS.minutes * 60_000).toISOString();
  const { data, error } = await db().from("asks").select("id, started_at").eq("state", "working").lt("started_at", old).limit(20);
  if (error) { if (/asks|schema cache/.test(error.message)) return 0; throw new Error(error.message); }
  let n = 0;
  for (const a of data ?? []) {
    if (!pastTime(a.started_at as string | null, now)) continue;
    await db().from("handoffs").update({ state: "stopped", ended_at: new Date(now).toISOString(), result: `Stopped at the ask’s ${HANDOFF_CAPS.minutes}-minute limit.` }).eq("ask_id", a.id).in("state", ["queued", "working", "waiting_ok"]);
    if (await rollUp(a.id as string, true)) n++;
  }
  // an Ask me plan waits a day at most
  await db().from("asks").update({ state: "skipped", ended_at: new Date(now).toISOString(), decided_by: "nobody, after a day" }).eq("state", "waiting_ok").lt("created_at", new Date(now - 86_400_000).toISOString());
  return n;
}

// ---- Views

export interface AskView {
  id: string; state: string; question: string; budgetUsd: number; spentUsd: number; createdAt: string; answerRunId: string | null; runId: string | null;
  rows: { id: string; agentId: string; name: string; seat: string | null; task: string; state: string; result: string | null; runId: string | null; costUsd: number; outside: boolean }[];
}

/** The asks planned in these chat runs or answered in them, for the cards in the chat. Empty before the migration. */
export async function asksForRuns(runIds: string[]): Promise<AskView[]> {
  const ids = runIds.filter(Boolean);
  if (!ids.length) return [];
  const list = `(${ids.join(",")})`;
  const { data, error } = await db().from("asks").select(ASK_COLS).or(`run_id.in.${list},answer_run_id.in.${list}`).limit(60);
  if (error || !data?.length) return [];
  return views((data as Record<string, unknown>[]).map(asAsk));
}

/** Ask me plans waiting for Go, newest first, for Approvals. */
export async function waitingAsks(): Promise<AskView[]> {
  const { data, error } = await db().from("asks").select(ASK_COLS).eq("state", "waiting_ok").order("created_at", { ascending: false }).limit(10);
  if (error || !data?.length) return [];
  return views((data as Record<string, unknown>[]).map(asAsk));
}

/** The latest asks one agent handed out, for its Can do row. */
export async function recentAsks(agentId: string, limit = 3): Promise<AskView[]> {
  const { data, error } = await db().from("asks").select(ASK_COLS).eq("agent_id", agentId).neq("state", "skipped").order("created_at", { ascending: false }).limit(limit);
  if (error || !data?.length) return [];
  return views((data as Record<string, unknown>[]).map(asAsk));
}

async function views(asks: AskRow[]): Promise<AskView[]> {
  const { data } = await db().from("handoffs").select(HO_COLS).in("ask_id", asks.map((a) => a.id)).order("created_at");
  const hos = (data ?? []).map((r) => asHo(r as Record<string, unknown>));
  const [names, org] = await Promise.all([agentNames([...new Set(hos.map((h) => h.to_agent))]), loadOrg().catch(() => null)]);
  const seatOf = (id: string) => {
    const s = org?.seats.find((x) => x.holder === "agent" && x.agentId === id);
    if (!s) return null;
    const d = s.departmentId ? org?.departments.find((x) => x.id === s.departmentId)?.name : null;
    return d ? `${d} head` : s.title;
  };
  return asks.map((a) => ({
    id: a.id, state: a.state, question: a.question, budgetUsd: a.budget_usd, createdAt: a.created_at, answerRunId: a.answer_run_id, runId: a.run_id,
    // money while it runs is the sum of what has ended so far, worked out in code; the final figure is saved on the ask
    spentUsd: a.state === "done" || a.state === "failed" ? a.spent_usd : a.spent_usd + hos.filter((h) => h.ask_id === a.id).reduce((s, h) => s + h.cost_usd, 0),
    rows: hos.filter((h) => h.ask_id === a.id).map((h) => ({ id: h.id, agentId: h.to_agent, name: names[h.to_agent] ?? h.to_agent, seat: seatOf(h.to_agent), task: h.task, state: h.state, result: h.result, runId: h.to_run, costUsd: h.cost_usd, outside: h.outside })),
  }));
}

/** One ask with its hand-offs, for the work card's poll. Null when it isn't there. */
export async function askById(id: string): Promise<AskView | null> {
  const { data, error } = await db().from("asks").select(ASK_COLS).eq("id", id).maybeSingle();
  if (error || !data) return null;
  return (await views([asAsk(data as Record<string, unknown>)]))[0] ?? null;
}
