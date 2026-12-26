// Which built-in server a catalog tool reads (core/tools/catalog.ts), from the settings it needs. The Ops check uses it to
// tell a connection a run's steps used (core/ops.ts). Pure, so check:ops can test it.
import type { McpId } from "./mcp-rules";
import type { ToolDef } from "./tools/types";

/** A tool's `needs` setting (core/tools/shared.ts) and the built-in server it means. */
export const NEED_SERVER: Readonly<Record<string, McpId>> = {
  SHOPIFY_CONNECTED: "shopify", MERCURY_CONNECTED: "mercury", KLAVIYO_CONNECTED: "klaviyo", ANALYTICS_CONNECTED: "ga4", STRIPE_CONNECTED: "stripe",
  QUICKBOOKS_CONNECTED: "quickbooks", SQUARE_CONNECTED: "square", MAILCHIMP_CONNECTED: "mailchimp", WOO_CONNECTED: "woo", HUBSPOT_CONNECTED: "hubspot", APOLLO_CONNECTED: "apollo",
  META_CONNECTED: "meta", CALENDAR_CONNECTED: "calendar", GITHUB_CONNECTED: "github", GMAIL_CONNECTED: "gmail", GMAIL_READ_CONNECTED: "gmail_read",
  INSTAGRAM_CONNECTED: "instagram", TIKTOK_CONNECTED: "tiktok",
};

/** The server a tool reads, when every setting it needs is a connection to that one server. */
export function serverOfTool(t: Pick<ToolDef, "needs">): McpId | null {
  const s = [...new Set(t.needs.map((n) => NEED_SERVER[n] ?? null))];
  return s.length === 1 && s[0] ? s[0] : null;
}
