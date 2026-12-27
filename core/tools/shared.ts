// What core tools share: the settings or sign-ins a
// tool needs before the builder offers it, and small helpers.
import type { Param } from "./types";

export const SHOPIFY = ["SHOPIFY_CONNECTED"], MERCURY = ["MERCURY_CONNECTED"], NOTION = ["NOTION_CONNECTED"], SUPABASE = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"], EMAIL = ["RESEND_API_KEY", "BRIEF_FROM", "OWNER_EMAIL"], GMAIL = ["GMAIL_CONNECTED"];
/** Not settings: Klaviyo, Mercury and Notion are signed in on Connections (mcp_connections), so the builder checks those rows. */
export const KLAVIYO = ["KLAVIYO_CONNECTED"];
export const ANALYTICS = ["ANALYTICS_CONNECTED"];
export const STRIPE = ["STRIPE_CONNECTED"];
export const QUICKBOOKS = ["QUICKBOOKS_CONNECTED"];
export const SQUARE = ["SQUARE_CONNECTED"];
export const CALENDAR = ["CALENDAR_CONNECTED"];
export const CALENDAR_HOLDS = ["CALENDAR_HOLDS_CONNECTED"];
/** Gmail (read only): the gmail.readonly sign-in, apart from the drafts-and-sends one GMAIL names. */
export const GMAIL_READ = ["GMAIL_READ_CONNECTED"];
export const MAILCHIMP = ["MAILCHIMP_CONNECTED"];
export const MAILCHIMP_DRAFTS = ["MAILCHIMP_DRAFTS_CONNECTED"];
export const WOO = ["WOO_CONNECTED"];
export const WOO_NOTES = ["WOO_NOTES_CONNECTED"];
export const HUBSPOT = ["HUBSPOT_CONNECTED"];
export const HUBSPOT_DEALS = ["HUBSPOT_DEALS_CONNECTED"];
export const APOLLO = ["APOLLO_CONNECTED"];
export const META = ["META_CONNECTED"];
export const META_PAUSES = ["META_PAUSES_CONNECTED"];
export const INSTAGRAM = ["INSTAGRAM_CONNECTED"];
export const TIKTOK = ["TIKTOK_CONNECTED"];
/** GitHub: the OPERATOR app installed and at least one repo turned on for agents (Connections). */
export const GITHUB = ["GITHUB_CONNECTED"];
export const usd = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toFixed(2)}`;
export const daysParam = (def: number, max: number, what: string): Param => ({ name: "days", type: "int", min: 1, max, default: def, description: what });
/** Marks a list that holds the most its tool reads: there may be more, so a total over it is partial (docs/result-pages.md). */
export const atCap = (rows: number, most: number): { truncated?: true } => (rows > 0 && rows >= most ? { truncated: true } : {});
