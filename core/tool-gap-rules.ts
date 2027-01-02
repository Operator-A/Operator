// Whether a catalog tool can work now (jobs preflight fix, 2026-12-13): every setting and sign-in it needs, and for an
// action the gateway's own write sign-in that applies it. Pure: the caller hands in which sign-ins are set up (health)
// and the app's settings. One answer for the builder's menus, the job editor and preflight, so they never disagree.
import { MCP_SERVERS, type McpId, type McpServer } from "@/core/mcp-rules";
import type { IntegrationId } from "@/dashboard/crew";

/** The sign-in behind each `*_CONNECTED` need in the catalog (core/tools/catalog.ts). */
export const NEED_SIGNIN: Readonly<Record<string, IntegrationId>> = {
  OWNER_EMAIL: "email", SHOPIFY_CONNECTED: "shopify", KLAVIYO_CONNECTED: "klaviyo", NOTION_CONNECTED: "notion", MERCURY_CONNECTED: "mercury", GMAIL_CONNECTED: "gmail", GMAIL_READ_CONNECTED: "gmail_read", ANALYTICS_CONNECTED: "ga4",
  CALENDAR_CONNECTED: "calendar", CALENDAR_HOLDS_CONNECTED: "calendar_holds", STRIPE_CONNECTED: "stripe", MAILCHIMP_CONNECTED: "mailchimp", MAILCHIMP_DRAFTS_CONNECTED: "mailchimp_drafts", WOO_CONNECTED: "woo",
  WOO_NOTES_CONNECTED: "woo_notes", HUBSPOT_CONNECTED: "hubspot", HUBSPOT_DEALS_CONNECTED: "hubspot_deals", APOLLO_CONNECTED: "apollo", META_CONNECTED: "meta", META_PAUSES_CONNECTED: "meta_pauses", QUICKBOOKS_CONNECTED: "quickbooks",
  SQUARE_CONNECTED: "square", GITHUB_CONNECTED: "github", INSTAGRAM_CONNECTED: "instagram", TIKTOK_CONNECTED: "tiktok",
};
/** A need that names a sign-in by its own id (the Browser's `browser`). */
const isSignIn = (k: string, h: Readonly<Record<IntegrationId, boolean>>): k is IntegrationId => Object.prototype.hasOwnProperty.call(h, k);
/** The gateway sign-ins that can apply an action type (core/mcp-rules.ts write tools): any one of them will do. */
export const writeSignIns = (actionType: string | undefined): McpId[] =>
  actionType ? (Object.values(MCP_SERVERS) as McpServer[]).filter((s) => s.writeTools.some((w) => w.actionType === actionType)).map((s) => s.id as McpId) : [];
/** A gap: a setting or sign-in a tool needs that isn't there. `signIn` names the sign-in when it is one. */
export interface ToolGap { need: string; signIn: IntegrationId | null }
/**
 * What stops a tool working now (empty when nothing does): every setting and sign-in it needs, and for an action, the
 * gateway's own write sign-in that applies it (Klaviyo drafts, Stripe invoice drafts, Mercury writes…), so a tool shows
 * as connected only when a step using it can really finish (fixes the jobs preflight, 2026-12-13).
 */
export function toolGaps(t: { needs: readonly string[]; kind: string; becomes?: string }, h: Readonly<Record<IntegrationId, boolean>>, settings: Readonly<Record<string, unknown>> = {}): ToolGap[] {
  const gaps: ToolGap[] = [];
  for (const k of t.needs) {
    const signIn = NEED_SIGNIN[k] ?? (isSignIn(k, h) ? k : null);
    const ok = signIn ? !!h[signIn] : !!settings[k];
    if (!ok) gaps.push({ need: k, signIn });
  }
  if (t.kind === "action") {
    const servers = writeSignIns(t.becomes);
    if (servers.length && !servers.some((s) => h[s as IntegrationId])) gaps.push({ need: servers[0], signIn: servers[0] as IntegrationId });
  }
  return gaps;
}
