import "server-only";
// First-run setup, step 2 (card 152, docs/setup.md): each tool tile's state and which picked
// departments need it. The rules are in core/tools-step-rules.ts; this reads the business's state.
import { mcpStatuses, shopifyAppShown, type McpStatus } from "@/integrations/mcp";
import { orgId } from "@/core/tenancy";
import { mercuryOrgName } from "@/integrations/mercury";
import { ga4PropertyList } from "@/integrations/ga4";
import { PICKED_SETTING, readPicked } from "@/core/meta-rules";
import { settings } from "@/core/settings";
import type { IntegrationId } from "./crew";
import { TOOL_TILES, permissionsOf, type ToolTile, type ToolTileId } from "@/core/tools-step-rules";

export interface TileView {
  tile: ToolTile;
  state: "connected" | "paused" | "not" | "coming";
  /** Why it paused, in the service's words (scrubbed by integrations/mcp). */
  problem: string | null;
  /** Departments the founder picked, or Avery leans toward, that need it. */
  permissions: { scope: string; words: string }[];
  /** Who it is signed in as, when code can tell (Mercury's org). */
  who: string | null;
  /** Google Analytics signed in but no property picked yet: the properties to pick from. */
  pick: { id: string; name: string; account: string }[] | null;
  /** The second sign-in (Gmail drafts): null when the tile has none. */
  also: { connected: boolean } | null;
}


/** Every connection's status in one query (card 202, docs/speed.md), not one per tile. */
const statuses = async (): Promise<(id: string) => McpStatus | null> => { const all = await mcpStatuses().catch(() => ({} as Record<string, McpStatus>)); return (id) => all[id] ?? null; };

// the Mercury account's name is a call to Mercury itself: kept a few minutes per business, so a setup click doesn't wait on it
const MERCURY_NAME_MS = 10 * 6e4;
const mercuryNames = new Map<string, { name: string | null; at: number }>();
async function mercuryName(): Promise<string | null> {
  const org = await orgId();
  const hit = mercuryNames.get(org);
  if (hit && Date.now() - hit.at < MERCURY_NAME_MS) return hit.name;
  const name = await mercuryOrgName().catch(() => null);
  if (name) mercuryNames.set(org, { name, at: Date.now() });
  return name;
}

/** What the Connect Shopify form starts with: the saved store and client id, and whether the one-click button shows yet. */
export interface ShopifyFormView { store: string; clientId: string; oneClick: boolean }

export async function toolsStep(health: Record<IntegrationId, boolean>): Promise<{ tiles: TileView[]; shopify: ShopifyFormView; connected: Set<ToolTileId> }> {
  const [s, mcpStatus] = await Promise.all([settings(), statuses()]);
  const tiles = await Promise.all(TOOL_TILES.map(async (tile): Promise<TileView> => {
    const alsoSt = tile.also ? mcpStatus(tile.also.mcp) : null;
    const base = { tile, permissions: permissionsOf(tile), problem: null, who: null, pick: null, also: tile.also ? { connected: !!alsoSt?.connected && !alsoSt.paused } : null };
    if (!tile.mcp) return { ...base, state: "coming" };
    const st = mcpStatus(tile.mcp);
    if (st?.paused) return { ...base, state: "paused", problem: st.lastError };
    if (tile.id === "analytics" && st?.connected && !st.settings.propertyId) return { ...base, state: "not", pick: await ga4PropertyList().catch(() => []) };
    const on = !!st?.connected && health[tile.mcp as IntegrationId] !== false;
    if (!on) return { ...base, state: "not" };
    const who = tile.id === "mercury" ? await mercuryName() : tile.id === "gmail" ? st?.settings.mailbox ?? null : tile.id === "shopify" ? s.shopifyDomain : tile.id === "analytics" ? st?.settings.propertyName ?? null : tile.id === "meta" ? metaWho(st?.settings) : tile.id === "instagram" ? (st?.settings.account ? `@${st.settings.account}` : null) : tile.id === "tiktok" ? st?.settings.account ?? null : null;
    return { ...base, state: "connected", who };
  }));
  return { tiles, shopify: { store: s.shopifyDomain ?? "", clientId: s.shopifyClientId ?? "", oneClick: shopifyAppShown() }, connected: new Set(tiles.filter((t) => t.state === "connected").map((t) => t.tile.id)) };
}

/** Meta Ads at setup: how many ad accounts are turned on, or where to turn them on (decided 2026-12-05). */
const metaWho = (settings: Record<string, string> | undefined) => { const n = readPicked(settings?.[PICKED_SETTING]).length; return n ? `${n} ad account${n === 1 ? "" : "s"} turned on` : "Turn on ad accounts under Connections, Meta Ads"; };

/** The tiles connected now, without the who and the property list (the store snapshot and the setup check). */
export async function connectedTiles(health: Record<IntegrationId, boolean>): Promise<Set<ToolTileId>> {
  const mcpStatus = await statuses();
  const on = TOOL_TILES.map((tile) => {
    if (!tile.mcp) return null;
    const st = mcpStatus(tile.mcp);
    if (!st?.connected || st.paused || health[tile.mcp as IntegrationId] === false) return null;
    if (tile.id === "analytics" && !st.settings.propertyId) return null;
    return tile.id;
  });
  return new Set(on.filter((x): x is ToolTileId => !!x));
}
