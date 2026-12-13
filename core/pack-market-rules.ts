// The Packs page and a page per pack (docs/packs.md, packs slice 4, to the approved mockup): every pack this business
// can add, searchable and filtered by kind and by the tools it reads, and everything a pack adds before it's added.
// Worked out from the pack files in code, never by a model; a month's cost is the hire card's estimate (core/cost-rules
// through dashboard/cost.ts), handed in. Pure: no database, no network, so `npm run check:pack-install` can test it.
import type { AgentPack} from "@/core/pack-rules";
import { agentCard, type Conn} from "@/core/pack-card-rules";
import { seatFits} from "@/core/pack-install-rules";
import { dayRuns, isDays, type Days } from "@/core/flow-rules";
import { TOOLS } from "@/core/tools/catalog";
import { modelLabel } from "@/core/chain-view";
import type { ToolTileId } from "@/core/tools-step-rules";
import { usd } from "@/core/cost-rules";
import { mineTag, type MarketCard, type MarketFilter, type PackCost } from "@/core/pack-market-view";
import { fileName, fileSize, toldIn, type Told } from "@/core/pack-upload-rules";
import type { Pack } from "@/core/pack-rules";
import { catalogFileHref, mergedWords } from "@/core/pack-catalog-rules";
export { costWords, matchCards, mineTag, noMatchWords, packHref, packsHref, type MarketCard, type MarketFilter, type PackCost, type PackKind } from "@/core/pack-market-view";

/** One of this business's own packs (packs slice 6): who put it here, how and when. */
export interface Mine { source: "upload" | "export"; byMe: boolean; by: string; at: string }
/** Where a community pack came from (packs slice 7): its merge, or the copy this business kept. */
export interface Comm { merged: string | null; pr: number | null; kept: boolean }

/** The parts of an agent the estimate reads. */
export interface CostAgent { model: string; effort?: string; tools: readonly string[]; maxSteps?: number; maxCostUsd?: number }
/** A month's estimate for one agent at this many runs a month: what it costs a run, and the most. */
export type CostOf = (a: CostAgent, runsPerMonth: number) => { perRun: number | null; month: number; atMost: number | null };


const s = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
type PackSpec = { model?: string; effort?: string; tools?: string[]; limits?: { maxSteps?: number; maxCostUsd?: number } };
const costAgent = (sp: PackSpec, model: string): CostAgent => ({ model: sp.model ?? model, effort: sp.effort, tools: sp.tools ?? [], maxSteps: sp.limits?.maxSteps, maxCostUsd: sp.limits?.maxCostUsd });
const runsOf = (start: unknown) => {
  const st = (start ?? {}) as { type?: string; days?: unknown };
  return st.type === "schedule" && isDays(st.days) ? dayRuns(st.days as Days) : 0;
};
/** Sums a pack's agents: each at the runs a month its scheduled chains give it. */
function sum(items: { a: CostAgent; runs: number }[], cost: CostOf): PackCost {
  const xs = items.map((i) => cost(i.a, i.runs));
  const byHand = items.every((i) => !i.runs);
  return {
    month: xs.reduce((t, x) => t + x.month, 0),
    perRun: xs.reduce((t, x) => t + (x.perRun ?? 0), 0),
    atMost: items.reduce((t, i, k) => t + (i.runs ? xs[k].atMost ?? 0 : 0), 0),
    byHand, unknown: xs.some((x) => x.perRun == null),
  };
}

/** An agent pack's month on the schedule it suggests (by hand when it suggests none). */
export const agentCost = (p: AgentPack, cost: CostOf): PackCost =>
  sum([{ a: costAgent((p.spec ?? {}) as PackSpec, p.agent.model), runs: p.starts ? runsOf({ type: "schedule", ...p.starts }) : 0 }], cost);

/** The line under it on a pack's page. */
export function costNote(c: PackCost, who: string): string {
  const est = c.byHand ? `It runs when you press Run until you give it a schedule. Estimated from ${who}’s model and limits` : `Estimated from ${who}’s model, limits and schedule, at most ${usd(c.atMost)} a month`;
  return `${est}. Nothing costs anything while it’s off.`;
}

