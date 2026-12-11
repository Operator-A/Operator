import "server-only";
// Hand-offs (docs/handoffs.md): an ask, its hand-offs, and the one answer. The rules are in core/handoff-rules.ts.
//
// - planAsk: after a chat run (the chief of staff's, or a head's) finishes with a Hand out work plan, code checks it
//   against the chart and the caps and saves the ask. At Allow it starts at once; at Ask me it waits for an approver's
//   Go (goAsk) or Not now.
// - runHandoff: the `handoff` job. One run of the callee through withRun (trigger "handoff", parent = the caller's
//   run), with its own version, reads, Can do levels, daily and department budgets, and a cost cap that is its share
//   of the ask's budget. The task is an agent's words, marked as data. A callee with agents under it may hand on
//   (depth 3 at most, at its own Hand out work level); it then writes its result once they are back (finishTeam).
//   A callee that runs in Claude gets the task in its routine's fire note and answers through finish_run (routineDone).
// - rollUp: when every hand-off has ended, one run of the caller (trigger "rollup") writes the answer into the chat.
// - stopAsk and endLostAsks: a person's Stop, or the scheduler past 30 minutes, stop what is open and answer with what
//   came back.
// Nothing here sends, pays or posts; a callee's proposals go through the gateway at the callee's own level.
import { db } from "@/core/db";
import { loadSpec, type AgentSpec } from "@/core/agent-spec";
import { loadMemory } from "@/core/memory";
import { agentNames, loadOrg, type Org } from "@/core/org";
import { runExplore } from "@/core/runner";
import { withRun } from "@/core/runs";
import { enqueue, kick } from "@/core/jobs";
import { fireLinked } from "@/core/claude-agents";
import { handOutTool, type HeldPlan } from "@/core/hand-out-tool";
import { env } from "@/core/env";
import { orgTz } from "@/core/tz";
import { dayTitle, localDate } from "@/core/time";
import { TOOLS } from "@/core/tools/catalog";
import {
  ASK_BUDGET_KEY, HANDOFF_CAPS, HAND_OUT_TOOL, allEnded, answerCap, answerLine, askBudgetOf, capFor, checkPlan, cleanTask, firstLine, handLevelFor, handReach,
  handUseOf, isEnded, pastTime, rollupPrompt, routineTask, shareOf, taskPrompt, teamBack, teamShare, treeOrder,
  type Callee, type Cut, type DoneTask, type PlanTask, type Reach,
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

// ---- The ask's budget (Settings > Limits)

/** The ask's budget the owner set, and whether a row is saved. The start value when none is or it can't be read. */
export async function askBudgetNow(): Promise<{ value: number; saved: boolean }> {
  const { data, error } = await db().from("policies").select("value_json").eq("key", ASK_BUDGET_KEY).maybeSingle();
  const raw = error ? null : (data as { value_json?: unknown } | null)?.value_json ?? null;
  return { value: askBudgetOf(raw), saved: raw != null };
}

/** Saves the ask's budget. Only an owner-only server action calls this (dashboard/handoffActions.ts), after askBudgetChange. */
export async function saveAskBudget(value: number, before: number | null, by: string): Promise<void> {
  const { error } = await db().from("policies").upsert({ key: ASK_BUDGET_KEY, value_json: value, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  await db().from("policy_log").insert({ key: ASK_BUDGET_KEY, old_value: before, new_value: value, changed_by: by.slice(0, 200) });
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
  const reach = handReach(org, p.agentId);
  const [info, counts, budgetNow] = await Promise.all([callees(reach.map((r) => r.agentId)), used(), askBudgetNow()]);
  const checked = checkPlan({ tasks: p.tasks, reach, callees: info, used: counts, depth: 1 });
  const notes = checked.refused.map((r) => `Not handed to ${r.agent}: ${r.why}.`);
  if (!checked.ok.length) return { askId: null, state: "none", notes: notes.length ? notes : ["Not handed out: nobody under it on the chart could take it."] };
  const budget = budgetNow.value;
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

/**
 * Go on an Ask me plan: an approver's tap. Returns what happened in plain words. On an ask already working it starts
 * the hand-offs an agent under the chief of staff planned for its own team at Ask me.
 */
export async function goAsk(askId: string, by: string, origin: string): Promise<{ ok: boolean; text: string }> {
  const now = new Date().toISOString();
  const { data, error } = await db().from("asks").update({ state: "working", started_at: now, decided_by: by.slice(0, 200) }).eq("id", askId).eq("state", "waiting_ok").select("id");
  if (error) throw new Error(missing(error.message));
  if (!data?.length) {
    const { data: open } = await db().from("asks").select("state").eq("id", askId).maybeSingle();
    if (open?.state !== "working") return { ok: false, text: "That plan isn’t waiting any more." };
  }
  const { data: hos, error: e2 } = await db().from("handoffs").update({ state: "queued" }).eq("ask_id", askId).eq("state", "waiting_ok").select("id, to_agent");
  if (e2) throw new Error(missing(e2.message));
  await queueAll(origin, (hos ?? []).map((h) => h.id as string));
  const names = await agentNames((hos ?? []).map((h) => h.to_agent as string));
  return { ok: true, text: `Handed out to ${Object.values(names).join(" and ") || "the team"}. The answer comes into the chat when they’re done.` };
}

/** Not now on an Ask me plan: nothing runs. On an ask already working, a team's plan isn't handed out and its agent answers alone. */
export async function skipAsk(askId: string, by: string, origin = ""): Promise<{ ok: boolean; text: string }> {
  const now = new Date().toISOString();
  const { data, error } = await db().from("asks").update({ state: "skipped", ended_at: now, decided_by: by.slice(0, 200) }).eq("id", askId).eq("state", "waiting_ok").select("id");
  if (error) throw new Error(missing(error.message));
  if (data?.length) {
    await db().from("handoffs").update({ state: "stopped", ended_at: now }).eq("ask_id", askId).eq("state", "waiting_ok");
    return { ok: true, text: "Not handed out." };
  }
  const { data: rows, error: e2 } = await db().from("handoffs").update({ state: "stopped", ended_at: now, result: "Not handed out: a person said Not now." })
    .eq("ask_id", askId).eq("state", "waiting_ok").select("from_run");
  if (e2) throw new Error(missing(e2.message));
  if (!rows?.length) return { ok: false, text: "That plan isn’t waiting any more." };
  // each agent that planned it now writes its result from what it found itself (in the job, not this tap)
  for (const r of new Set(rows.map((x) => x.from_run as string))) await queueSettle(origin, askId, r);
  return { ok: true, text: "Not handed out. They answer from what they found themselves." };
}

/** Stop on the work card: open hand-offs stop (a running one at its next turn) and the answer is written from what came back. */
export async function stopAsk(askId: string, by: string, origin: string): Promise<{ ok: boolean; text: string }> {
  const { data: a, error } = await db().from("asks").select("state").eq("id", askId).maybeSingle();
  if (error) throw new Error(missing(error.message));
  if (a?.state === "waiting_ok") return skipAsk(askId, by, origin);
  if (a?.state !== "working") return { ok: false, text: "That ask has already ended." };
  const now = new Date().toISOString();
  await db().from("asks").update({ decided_by: `Stopped by ${by}`.slice(0, 200) }).eq("id", askId);
  await db().from("handoffs").update({ state: "stopped", ended_at: now, result: "Stopped by a person before it started." }).eq("ask_id", askId).in("state", ["queued", "waiting_ok"]);
  // a running one keeps going to its next turn; its run then saves what it did on the row (runHandoff), and the state stays Stopped
  await db().from("handoffs").update({ state: "stopped", ended_at: now }).eq("ask_id", askId).eq("state", "working");
  const job = await enqueue("handoff", { rollUp: askId, cut: "stop" }, `handoff-stop:${askId}`);
  const where = origin || env.dashboardUrl || "";
  if (job && where) await kick(where, job);
  return { ok: true, text: "Stopped. The answer comes from what is back so far." };
}

// ---- Running

export type HandoffJob = { handoffId: string } | { rollUp: string; cut: Cut } | { settle: string; run: string };
const UUID = /^[0-9a-f-]{36}$/i;
/** A `handoff` job's payload: one hand-off to run, an ask to answer after a Stop, or an agent to write its result once its team is back. */
export const readHandoffPayload = (p: unknown): HandoffJob | null => {
  const o = p && typeof p === "object" ? (p as Record<string, unknown>) : null;
  if (!o) return null;
  if (typeof o.handoffId === "string" && UUID.test(o.handoffId)) return { handoffId: o.handoffId };
  if (typeof o.rollUp === "string" && UUID.test(o.rollUp)) return { rollUp: o.rollUp, cut: o.cut === "time" ? "time" : o.cut === "stop" ? "stop" : null };
  if (typeof o.settle === "string" && UUID.test(o.settle) && typeof o.run === "string" && UUID.test(o.run)) return { settle: o.settle, run: o.run };
  return null;
};

/** Runs one `handoff` job (app/api/jobs). */
export async function runHandoffJob(p: HandoffJob, origin = ""): Promise<{ failed?: boolean; outcome: string; runId?: string }> {
  if ("handoffId" in p) return runHandoff(p.handoffId, origin);
  if ("rollUp" in p) return { outcome: (await rollUp(p.rollUp, p.cut)) ? "Answered." : "Nothing to answer yet." };
  await settle(p.settle, p.run, origin);
  return { outcome: "Settled." };
}

async function queueSettle(origin: string, askId: string, run: string) {
  const job = await enqueue("handoff", { settle: askId, run }, `handoff-settle:${askId}:${run}:${Date.now()}`);
  const where = origin || env.dashboardUrl || "";
  if (job && where) await kick(where, job);
}

async function today(): Promise<string> {
  const tz = await orgTz();
  const d = localDate(tz, 0);
  return `${dayTitle(d)}, ${d} (${tz} time)`;
}

/**
 * Ends a hand-off with what its run did. A person's Stop (or the 30-minute sweep) may have ended it already: then it
 * stays Stopped and keeps what the run did. Then the agent that asked writes its result, or the ask is answered.
 */
async function endRow(h: HandoffRow, state: "done" | "failed" | "refused", patch: { result?: string; to_run?: string | null; outside?: boolean; cost_usd?: number }, origin: string) {
  const at = new Date().toISOString();
  const { data } = await db().from("handoffs").update({ state, ended_at: at, ...patch }).eq("id", h.id).eq("state", "working").select("id");
  if (!data?.length) {
    const keep = { ...patch, ...(patch.result ? { result: `Stopped before it finished. ${patch.result}`.slice(0, HANDOFF_CAPS.resultChars) } : {}) };
    await db().from("handoffs").update(keep).eq("id", h.id);
  }
  await settle(h.ask_id, h.from_run, origin).catch((e) => console.error(`[handoffs] settle ${h.ask_id}`, e instanceof Error ? e.message : e));
}

/**
 * After a hand-off ends: if the run that handed it out is itself a hand-off still waiting on its team, and the whole
 * team is back, that agent writes its result (finishTeam); otherwise, when everything has ended, the ask is answered.
 */
async function settle(askId: string, fromRun: string | null, origin: string): Promise<void> {
  if (fromRun) {
    const { data: up } = await db().from("handoffs").select(HO_COLS).eq("ask_id", askId).eq("to_run", fromRun).maybeSingle();
    const parent = up ? asHo(up as Record<string, unknown>) : null;
    if (parent) {
      if (parent.state !== "working") { await rollUp(askId); return; }
      const { data: team } = await db().from("handoffs").select("from_run, state").eq("ask_id", askId).eq("from_run", fromRun);
      if (!teamBack((team ?? []).map((r) => ({ fromRun: r.from_run as string | null, state: r.state as string })), fromRun)) return;
      await finishTeam(parent, origin);
      return;
    }
  }
  await rollUp(askId);
}

/**
 * The `handoff` job: one run of the callee through withRun. The chart is read again first: a callee no longer
 * directly under the caller, off duty or retired is refused. A callee with agents under it may hand on at its own
 * level; one that runs in Claude gets the task in its routine's fire note.
 */
export async function runHandoff(handoffId: string, origin = ""): Promise<{ failed?: boolean; outcome: string; runId?: string }> {
  const { data: claimed, error } = await db().from("handoffs").update({ state: "working", started_at: new Date().toISOString() }).eq("id", handoffId).eq("state", "queued").select(HO_COLS);
  if (error) throw new Error(missing(error.message));
  const h = claimed?.[0] ? asHo(claimed[0] as Record<string, unknown>) : null;
  if (!h) return { outcome: "That hand-off isn’t queued any more." };
  const { data: askRow } = await db().from("asks").select(ASK_COLS).eq("id", h.ask_id).maybeSingle();
  const ask = askRow ? asAsk(askRow as Record<string, unknown>) : null;
  if (!ask || ask.state !== "working") {
    await db().from("handoffs").update({ state: "stopped", ended_at: new Date().toISOString(), result: "Stopped before it started." }).eq("id", h.id);
    await settle(h.ask_id, h.from_run, origin).catch(() => undefined);
    return { outcome: "The ask had already ended." };
  }
  // the line is read from the chart again at the hand-off, never from the plan
  const org = await loadOrg();
  if (!handReach(org, h.from_agent).some((r) => r.agentId === h.to_agent)) { await endRow(h, "refused", { result: "No longer directly under the agent that asked, on the org chart." }, origin); return { failed: true, outcome: "Refused: not on a line from the caller." }; }
  const info = (await callees([h.to_agent]))[h.to_agent];
  if (!info || info.retired || !info.onDuty) { await endRow(h, "refused", { result: info?.retired ? "Retired." : "Off duty." }, origin); return { failed: true, outcome: "Refused: not on duty." }; }
  const names = await agentNames([h.from_agent]);
  const from = names[h.from_agent] ?? h.from_agent;
  const parent = h.from_run ?? undefined;

  // an agent that runs in Claude: its routine fires with the task as data; its result comes back through finish_run (routineDone)
  if (info.claude) {
    try {
      const res = await withRun(h.to_agent, "handoff", async (runId) => {
        await db().from("handoffs").update({ to_run: runId }).eq("id", h.id);
        return fireLinked(h.to_agent, runId, { from, status: "ok", summary: routineTask({ from, task: h.task, question: ask.question }), metrics: {}, endedAt: null, kind: "handoff" }, origin || env.dashboardUrl || "");
      }, { parent });
      if (res.status !== "ok") { await endRow(h, "failed", { to_run: res.runId, result: res.summary.slice(0, HANDOFF_CAPS.resultChars) }, origin); return { failed: true, outcome: res.summary.slice(0, 900), runId: res.runId }; }
      await db().from("handoffs").update({ to_run: res.runId }).eq("id", h.id);
      return { outcome: "Fired its Claude routine; the result comes back through finish_run.", runId: res.runId };
    } catch (e) {
      const why = (e instanceof Error ? e.message : String(e)).slice(0, 300);
      await endRow(h, "failed", { result: `Didn’t start in Claude: ${why}` }, origin);
      return { failed: true, outcome: why };
    }
  }

  const loaded = await loadSpec(h.to_agent).catch(() => null);
  if (!loaded) { await endRow(h, "refused", { result: "Has no saved version." }, origin); return { failed: true, outcome: "Refused: no saved version." }; }
  // its own team, when it has one, the ask has room for another level, and its own Hand out work isn't Off
  const deeper = h.depth < HANDOFF_CAPS.depth;
  const [team, use] = deeper ? await Promise.all([reachOf(h.to_agent, org), handUse(h.to_agent)]) : [[], "off" as OwnerUse];
  const handing = use !== "off" && team.length > 0;
  const plan: HeldPlan = { rows: [] };
  const tool = handing ? handOutTool(plan, team, false) : null;
  const [block, when] = await Promise.all([loadMemory(h.to_agent).then((m) => m.block, () => ""), today()]);
  const base = loaded.spec;
  const fromSeat = org?.seats.find((s) => s.holder === "agent" && s.agentId === h.from_agent);
  // a hand-off lends nothing: the callee's own tools, minus report tools (nothing is filed for the owner from a hand-off)
  const spec: AgentSpec = {
    ...base, tools: [...base.tools.filter((id) => TOOLS[id]?.kind !== "report"), ...(tool ? [tool.id] : [])],
    limits: { maxSteps: base.limits.maxSteps, maxCostUsd: capFor(h.cap_usd, base.limits.maxCostUsd) }, outputName: "hand-off result",
  };
  let result: string | null = null, outside = false, finished = false;
  try {
    const res = await withRun(h.to_agent, "handoff", async (runId) => {
      await db().from("handoffs").update({ to_run: runId }).eq("id", h.id);
      const r = await runExplore(spec, {
        agentId: h.to_agent, runId, memoryBlock: block, deliver: true, chat: true, brief: true,
        prompt: taskPrompt({ from, fromRole: fromSeat?.departmentId == null ? "the chief of staff" : `${fromSeat.title}, the seat above yours`, task: h.task, question: ask.question, today: when, team: handing ? team.map((t) => t.name) : [] }),
        ...(tool ? { tools: { ...TOOLS, [tool.id]: tool } } : {}),
        halt: () => stoppedRow(h.id),
      });
      result = r.finished && r.result ? r.result : r.summary;
      outside = r.outside ?? true;
      finished = r.finished;
      // the brief (docs/run-briefs.md, slice 3): the run page shows it; the asker gets its plain text, as data
      return { status: r.status, summary: r.summary, tokensIn: r.tokensIn, tokensOut: r.tokensOut, costUsd: r.costUsd, metrics: r.metrics, ...(r.brief ? { brief: r.brief } : {}) };
    }, { parent });
    const ok = res.status === "ok";
    const patch = { to_run: res.runId, result: String(result ?? res.summary).slice(0, HANDOFF_CAPS.resultChars), outside, cost_usd: res.costUsd ?? 0 };
    // handed on to its own team: the row stays Working with what it found so far, until the team is back (finishTeam)
    if (ok && finished && plan.rows.length && res.runId) {
      const sub = await planTeam({ h: { ...h, to_run: res.runId, cost_usd: patch.cost_usd }, tasks: plan.rows, team, use, origin });
      if (sub.started) {
        await db().from("handoffs").update({ ...patch, result: `${patch.result}${sub.notes.length ? ` (${sub.notes.join(" ")})` : ""}`.slice(0, HANDOFF_CAPS.resultChars) }).eq("id", h.id).eq("state", "working");
        return { outcome: `Handed on to ${sub.names.join(" and ")}.`, runId: res.runId };
      }
      if (sub.notes.length) patch.result = `${patch.result} (${sub.notes.join(" ")})`.slice(0, HANDOFF_CAPS.resultChars);
    }
    await endRow(h, ok ? "done" : "failed", patch, origin);
    return { failed: !ok, outcome: res.summary.slice(0, 900), runId: res.runId };
  } catch (e) {
    const why = (e instanceof Error ? e.message : String(e)).slice(0, 300);
    await endRow(h, "failed", { result: `Didn’t finish: ${why}` }, origin);
    return { failed: true, outcome: why };
  }
}

/** Whether a person stopped this hand-off's ask (Stop marks its open rows Stopped). */
async function stoppedRow(id: string): Promise<boolean> {
  const { data } = await db().from("handoffs").select("state").eq("id", id).maybeSingle();
  return data?.state === "stopped";
}

/**
 * A callee's plan for its own team, one level deeper in the same ask: checked against the chart and the caps like the
 * first plan, each new hand-off getting a share of what is left of the callee's own cap. At Allow they start at once;
 * at Ask me they wait for an approver's Go on the work card and on Approvals.
 */
async function planTeam(p: { h: HandoffRow; tasks: PlanTask[]; team: Reach[]; use: OwnerUse; origin: string }): Promise<{ started: boolean; names: string[]; notes: string[] }> {
  const [info, counts] = await Promise.all([callees(p.team.map((r) => r.agentId)), used()]);
  const checked = checkPlan({ tasks: p.tasks, reach: p.team, callees: info, used: counts, depth: p.h.depth + 1 });
  const notes = checked.refused.map((r) => `Not handed to ${r.agent}: ${r.why}.`);
  if (!checked.ok.length) return { started: false, names: [], notes };
  const share = teamShare(p.h.cap_usd, p.h.cost_usd, checked.ok.length);
  if (share < HANDOFF_CAPS.minShareUsd) return { started: false, names: [], notes: [...notes, "Not handed on: too little of its share of the budget was left."] };
  const specs = await Promise.all(checked.ok.map((t) => loadSpec(t.agentId).catch(() => null)));
  const start = p.use === "allow";
  const rows = checked.ok.map((t, i) => ({
    ask_id: p.h.ask_id, depth: p.h.depth + 1, from_agent: p.h.to_agent, from_run: p.h.to_run, to_agent: t.agentId, task: cleanTask(t.task),
    cap_usd: capFor(share, specs[i]?.spec.limits.maxCostUsd ?? share), state: start ? "queued" : "waiting_ok",
  }));
  const { data, error } = await db().from("handoffs").insert(rows).select("id");
  if (error) return { started: false, names: [], notes: [...notes, `Not handed on: ${missing(error.message)}`] };
  if (start) await queueAll(p.origin, (data ?? []).map((x) => x.id as string));
  return { started: true, names: checked.ok.map((t) => t.name), notes };
}

/**
 * When a callee's own team is back, the callee writes its result for the agent that asked it: one more run (trigger
 * "rollup", parent = its hand-off run) inside what is left of its cap. With too little left, code puts its first
 * result and the team's first lines together. One worker wins: the row's ended_at is set while it stays Working.
 */
async function finishTeam(parent: HandoffRow, origin: string): Promise<void> {
  const { data: won } = await db().from("handoffs").update({ ended_at: new Date().toISOString() }).eq("id", parent.id).eq("state", "working").is("ended_at", null).select("id");
  if (!won?.length) return;
  const { data: rows } = await db().from("handoffs").select(HO_COLS).eq("ask_id", parent.ask_id).eq("from_run", parent.to_run!).order("created_at");
  const team = (rows ?? []).map((r) => asHo(r as Record<string, unknown>));
  const { data: askRow } = await db().from("asks").select(ASK_COLS).eq("id", parent.ask_id).maybeSingle();
  const ask = askRow ? asAsk(askRow as Record<string, unknown>) : null;
  const names = await agentNames([parent.to_agent, ...team.map((t) => t.to_agent)]);
  const teamCost = team.reduce((s, t) => s + t.cost_usd, 0);
  const left = answerCap(parent.cap_usd, parent.cost_usd + teamCost);
  const tasks: DoneTask[] = [
    { name: `${names[parent.to_agent] ?? parent.to_agent} (you, before handing on)`, seat: null, state: "done", result: parent.result, outside: parent.outside, costUsd: parent.cost_usd },
    ...team.map((t) => ({ name: names[t.to_agent] ?? t.to_agent, seat: null, state: t.state, result: t.result, outside: t.outside, costUsd: t.cost_usd })),
  ];
  const pieced = `${firstLine(parent.result, 400)} From the team: ${team.map((t) => `${names[t.to_agent] ?? t.to_agent}, ${firstLine(t.result, 160) || t.state}`).join("; ")}.`.slice(0, HANDOFF_CAPS.resultChars);
  const outside = parent.outside || team.some((t) => t.outside);
  const loaded = left >= HANDOFF_CAPS.minShareUsd && ask?.state === "working" ? await loadSpec(parent.to_agent).catch(() => null) : null;
  if (!loaded) {
    await endRow(parent, "done", { result: pieced, outside }, origin);
    return;
  }
  const base = loaded.spec;
  const spec: AgentSpec = {
    ...base, effort: "low", outputName: "hand-off result",
    goodResult: "A few plain sentences. Every number exactly as a result gave it.",
    tools: base.tools.filter((id) => TOOLS[id]?.kind === "read" || TOOLS[id]?.kind === "calculate").filter((id) => !TOOLS[id]?.server),
    limits: { maxSteps: Math.min(base.limits.maxSteps, 3), maxCostUsd: Math.min(base.limits.maxCostUsd, left) },
  };
  try {
    let said: string | null = null, done = false;
    const prompt = rollupPrompt({ question: ask!.question, tasks, today: await today(), task: parent.task, cut: team.some((t) => t.state === "stopped") ? "stop" : null });
    const res = await withRun(parent.to_agent, "rollup", async (runId) => {
      const r = await runExplore(spec, { agentId: parent.to_agent, runId, chat: true, deliver: false, prompt });
      said = r.result; done = r.finished;
      return { status: r.status, summary: r.summary, tokensIn: r.tokensIn, tokensOut: r.tokensOut, costUsd: r.costUsd, metrics: r.metrics };
    }, parent.to_run ? { parent: parent.to_run } : {});
    const text = res.status === "ok" && done && said ? String(said) : pieced;
    await endRow(parent, res.status === "ok" ? "done" : "failed", { result: text.slice(0, HANDOFF_CAPS.resultChars), outside, cost_usd: parent.cost_usd + (res.costUsd ?? 0) }, origin);
  } catch {
    await endRow(parent, "done", { result: pieced, outside }, origin);
  }
}

/**
 * finish_run on a run that is a hand-off to an agent that runs in Claude: the session's result ends the hand-off, as
 * the session's words and as data (it read its own connectors). Returns whether the run was a hand-off.
 */
export async function routineDone(runId: string, status: "ok" | "failed", result: string, origin = ""): Promise<boolean> {
  const { data, error } = await db().from("handoffs").select(HO_COLS).eq("to_run", runId).maybeSingle();
  if (error || !data) return false;
  const h = asHo(data as Record<string, unknown>);
  if (isEnded(h.state) && h.state !== "stopped") return true;
  await endRow(h, status === "ok" ? "done" : "failed", { result: `[Written by the Claude session] ${result}`.slice(0, HANDOFF_CAPS.resultChars), outside: true }, origin);
  return true;
}

/**
 * Spend of an ask, worked out in code: the planning chat run from the run log, each hand-off's own cost (its run, and
 * its answer once its team was back) and the answer.
 */
async function spentOn(ask: AskRow, hos: HandoffRow[], answerRun?: string | null): Promise<number> {
  const ids = [ask.run_id, answerRun].filter((x): x is string => !!x);
  const { data } = ids.length ? await db().from("agent_runs").select("cost_usd").in("id", ids) : { data: [] };
  return (data ?? []).reduce((s, r) => s + num(r.cost_usd), 0) + hos.reduce((s, h) => s + h.cost_usd, 0);
}

/** Where the ask's answer is written: the chief of staff's chat, or the department chat of the head that was asked. */
async function writeAnswer(agentId: string, row: { text: string; run_id: string | null; notes: string[] }): Promise<void> {
  const org = await loadOrg().catch(() => null);
  const seat = org?.seats.find((s) => s.holder === "agent" && s.agentId === agentId);
  if (seat?.departmentId) {
    const { keepHeadChat } = await import("@/core/head-chat");
    await keepHeadChat(seat.departmentId, { role: "head", ...row });
    return;
  }
  const { keepChat } = await import("@/core/avery-chat");
  await keepChat({ role: "avery", ...row });
}

/**
 * When every hand-off of a working ask has ended, the caller runs once more (trigger "rollup", parent = its chat
 * run) and writes the one answer into the chat. Only one worker wins the claim. `cut` says why some parts stopped.
 */
export async function rollUp(askId: string, cut: Cut = null): Promise<boolean> {
  const { data: hoRows, error } = await db().from("handoffs").select(HO_COLS).eq("ask_id", askId).order("created_at");
  if (error) throw new Error(missing(error.message));
  const hos = (hoRows ?? []).map((r) => asHo(r as Record<string, unknown>));
  if (!allEnded(hos)) return false;
  const { data: won } = await db().from("asks").update({ state: "rolling_up" }).eq("id", askId).eq("state", "working").select(ASK_COLS);
  const ask = won?.[0] ? asAsk(won[0] as Record<string, unknown>) : null;
  if (!ask) return false;
  const stopped = cut === "stop" || (ask.decided_by ?? "").startsWith("Stopped by");
  const finish = async (state: "done" | "failed" | "stopped", answerRun: string | null) => {
    const spent = await spentOn(ask, hos, answerRun).catch(() => ask.spent_usd);
    await db().from("asks").update({ state, ended_at: new Date().toISOString(), answer_run_id: answerRun, spent_usd: Math.round(spent * 10000) / 10000 }).eq("id", ask.id);
    return spent;
  };
  // the one answer reads the results of the agents the caller asked; deeper results reached it through them
  const top = hos.filter((h) => h.depth === 1);
  const runs = hos.filter((h) => !!h.to_run).length;
  try {
    const loaded = await loadSpec(ask.agent_id);
    if (!loaded) throw new Error("the agent that asked has no saved version");
    const names = await agentNames(top.map((h) => h.to_agent));
    const org = await loadOrg();
    const seatName = (id: string) => org?.seats.find((s) => s.holder === "agent" && s.agentId === id)?.title ?? null;
    const tasks: DoneTask[] = top.map((h) => ({ name: names[h.to_agent] ?? h.to_agent, seat: seatName(h.to_agent), state: h.state, result: h.result, outside: h.outside, costUsd: h.cost_usd }));
    const base = loaded.spec;
    const spec: AgentSpec = {
      ...base, effort: "low", outputName: "ask answer",
      goodResult: "A short plain answer, at most about 150 words. Every number exactly as a result gave it.",
      tools: base.tools.filter((id) => TOOLS[id]?.kind === "read" || TOOLS[id]?.kind === "calculate").filter((id) => !TOOLS[id]?.server),
      limits: { maxSteps: Math.min(base.limits.maxSteps, 4), maxCostUsd: Math.min(base.limits.maxCostUsd, 0.25) },
    };
    let said: string | null = null, finished = false;
    const prompt = rollupPrompt({ question: ask.question, tasks, today: await today(), cut: stopped ? "stop" : cut });
    const res = await withRun(ask.agent_id, "rollup", async (runId) => {
      const r = await runExplore(spec, { agentId: ask.agent_id, runId, chat: true, deliver: false, prompt });
      said = r.result; finished = r.finished;
      return { status: r.status, summary: r.summary, tokensIn: r.tokensIn, tokensOut: r.tokensOut, costUsd: r.costUsd, metrics: r.metrics };
    }, ask.run_id ? { parent: ask.run_id } : {});
    const spent = await finish(stopped ? "stopped" : res.status === "ok" ? "done" : "failed", res.runId);
    const reply = res.status === "skipped" ? `The team’s work is back, but I can’t write the answer right now: ${res.summary}` : (finished && said ? String(said) : res.summary);
    await writeAnswer(ask.agent_id, { text: reply, run_id: res.runId, notes: [answerLine({ runs: runs + 1, spentUsd: spent, budgetUsd: ask.budget_usd })] });
    return true;
  } catch (e) {
    const spent = await finish(stopped ? "stopped" : "failed", null);
    const names = await agentNames(top.map((h) => h.to_agent)).catch(() => ({} as Record<string, string>));
    await writeAnswer(ask.agent_id, { text: `The team’s work is back, but I couldn’t write one answer (${(e instanceof Error ? e.message : String(e)).slice(0, 160)}). What came back: ${top.map((h) => `${names[h.to_agent] ?? h.to_agent}, ${firstLine(h.result, 100) || h.state}`).join("; ")}.`, run_id: null, notes: [answerLine({ runs, spentUsd: spent, budgetUsd: ask.budget_usd })] }).catch(() => false);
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
    await db().from("handoffs").update({ state: "stopped", ended_at: new Date(now).toISOString(), result: `Stopped at the ask’s ${HANDOFF_CAPS.minutes}-minute limit.` }).eq("ask_id", a.id).in("state", ["queued", "waiting_ok"]);
    await db().from("handoffs").update({ state: "stopped", ended_at: new Date(now).toISOString() }).eq("ask_id", a.id).eq("state", "working");
    if (await rollUp(a.id as string, "time")) n++;
  }
  // an Ask me plan waits a day at most
  await db().from("asks").update({ state: "skipped", ended_at: new Date(now).toISOString(), decided_by: "nobody, after a day" }).eq("state", "waiting_ok").lt("created_at", new Date(now - 86_400_000).toISOString());
  return n;
}

// ---- Views

export interface AskView {
  id: string; state: string; question: string; budgetUsd: number; spentUsd: number; createdAt: string; startedAt: string | null; endedAt: string | null;
  answerRunId: string | null; runId: string | null; agentId: string;
  /** In tree order (treeOrder): each hand-off followed by the ones its agent handed on. */
  rows: { id: string; agentId: string; name: string; seat: string | null; task: string; state: string; result: string | null; runId: string | null; costUsd: number; outside: boolean; depth: number; fromRun: string | null; fromName: string }[];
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

/** Ask me plans waiting for Go, newest first, for Approvals: whole asks, and a team's plan inside an ask already working. */
export async function waitingAsks(): Promise<AskView[]> {
  const [{ data, error }, { data: inner }] = await Promise.all([
    db().from("asks").select(ASK_COLS).eq("state", "waiting_ok").order("created_at", { ascending: false }).limit(10),
    db().from("handoffs").select("ask_id").eq("state", "waiting_ok").limit(40),
  ]);
  if (error) return [];
  const more = [...new Set((inner ?? []).map((r) => r.ask_id as string))].filter((id) => !(data ?? []).some((a) => a.id === id));
  const { data: working } = more.length ? await db().from("asks").select(ASK_COLS).eq("state", "working").in("id", more) : { data: [] };
  const all = [...(data ?? []), ...(working ?? [])] as Record<string, unknown>[];
  return all.length ? views(all.map(asAsk)) : [];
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
  const [names, org] = await Promise.all([agentNames([...new Set(hos.flatMap((h) => [h.to_agent, h.from_agent]))]), loadOrg().catch(() => null)]);
  const seatOf = (id: string) => {
    const s = org?.seats.find((x) => x.holder === "agent" && x.agentId === id);
    if (!s) return null;
    const d = s.departmentId ? org?.departments.find((x) => x.id === s.departmentId)?.name : null;
    return d ? `${d} head` : s.title;
  };
  return asks.map((a) => ({
    id: a.id, state: a.state, question: a.question, budgetUsd: a.budget_usd, createdAt: a.created_at, startedAt: a.started_at, endedAt: a.ended_at,
    answerRunId: a.answer_run_id, runId: a.run_id, agentId: a.agent_id,
    // money while it runs is the sum of what has ended so far, worked out in code; the final figure is saved on the ask
    spentUsd: a.state === "done" || a.state === "failed" || a.state === "stopped" ? a.spent_usd : a.spent_usd + hos.filter((h) => h.ask_id === a.id).reduce((s, h) => s + h.cost_usd, 0),
    rows: treeOrder(hos.filter((h) => h.ask_id === a.id).map((h) => ({
      id: h.id, agentId: h.to_agent, name: names[h.to_agent] ?? h.to_agent, seat: seatOf(h.to_agent), task: h.task, state: h.state, result: h.result, runId: h.to_run,
      costUsd: h.cost_usd, outside: h.outside, depth: h.depth, fromRun: h.from_run, fromName: names[h.from_agent] ?? h.from_agent,
    }))),
  }));
}

/** One ask with its hand-offs, for the work card's poll. Null when it isn't there. */
export async function askById(id: string): Promise<AskView | null> {
  const { data, error } = await db().from("asks").select(ASK_COLS).eq("id", id).maybeSingle();
  if (error || !data) return null;
  return (await views([asAsk(data as Record<string, unknown>)]))[0] ?? null;
}

/** A run's place in hand-offs, for its replay: who asked it (when it is a hand-off) and who it handed work to. */
export async function handoffsOfRun(runId: string): Promise<{ askedBy: { name: string; runId: string | null; task: string } | null; handedTo: { name: string; runId: string | null; state: string; task: string }[] }> {
  const [{ data: up, error }, { data: down }] = await Promise.all([
    db().from("handoffs").select("from_agent, from_run, task").eq("to_run", runId).maybeSingle(),
    db().from("handoffs").select("to_agent, to_run, state, task").eq("from_run", runId).order("created_at").limit(HANDOFF_CAPS.perRun * 2),
  ]);
  if (error && !up) return { askedBy: null, handedTo: [] };
  const names = await agentNames([...(up ? [up.from_agent as string] : []), ...(down ?? []).map((d) => d.to_agent as string)]);
  return {
    askedBy: up ? { name: names[up.from_agent as string] ?? (up.from_agent as string), runId: (up.from_run as string | null) ?? null, task: up.task as string } : null,
    handedTo: (down ?? []).map((d) => ({ name: names[d.to_agent as string] ?? (d.to_agent as string), runId: (d.to_run as string | null) ?? null, state: d.state as string, task: d.task as string })),
  };
}

/**
 * The org chart's lines (slice 3): every hand-off in the last `days` days, and how many asks each agent handed out in
 * them, in one round. Empty before the migration, so the chart draws grey lines and no counts.
 */
export async function chartHandoffs(days = 7): Promise<{ rows: HandoffRow[]; asksBy: Record<string, number> }> {
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const [{ data, error }, { data: asks }] = await Promise.all([
    db().from("handoffs").select(HO_COLS).gte("created_at", since).order("created_at", { ascending: false }).limit(500),
    db().from("asks").select("agent_id").gte("created_at", since).neq("state", "skipped").limit(1000),
  ]);
  const asksBy: Record<string, number> = {};
  for (const a of asks ?? []) asksBy[a.agent_id as string] = (asksBy[a.agent_id as string] ?? 0) + 1;
  return { rows: error ? [] : (data ?? []).map((r) => asHo(r as Record<string, unknown>)), asksBy };
}
