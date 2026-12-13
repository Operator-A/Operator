// Installing a pack into a business that already runs (docs/packs.md, packs slice 3, decided 2026-11-28): a
// department pack beside the departments already there, or an agent pack into one open seat. Worked out here with
// no database, so `npm run check:pack-install` can test it. A pack's ids are names inside the file: every
// department, agent, seat and chain gets an id that's free in this business, so installing the same pack twice
// gives two separate departments. Everything starts switched off, as at first-run setup (core/install-rules.ts).
import { readSpec, type AgentSpec } from "@/core/agent-spec";
import { installRows, agentPackProblems, scoreOf, type InstallRows } from "@/core/install-rules";
import { type AgentPack, type Crew, type DepartmentPack } from "@/core/pack-rules";
import { TOOLS } from "@/core/tools/catalog";
import { daySet, isDays, withAgentTime, type Days, type Flow } from "@/core/flow-rules";

const SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const t12 = (s: string) => { const [h, m] = s.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`; };

/** What's in the business already, as far as ids and names go. `topSort` is the last department's place on the chart. */
export interface LiveOrg { deptIds: readonly string[]; deptNames: readonly string[]; agentIds: readonly string[]; chainKeys: readonly string[]; seats: number; topSort: number }

/** An agent id from its name, as the builder makes them (core/agent-spec.ts newAgentId): "b_" and words, never one taken. */
export function agentIdFor(name: string, taken: ReadonlySet<string>): string {
  const words = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  const base = `b_${words || "agent"}`.slice(0, 40).replace(/_+$/, "");
  if (!taken.has(base)) return base;
  for (let i = 2; i < 100; i++) if (!taken.has(`${base}_${i}`)) return `${base}_${i}`;
  throw new Error("Too many agents with that name.");
}

export interface LivePlan {
  crew: Crew;
  /** The pack's names to this business's ids. */
  depts: Record<string, string>; agents: Record<string, string>; chains: Record<string, string>;
  /** "Store analytics", or "Store analytics 2" when the name is taken. */
  names: Record<string, string>;
}

/**
 * The rows a live install writes: the crew's rows as at setup (installRows, every agent off duty, every playbook
 * proposed), each agent tagged with the pack it came from, and the active flow with the pack's chains added, off.
 * `flow` is the active flow's chains as saved; the result's `flow` is the next version.
 */
export function liveRows(pack: DepartmentPack, plan: LivePlan, flow: readonly unknown[], makeId?: () => string): { rows: InstallRows; flow: unknown[] } {
  const rows = installRows(pack.id, plan.crew, makeId);
  const tag = `${pack.id}@${pack.version}`;
  return {
    rows: { ...rows, agents: rows.agents.map((a) => ({ ...a, pack: tag })), crew_flow: [] },
    flow: [...flow, ...plan.crew.flow.chains],
  };
}

/** Does an agent pack fit an open seat? One of its words is in the seat's title or line. */
export function seatFits(pack: AgentPack, seat: { title: string; sub: string }): boolean {
  const t = `${seat.title} ${seat.sub}`.toLowerCase();
  return pack.seat.matches.some((m) => t.includes(m.toLowerCase()));
}

export interface SeatPlan {
  agentId: string; spec: AgentSpec;
  agent: Record<string, unknown>; def: Record<string, unknown>; playbook: Record<string, unknown> | null;
  starts: { days: string; time: string } | null; grants: string[];
}

/**
 * An agent pack into an open seat: an agent off duty with the pack's spec as version 1, its playbook proposed,
 * and the actions the owner turned on on the confirm sheet, only ones the pack suggests and an approver may give
 * (as a hire card does, core/proposals.ts hireDraft). `name` is the agent's name, the pack's unless the owner
 * changed it. Throws with what's wrong.
 */
export function seatPlan(pack: AgentPack, seat: { holder: string; title: string; sub: string }, takenAgents: ReadonlySet<string>, grants: readonly string[], name = pack.agent.name): SeatPlan {
  const problems = agentPackProblems(pack);
  if (problems.length) throw new Error(`This pack can't be installed: ${problems.join("; ")}`);
  if (seat.holder !== "open") throw new Error("That seat isn't open any more.");
  const ok = [...new Set(grants)].filter((g) => pack.suggests.includes(g) && TOOLS[g]?.kind === "action" && TOOLS[g]?.agents === "granted");
  const clean = name.trim().slice(0, 40) || pack.agent.name;
  // a pack whose spec has a fixed-agent action installs under the one id the gateway allows it, once per business
  const fixed = pack.agent.id;
  if (fixed && takenAgents.has(fixed)) throw new Error(`This business already has an agent with the id ${fixed}, and the gateway gives its actions to that id only.`);
  const agentId = fixed ?? agentIdFor(clean, takenAgents);
  const base = readSpec(pack.spec, fixed ?? "pack").spec;
  const { spec, problems: sp } = readSpec({ ...base, name: clean, tools: [...base.tools, ...ok] }, agentId);
  if (sp.length) throw new Error(`This pack can't be installed: ${sp.join("; ")}`);
  const a = pack.agent;
  return {
    agentId, spec, grants: ok, starts: pack.starts,
    agent: { id: agentId, name: clean, role: a.role, model: a.model, icon: a.icon, hue: a.hue, daily_budget_usd: a.daily_budget_usd, manual_only: pack.starts === null, enabled: false, in_org: true, pack: `${pack.id}@${pack.version}`, ...scoreOf(a.number) },
    def: { agent_id: agentId, version: 1, spec, note: `From the ${pack.id} pack`, created_by: `pack:${pack.id}`, active: true },
    playbook: pack.playbook.length ? { agent_id: agentId, version: 1, steps: pack.playbook, status: "proposed", changes: `From the ${pack.id} pack`, auto: false } : null,
  };
}

/**
 * The flow with an agent pack's schedule added as its own chain, switched off (the pack's `starts`). Null when
 * the pack runs only by hand; a refusal when the time isn't one the schedule takes.
 */
export function seatFlow(flow: Flow, agentId: string, name: string, starts: SeatPlan["starts"]): { flow: Flow } | { refuse: string } | null {
  if (!starts) return null;
  const r = withAgentTime(flow, agentId, name, { days: starts.days as Days, time: starts.time });
  if ("refuse" in r) return r;
  const before = new Set(flow.chains.map((c) => c.key));
  return { flow: { chains: r.flow.chains.map((c) => (before.has(c.key) ? c : { ...c, on: false })) } };
}

/** "Mondays at 8:00 AM", "Every day at 7:00 AM", or what starts it. */
export function startWords(start: unknown): string {
  const st = (start ?? {}) as { type?: string; days?: string; time?: string };
  if (st.type === "schedule" && st.days && st.time) {
    const d = st.days === "daily" ? "Every day" : st.days === "weekdays" ? "Weekdays" : st.days === "mondays" ? "Mondays" : isDays(st.days) ? daySet(st.days).map((i) => SHORT[i]).join(", ") : "On a schedule";
    return `${d} at ${t12(st.time)}`;
  }
  if (st.type === "event") return "When an outside event comes in";
  if (st.type === "after") return "After another chain";
  return "By hand";
}

/** What's left to turn on a department installed from a pack, worked out from its rows, never stored. */
export interface SetupState { playbooksWaiting: string[]; offDuty: string[]; chainsOff: string[] }