/** The Works with chips: every connection a listed pack reads, connected first. */
export function tileChips(cards: readonly MarketCard[], all: readonly { id: ToolTileId; name: string }[], connected: ReadonlySet<ToolTileId>): { id: ToolTileId; name: string; connected: boolean }[] {
  const used = new Set(cards.flatMap((c) => c.tiles));
  const xs = all.filter((t) => used.has(t.id)).map((t) => ({ id: t.id, name: t.name, connected: connected.has(t.id) }));
  return [...xs.filter((x) => x.connected), ...xs.filter((x) => !x.connected)];
}

/** One agent on a pack's page. */
export interface PageAgent { name: string; role: string; sub: string }
/** An own pack's page extras: the warning, every instruction in full, and its file for Download. */
export interface OwnPage { tag: string; added: string; size: string; file: string; told: Told[]; body: string }
/** A community pack's page extras: where it came from, its file on GitHub, and every instruction in full. */
export interface CommPage { merged: string | null; href: string; told: Told[]; kept: boolean }
/** The page extras for a community pack; null for any other. */
export function commPage(p: Pack, c: Comm | undefined): CommPage | null {
  return c ? { merged: mergedWords(c), href: catalogFileHref(p.id), told: toldIn(p), kept: c.kept } : null;
}
/** The page extras for one of this business's own packs; null for a built-in one. */
export function ownPage(p: Pack, m: Mine | undefined): OwnPage | null {
  if (!m) return null;
  const day = new Date(m.at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return { tag: mineTag(m.source, m.byMe), added: `${day} by ${m.byMe ? "you" : m.by}`, size: fileSize(p), file: fileName(p), told: toldIn(p), body: JSON.stringify(p, null, 2) };
}
export interface AgentPage {
  kind: "agent"; own: OwnPage | null; comm: CommPage | null; id: string; name: string; about: string; letter: string; hue: string; version: number; author: string; license: string;
  agent: PageAgent; suggests: { id: string; label: string }[]; conns: Conn[]; cost: PackCost;
  /** The skills it brings (skills slice 3): words only, added to the library on for this agent. */
  skills: { title: string; when: string }[];
  fits: { seatId: string; title: string; dept: string; deptId: string; head: string | null }[];
  cant: string | null;
}

const readTools = (tools: readonly string[]) => tools.filter((t) => TOOLS[t]?.kind !== "action");

/** An agent pack's page: the open seats in this business it fits. */
export function agentPage(p: AgentPack, o: { connected: ReadonlySet<ToolTileId>; seats: readonly { id: string; holder: string; title: string; sub: string; departmentId: string | null }[]; deptName: (id: string) => string; head: (seatId: string) => string | null; cost: CostOf; mine?: Mine; comm?: Comm }): AgentPage {
  const c = agentCard(p, o.connected);
  const sp = (p.spec ?? {}) as PackSpec, tools = sp.tools ?? [];
  return {
    kind: "agent", own: ownPage(p, o.mine), comm: commPage(p, o.comm), id: p.id, name: p.name, about: p.about, letter: c.letter, hue: c.hue, version: p.version, author: p.author, license: p.license,
    agent: { name: p.agent.name, role: p.agent.role, sub: `${modelLabel(sp.model ?? p.agent.model)}${sp.effort ? `, ${sp.effort} effort` : ""} · at most $${p.agent.daily_budget_usd.toFixed(2)} a day · reads ${s(readTools(tools).length, "tool")} · ${c.starts ? `${c.starts}, starts off` : "runs by hand"}` },
    suggests: c.suggests, conns: c.conns, cost: agentCost(p, o.cost), skills: (p.skills ?? []).map((k) => ({ title: k.title, when: k.when })),
    fits: o.seats.filter((x) => x.holder === "open" && x.departmentId != null && seatFits(p, x)).map((x) => ({ seatId: x.id, title: x.title, dept: o.deptName(x.departmentId!), deptId: x.departmentId!, head: o.head(x.id) })),
    cant: c.problems.length ? `This pack can’t be added: ${c.problems.join("; ")}.` : null,
  };
}

/** The Works with filter and kind from the address. */
export function readFilter(sp: { kind?: string; tool?: string; q?: string; from?: string }, tiles: readonly string[]): MarketFilter {
  return {
    from: sp.from === "builtin" || sp.from === "community" || sp.from === "yours" ? sp.from : "all",
    q: typeof sp.q === "string" ? sp.q.slice(0, 80) : "",
    kind: sp.kind === "department" || sp.kind === "dept" ? "department" : sp.kind === "agent" || sp.kind === "task" ? sp.kind : "all",
    tile: typeof sp.tool === "string" && tiles.includes(sp.tool) ? sp.tool : null,
  };
}
