import "server-only";
// What the Packs page and a pack's page read (packs slice 4): one round for the connections, the chart and who pays,
// then the cards and pages are worked out in code (core/pack-market-rules.ts). Packs come from the app itself and,
// from packs slice 6, from this business's own packs (core/org-packs.ts), and from packs slice 7, from the community
// catalog (core/pack-catalog.ts, read at most once an hour), each checked again on every read.
import { AGENT_PACKS, DEPT_PACKS, PACKS, packById } from "@/core/packs";
import { orgPack, orgPacks, type OrgPack } from "@/core/org-packs";
import type { AgentPack, DepartmentPack } from "@/core/pack-rules";
import type { Comm, Mine } from "@/core/pack-market-rules";
import { communityCatalog, type CatalogState } from "@/core/pack-catalog";
import { communityHere } from "@/core/pack-catalog-rules";
import type { Pack } from "@/core/pack-rules";
import { SETUP_TEMPLATE } from "@/core/setup-rules";
import { agentPage, deptPage, marketCards, tileChips, type CostOf, type MarketCard } from "@/core/pack-market-rules";
import { TOOL_TILES } from "@/core/tools-step-rules";
import { liveOrgNow } from "@/core/pack-install";
import { seatParentName } from "@/core/org-rules";
import { seatFits } from "@/core/pack-install-rules";
import type { FillingSeat } from "@/core/pack-market-view";
import { getHealth, getRoster, requireSession } from "./data";
import { connectedTiles } from "./toolsStep";
import { billing, monthCostOf } from "./cost";
import type { Billing } from "@/core/cost-rules";

const LISTED = DEPT_PACKS.filter((p) => p.id !== SETUP_TEMPLATE);

/** A month's estimate for one agent, as on a hire card: no real runs yet, at this business's billing. */
const costOf = (bill: Billing): CostOf => (a, runs) => {
  const c = monthCostOf({ model: a.model, effort: a.effort, tools: a.tools, maxSteps: a.maxSteps, maxCostUsd: a.maxCostUsd }, null, runs, bill);
  return { perRun: c.perRun, month: c.month, atMost: c.runsPerMonth ? c.atMost : c.atMostPerRun };
};

async function base() {
  const [roster, connected, bill, me] = await Promise.all([getRoster(), getHealth().then(connectedTiles), billing(), requireSession()]);
  return { chart: roster.chart, connected, cost: costOf(bill), byId: roster.byId, me: me.email };
}

const mineOf = (o: OrgPack, me: string): Mine => ({ source: o.source === "export" ? "export" : "upload", byMe: o.addedBy.toLowerCase() === me.toLowerCase(), by: o.addedBy, at: o.addedAt });
const BUILT_IN = PACKS.map((p) => p.id);

/**
 * Every pack this business sees beyond the built-in ones: its own (uploaded or exported), and the community packs
 * (the catalog's, and copies it kept), with whether the catalog could be read.
 */
export async function packsHere(): Promise<{ own: OrgPack[]; comm: (ReturnType<typeof communityHere>[number])[]; state: CatalogState }> {
  const [all, cat] = await Promise.all([orgPacks(), communityCatalog()]);
  const own = all.filter((o) => o.source !== "community");
  const comm = communityHere(cat.packs, all.filter((o) => o.source === "community").map((o) => o.pack), BUILT_IN, own.map((o) => o.pack.id));
  return { own, comm, state: cat.state };
}

/** Agent packs a seat can be filled from: this business's own, the built-in ones, then the community's. */
export async function agentPacksHere(): Promise<AgentPack[]> {
  const h = await packsHere();
  const isAgent = (p: Pack): p is AgentPack => p.kind === "agent";
  return [...h.own.map((o) => o.pack).filter(isAgent), ...AGENT_PACKS, ...h.comm.map((c) => c.pack).filter(isAgent)];
}

/**
 * The Packs page: every card, the Works with chips, and whether the community catalog could be read. With `seatId`
 * ("Pages instead of drawers" slice 5), also the open seat being filled and the agent packs that fit it, from the same
 * round; a seat that isn't open, or isn't in a department, is null.
 */
export async function marketData(seatId: string | null = null): Promise<{ cards: MarketCard[]; chips: ReturnType<typeof tileChips>; catalog: CatalogState; seat: FillingSeat | null; fits: string[] }> {
  const [b, h] = await Promise.all([base(), packsHere()]);
  const isDept = (p: Pack): p is DepartmentPack => p.kind === "department", isAgent = (p: Pack): p is AgentPack => p.kind === "agent";
  const ownP = h.own.map((o) => o.pack), commP = h.comm.map((c) => c.pack);
  const mine = new Map(h.own.map((o) => [o.pack.id, mineOf(o, b.me)]));
  // your own packs first, then the built-in ones, then the community's
  const cards = marketCards({
    depts: [...ownP.filter(isDept), ...LISTED, ...commP.filter(isDept)], agents: [...ownP.filter(isAgent), ...AGENT_PACKS, ...commP.filter(isAgent)],
    connected: b.connected, have: (b.chart?.departments ?? []).map((d) => d.name), seats: b.chart?.seats ?? [], cost: b.cost, mine, community: new Set(commP.map((p) => p.id)),
  });
  const chart = b.chart;
  const open = seatId && chart ? chart.seats.find((x) => x.id === seatId && x.holder === "open" && x.departmentId != null) : undefined;
  const seat: FillingSeat | null = open && chart ? {
    id: open.id, title: open.title, deptId: open.departmentId!, dept: chart.departments.find((d) => d.id === open.departmentId)?.name ?? open.departmentId!,
    head: seatParentName(chart, open.id, (a) => b.byId[a]?.name),
  } : null;
  const fits = open ? [...ownP.filter(isAgent), ...AGENT_PACKS, ...commP.filter(isAgent)].filter((p) => seatFits(p, open)).map((p) => p.id) : [];
  return { cards, chips: tileChips(cards, TOOL_TILES, b.connected), catalog: h.state, seat, fits };
}

/** A pack's page, or null when there's no such pack (the setup-only pack has none). */
export async function packPageData(id: string) {
  const builtIn = LISTED.find((p) => p.id === id) ?? packById(id, "agent");
  // a built-in id is never one of the business's own (an upload with it is refused), so this reads only when needed
  const own = builtIn ? null : await orgPack(id);
  const c = builtIn || (own && own.source !== "community") ? null : (await packsHere()).comm.find((x) => x.pack.id === id) ?? null;
  const pack = builtIn ?? c?.pack ?? own?.pack ?? null;
  if (!pack) return null;
  const b = await base();
  const mine = own && !c ? mineOf(own, b.me) : undefined;
  const comm: Comm | undefined = c ? { merged: c.merged, pr: c.pr, kept: c.kept } : undefined;
  if (pack.kind === "department") {
    const org = await liveOrgNow().catch(() => null);
    return deptPage(pack, { connected: b.connected, have: (b.chart?.departments ?? []).map((d) => d.name), org, cost: b.cost, mine, comm });
  }
  const chart = b.chart;
  return agentPage(pack, {
    connected: b.connected, seats: chart?.seats ?? [], cost: b.cost, mine, comm,
    deptName: (d) => chart?.departments.find((x) => x.id === d)?.name ?? d,
    head: (seatId) => (chart ? seatParentName(chart, seatId, (a) => b.byId[a]?.name) : null),
  });
}
