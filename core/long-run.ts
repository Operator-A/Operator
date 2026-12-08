import "server-only";
// Long runs (docs/desk.md, "Long runs"; agent desk slice 3): the run length setting, the saved place a long run
// carries between hops (agent_runs.state), the run_continue job that picks it up, Stop, and the live card. Every
// hop runs through withRun (core/runs.ts), so the on-duty switch, the daily budget and retire stop it. The pure
// rules are in core/long-run-rules.ts.
import { db } from "@/core/db";
import { env } from "@/core/env";
import { enqueue, kick } from "@/core/jobs";
import { scrubSecrets } from "@/core/mcp-rules";
import { TOOLS } from "@/core/tools/catalog";
import { DEFAULT_LENGTH, LOST_MS, MAX_STATE_BYTES, continueKey, limitsOf, liveCard, readRunLength, type LiveCard, type LiveStep, type RunLengthSetting } from "@/core/long-run-rules";

/** The agent's run length (agents.run_length); Quick when it was never set or the column isn't there yet. */
export async function runLengthOf(agentId: string): Promise<RunLengthSetting> {
  const { data, error } = await db().from("agents").select("run_length").eq("id", agentId).maybeSingle();
  if (error || !data) return DEFAULT_LENGTH;
  return readRunLength((data as { run_length?: unknown }).run_length);
}

/** Saves the owner's pick. Throws when the table can't be written (the migration names itself in the message). */
export async function saveRunLength(agentId: string, rl: RunLengthSetting): Promise<void> {
  const { error } = await db().from("agents").update({ run_length: rl }).eq("id", agentId);
  if (error) throw new Error(/run_length/.test(error.message) ? "Long runs aren’t in Supabase yet: apply the migration 20270204090000_long_runs.sql." : error.message);
}

/** Thinking blocks are signed by the model, so they are carried exactly as they came; everything else is scrubbed. */
function scrubDeep(v: unknown): unknown {
  if (typeof v === "string") return scrubSecrets(v);
  if (Array.isArray(v)) return v.map(scrubDeep);
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (o.type === "thinking" || o.type === "redacted_thinking") return o;
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, scrubDeep(x)]));
  }
  return v;
}

/** Marks the run as long from its first turn, so the live card can show its limits before the first hop. */
export async function beginLong(runId: string, lim: { maxSteps: number; maxCostUsd: number; maxMs: number }): Promise<void> {
  await db().from("agent_runs").update({ state: { v: 1, lim } }).eq("id", runId).is("ended_at", null);
}

/**
 * Saves where a long run is and queues its next hop. The saved place is scrubbed (scrubSecrets) and capped in size;
 * the run row also gets what it has spent so far, so the daily budget at the next hop counts it. Returns a problem
 * when the place can't be carried (the runner then wraps up instead).
 */
export async function saveHop(o: { runId: string; agentId: string; hops: number; state: Record<string, unknown>; tokensIn: number; tokensOut: number; costUsd: number; chain: Record<string, unknown> | null; origin?: string }): Promise<string | null> {
  const state = scrubDeep(o.state) as Record<string, unknown>;
  const size = JSON.stringify(state).length;
  if (size > MAX_STATE_BYTES) return "size";
  const hop = o.hops + 1;
  const { error } = await db().from("agent_runs").update({ state, hops: hop, tokens_in: o.tokensIn, tokens_out: o.tokensOut, cost_usd: o.costUsd }).eq("id", o.runId).is("ended_at", null);
  if (error) return /state|hops/.test(error.message) ? "Long runs aren’t in Supabase yet" : error.message.slice(0, 120);
  const id = await enqueue("run_continue", { runId: o.runId, agentId: o.agentId, ...(o.chain ? { chain: o.chain } : {}) }, continueKey(o.runId, hop));
  const origin = o.origin || env.dashboardUrl || "";
  // without an address to kick, the scheduler starts it within 15 minutes; the run's own time limit still holds
  if (id && origin) await kick(origin, id);
  return null;
}

export interface Hop { state: Record<string, unknown>; hops: number; trigger: string; startedAt: string }

/** A long run's saved place, for the hop that picks it up; null when the run already ended or has none. */
export async function loadHop(runId: string): Promise<Hop | null> {
  const { data, error } = await db().from("agent_runs").select("state, hops, trigger, started_at, ended_at, status").eq("id", runId).maybeSingle();
  if (error || !data || data.ended_at || data.status !== "running" || !data.state) return null;
  return { state: data.state as Record<string, unknown>, hops: Number(data.hops ?? 0), trigger: String(data.trigger), startedAt: String(data.started_at) };
}

/** Whether the owner pressed Stop on this run. */
export async function stopAsked(runId: string): Promise<boolean> {
  const { data } = await db().from("agent_runs").select("stop_at").eq("id", runId).maybeSingle();
  return !!(data as { stop_at?: string | null } | null)?.stop_at;
}

/** Stop on the live card: the run wraps up at its next turn (one more model turn to write where it left off). */
export async function askStop(agentId: string, runId: string): Promise<boolean> {
  const { data, error } = await db().from("agent_runs").update({ stop_at: new Date().toISOString() })
    .eq("id", runId).eq("agent_id", agentId).eq("status", "running").is("ended_at", null).is("stop_at", null).select("id");
  if (error) throw new Error(/stop_at/.test(error.message) ? "Long runs aren’t in Supabase yet: apply the migration 20270204090000_long_runs.sql." : error.message);
  return (data ?? []).length > 0;
}

/** Long runs that lost their place (a hop never ran): marked failed by the scheduler. Returns how many. */
export async function failLostRuns(now = Date.now()): Promise<number> {
  const { data, error } = await db().from("agent_runs")
    .update({ status: "failed", ended_at: new Date(now).toISOString(), error: "The long run lost its place between hops and didn’t finish.", state: null })
    .eq("status", "running").not("state", "is", null).lt("started_at", new Date(now - LOST_MS).toISOString()).select("id");
  if (error) { if (/state/.test(error.message)) return 0; throw new Error(error.message); }
  return data?.length ?? 0;
}

/** The agent's long run going now, for the live card on Its work; null when none is. One run row and its steps. */
export async function liveLong(agentId: string, now = Date.now()): Promise<LiveCard | null> {
  const { data, error } = await db().from("agent_runs").select("id, started_at, stop_at, lim:state->lim")
    .eq("agent_id", agentId).eq("status", "running").not("state", "is", null).gte("started_at", new Date(now - LOST_MS).toISOString())
    .order("started_at", { ascending: false }).limit(1).maybeSingle();
  if (error || !data) return null;
  const lim = limitsOf((data as { lim?: unknown }).lim);
  if (!lim) return null;
  const { data: steps } = await db().from("run_steps").select("tool, kind, ok, cost_usd").eq("run_id", data.id).order("idx").limit(400);
  const rows: LiveStep[] = (steps ?? []).map((s) => ({ tool: (s.tool as string | null) ?? null, kind: String(s.kind), ok: !!s.ok, costUsd: Number(s.cost_usd ?? 0) }));
  return liveCard({ runId: String(data.id), startedAt: String(data.started_at), now, limits: lim, steps: rows, stopAt: (data.stop_at as string | null) ?? null, label: (t) => TOOLS[t]?.label ?? (t.startsWith("web_") ? "Searched the web" : "A tool from a server you added") });
}
