import "server-only";
// Goal numbers from built-in connectors (goals from connector numbers slice 3; the rules are core/builtin-number-rules.ts).
// Code calls each built-in read or calculate tool an agent holds, on a connected server, with its default inputs only
// (no model, nothing an agent or a reply chose), and keeps the numbers the tool worked out under the policies key
// `builtin_numbers`. Looks happen once a day before the goal reading (when the last is over 20 hours old) and when an
// approver taps Refresh numbers on the goal form; opening a page never calls a tool. A goal on one of these numbers is
// read the same way when its goal is read. Nothing here writes to a connector.
import { db } from "@/core/db";
import { readSpec } from "@/core/agent-spec";
import { mcpStatuses } from "@/integrations/mcp";
import { BUILTIN_KEY, builtinSources, defaultInput, keepNumbers, readBuiltinSeen, sampleable, serverOfTool, toolsToSample } from "@/core/builtin-number-rules";
import { hostedCallable, readHostedNumber, sampleHostedTool } from "@/core/tools/custom";
import { partsOfHostedId } from "@/core/hosted-tool-rules";
import type { NumberSource, SeenNumber, SeenTool } from "@/core/goal-number-rules";
import type { Reading } from "@/core/goal-rules";
import type { ToolCtx, ToolDef } from "@/core/tools/types";

const TIMEOUT_MS = 20_000;
export const BUILTIN_MAX_AGE_MS = 20 * 3600_000;
const FORCE_GAP_MS = 2 * 60_000;
// the catalog imports the goals code, so it is loaded when a tool is called, not at import time
const catalog = async (): Promise<Readonly<Record<string, ToolDef>>> => (await import("@/core/tools/catalog")).TOOLS;
// tools are called through the one in-app caller (core/tools/call.ts), loaded late for the same reason
const call = async (id: string, input: Record<string, string | number>, ctx: ToolCtx) => (await import("@/core/tools/call")).callTool(id, input, ctx);
const ctxFor = (agentId: string): ToolCtx => ({ agentId, notionPages: [], outputSources: [], granted: [] });
const withTimeout = <T,>(p: Promise<T>, what: string) => Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error(`${what} took too long`)), TIMEOUT_MS))]);

/** What code found so far, by tool id. Empty when nothing is saved. */
export async function builtinSeen(): Promise<Record<string, SeenTool>> {
  const { data } = await db().from("policies").select("value_json").eq("key", BUILTIN_KEY).maybeSingle();
  return readBuiltinSeen((data as { value_json?: unknown } | null)?.value_json);
}

/** Every built-in goal number, from what is saved. No network. */
export async function builtinNumberSources(): Promise<NumberSource[]> {
  const [seen, tools, extras] = await Promise.all([builtinSeen(), catalog(), hostedCallable().catch(() => ({}))]);
  return builtinSources(seen, tools, extras);
}

/** The tools agents hold now (live versions), each with one agent that holds it. */
async function heldTools(): Promise<Map<string, string>> {
  const { data } = await db().from("agent_defs").select("agent_id, spec").eq("active", true).limit(500);
  const out = new Map<string, string>();
  for (const r of (data ?? []) as { agent_id: string; spec: unknown }[]) for (const t of readSpec(r.spec, r.agent_id).spec.tools) if (!out.has(t)) out.set(t, r.agent_id);
  return out;
}

/**
 * Looks at the built-in tools agents hold: calls each (default inputs, no model) and saves its numbers. `force` looks at
 * every one now; otherwise only those not looked at in 20 hours. Returns how many tools gave numbers.
 */
export async function sampleBuiltinNumbers(force = false, now = Date.now()): Promise<{ tools: number; numbers: number }> {
  const [held, statuses, seen, tools, extras] = await Promise.all([heldTools(), mcpStatuses().catch(() => ({} as Awaited<ReturnType<typeof mcpStatuses>>)), builtinSeen(), catalog(), hostedCallable().catch(() => ({} as Record<string, string>))]);
  // a tap looks again at once, but not more than once every two minutes
  const ids = toolsToSample(held.keys(), tools, (s) => !!statuses[s]?.connected && !statuses[s]?.paused, seen, now, force ? FORCE_GAP_MS : BUILTIN_MAX_AGE_MS, extras);
  if (!ids.length) return { tools: 0, numbers: 0 };
  const at = new Date(now).toISOString();
  const got = await Promise.all(ids.map(async (id) => {
    try {
      if (partsOfHostedId(id)) return [id, await withTimeout(sampleHostedTool(id), extras[id] ?? id)] as const;
      const t = tools[id];
      return [id, keepNumbers((await withTimeout(call(id, defaultInput(t.params), ctxFor(held.get(id)!)), t.label)).numbers)] as const;
    } catch { return [id, null as SeenNumber[] | null] as const; }
  }));
  const next: Record<string, SeenTool> = { ...seen };
  for (const [id, numbers] of got) if (numbers) next[id] = { at, numbers };
  // a tool nobody holds any more is dropped
  for (const id of Object.keys(next)) if (!held.has(id)) delete next[id];
  const { error } = await db().from("policies").upsert({ key: BUILTIN_KEY, value_json: { tools: next }, updated_at: at });
  if (error) throw new Error(error.message);
  const ok = got.filter(([, n]) => n && n.length);
  return { tools: ok.length, numbers: ok.reduce((s, [, n]) => s + (n?.length ?? 0), 0) };
}

/** Reads one built-in goal number now: its server connected, the tool called with its default inputs, the field read. */
export async function readBuiltinNumber(s: NumberSource): Promise<Reading> {
  if (partsOfHostedId(s.tool)) return withTimeout(readHostedNumber(s), s.toolLabel);
  const t = (await catalog())[s.tool];
  if (!t || !sampleable(t)) return { error: `${s.toolLabel} can’t be read on its own any more` };
  const server = serverOfTool(t)!;
  const st = (await mcpStatuses())[server];
  if (!st?.connected) return { error: `${s.server} isn’t connected (Connections › ${s.server})` };
  if (st.paused) return { error: `${s.server} is paused until you sign in again` };
  const r = await withTimeout(call(s.tool, defaultInput(t.params), ctxFor("goal_reading")), t.label);
  const v = r.numbers?.[s.number.field];
  return typeof v === "number" && Number.isFinite(v) ? { value: v } : { error: `${s.toolLabel} didn’t give ${s.number.field} this time` };
}
