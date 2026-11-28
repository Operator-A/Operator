import "server-only";
// What the Packs page and a pack's page read (packs slice 4): one round for the connections, the chart and who pays,
// then the cards and pages are worked out in code (core/pack-market-rules.ts). Packs come from the app itself and,
// from packs slice 6, from this business's own packs (core/org-packs.ts), each checked again on every read.
import { AGENT_PACKS, DEPT_PACKS, packById } from "@/core/packs";
import { orgPack, orgPacks, type OrgPack } from "@/core/org-packs";
import type { AgentPack, DepartmentPack } from "@/core/pack-rules";
import type { Mine } from "@/core/pack-market-rules";
import { SETUP_TEMPLATE } from "@/core/setup-rules";
import { agentPage, deptPage, marketCards, tileChips, type CostOf, type MarketCard } from "@/core/pack-market-rules";
import { TOOL_TILES } from "@/core/tools-step-rules";
import { liveOrgNow } from "@/core/pack-install";
import { seatParentName } from "@/core/org-rules";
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

const mineOf = (o: OrgPack, me: string): Mine => ({ source: o.source, byMe: o.addedBy.toLowerCase() === me.toLowerCase(), by: o.addedBy, at: o.addedAt });

/** The Packs page: every card, and the Works with chips. */
export async function marketData(): Promise<{ cards: MarketCard[]; chips: ReturnType<typeof tileChips> }> {
  const [b, own] = await Promise.all([base(), orgPacks()]);
  const depts = own.map((o) => o.pack).filter((p): p is DepartmentPack => p.kind === "department");
  const agents = own.map((o) => o.pack).filter((p): p is AgentPack => p.kind === "agent");
  const mine = new Map(own.map((o) => [o.pack.id, mineOf(o, b.me)]));
  // your own packs first, then the built-in ones
  const cards = marketCards({ depts: [...depts, ...LISTED], agents: [...agents, ...AGENT_PACKS], connected: b.connected, have: (b.chart?.departments ?? []).map((d) => d.name), seats: b.chart?.seats ?? [], cost: b.cost, mine });
  return { cards, chips: tileChips(cards, TOOL_TILES, b.connected) };
}

/** A pack's page, or null when there's no such pack (the setup-only pack has none). */
export async function packPageData(id: string) {
  const builtIn = LISTED.find((p) => p.id === id) ?? packById(id, "agent");
  // a built-in id is never one of the business's own (an upload with it is refused), so this reads only when needed
  const own = builtIn ? null : await orgPack(id);
  const pack = builtIn ?? own?.pack ?? null;
  if (!pack) return null;
  const b = await base();
  const mine = own ? mineOf(own, b.me) : undefined;
  if (pack.kind === "department") {
    const org = await liveOrgNow().catch(() => null);
    return deptPage(pack, { connected: b.connected, have: (b.chart?.departments ?? []).map((d) => d.name), org, cost: b.cost, mine });
  }
  const chart = b.chart;
  return agentPage(pack, {
    connected: b.connected, seats: chart?.seats ?? [], cost: b.cost, mine,
    deptName: (d) => chart?.departments.find((x) => x.id === d)?.name ?? d,
    head: (seatId) => (chart ? seatParentName(chart, seatId, (a) => b.byId[a]?.name) : null),
  });
}
