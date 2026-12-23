import "server-only";
// Connections (docs/builder-flow.md, slice 1): the one place that says which integrations the business has, what
// each lets an agent read, do and hand the owner, and which agents have each of those in their saved
// setup. It replaces the hand-written access map, so what the Control Room shows is what the
// runner would really allow. Nothing is granted here: granting is a builder step, and code (the
// tool list and the gateway) decides what can be granted at all.
import { TOOL_LIST } from "@/core/tools/catalog";
import type { ToolDef, ToolGroup } from "@/core/tools/types";
import type { IntegrationId } from "./crew";
import type { McpId } from "@/core/mcp-rules";
import { markOfServer, type MarkData } from "@/core/connection-marks";
import { serverRows, signInsOf } from "@/core/connection-tools-rules";
import type { ToolStepUse } from "@/core/jobmaps";

export type ConnId = "shopify" | "mercury" | "gmail" | "notion" | "klaviyo" | "analytics" | "calendar" | "mailchimp" | "woo" | "hubspot" | "apollo" | "meta" | "instagram" | "tiktok" | "email" | "web" | "control_room" | "math" | "stripe" | "quickbooks" | "square" | "github";
/** A server the owner added by its address (docs/custom-servers.md): its id is the connection's. */
export type CustomConnId = `c_${string}`;

/** One settings check. `tools` names the tools that need it when that isn't simply every tool of the connection. */
export interface Check { key: IntegrationId; label: string; setup: string; tools?: string[] }

export interface Connection {
  id: ConnId;
  name: string;
  sub: string;
  /** The line icon for a connection with no product of its own (Email to you, The web, built-in tools); a product shows its mark (connMark). */
  icon?: string;
  /** Built into the Control Room: nothing to connect. */
  builtIn: boolean;
  /** What it can do, in one line under its name (decided 2026-12-05: no walls of text). */
  does: string;
  /** What no tool of it can do, a few words each. */
  never: string[];
  /** The limit that always holds, for the page's glance strip. */
  floor: { title: string; line: string };
  /** The settings checks behind it (dashboard/data.ts health), each with a label when there is more than one. */
  checks: Check[];
  /** An MCP server (core/mcp-rules.ts): signed in with Connect on this page, not with a setting. */
  mcp?: McpId;
  /** More sign-ins shown on the same page (the gateway-only write sign-ins: Mercury writes, Gmail drafts). */
  mcpMore?: McpId[];
  /** The Tools tab lists the connection's catalog tools rather than its sign-in's server tools (Web: search, fetch and Look share it). */
  toolRows?: "catalog";
  /** The Browser's Sites tab (docs/browser.md, slice 2): where agents may look and the owner's site sign-ins. */
  sites?: true;
}

export const CONNECTIONS: Connection[] = [
  {
    id: "shopify", name: "Shopify", sub: "Orders, products, stock", builtIn: false, mcp: "shopify",
    does: "Reads orders, stock and products. Can ask to tag, restock, rewrite, ship, discount or refund.",
    never: ["Delete a product, customer or order", "Cancel an order", "Change prices", "Make gift cards", "Email customers itself"],
    floor: { title: "Refunds and discounts capped", line: "Inside the caps on Settings › Limits, which you can lower." },
    checks: [{ key: "shopify", label: "Store", setup: "Paste your OPERATOR app’s key below, and fill in the store (and the client id if the key is a client secret) on Settings > Where things go." }],
  },
  {
    id: "mercury", name: "Mercury", sub: "Bank", builtIn: false, mcp: "mercury", mcpMore: ["mercury_write", "mercury_files"],
    does: "Reads balances and charges. Can ask to set a charge’s category or memo, and attach its receipt.",
    never: ["Send or move money", "Use cards", "Void or delete anything", "Change accounts"],
    floor: { title: "No money moves", line: "Only category, memo and receipt, on charges that exist." },
    checks: [{ key: "mercury", label: "Bank", setup: "Tap Connect and sign in to Mercury, picking the business’s Mercury org. Pick the accounts that count as cash (all, or a comma list) on Settings > Where things go." }],
  },
  {
    id: "gmail", name: "Gmail", sub: "Mail in, emails out", builtIn: false, mcp: "gmail_read", mcpMore: ["gmail"],
    does: "Job steps search and read your mail, and draft or send lead emails when you say so.",
    never: ["Email an address a web page or email gave it", "Delete or archive mail", "Change Gmail settings"],
    floor: { title: "Email floor", line: "Stop replies end all messages. Daily email cap. Code adds a stop line." },
    checks: [
      { key: "gmail_read", label: "Read mail", setup: "Tap Connect under Gmail (read only) and sign in to the business’s mailbox. Needs GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET in Vercel.", tools: ["gmail_search_mail", "gmail_read_mail"] },
      { key: "gmail", label: "Drafts and sends", tools: ["gmail_draft_lead", "gmail_send_lead"], setup: "Tap Connect under Gmail drafts and sends and sign in to the same mailbox." },
    ],
  },
  {
    id: "notion", name: "Notion", sub: "Pages for your jobs", builtIn: false, mcp: "notion",
    does: "Reads pages you link, and writes a page for a job step that ticks Write a Notion page.",
    never: ["Read pages not shared with it", "Delete your pages", "Change pages it didn't make"],
    floor: { title: "Only what you shared", line: "It sees only pages shared with its key." },
    checks: [{ key: "notion", label: "Workspace", setup: "Paste the integration’s key below, and paste your default page for job pages (shared with the integration) under Sign-ins. Set NOTION_BUILD_BOARD_DB_ID for a Build Board card when you say yes to a new tool." }],
  },
  {
    id: "klaviyo", name: "Klaviyo", sub: "Email lists, campaigns, flows", builtIn: false, mcp: "klaviyo", mcpMore: ["klaviyo_drafts"],
    does: "Reads lists and campaign and flow results. Can ask to make a campaign draft.",
    never: ["Send or schedule a campaign", "Change or delete profiles", "Change lists or flows"],
    floor: { title: "You send every campaign", line: "Drafts only. You send them from Klaviyo." },
    checks: [{ key: "klaviyo", label: "Account", setup: "Tap Connect and sign in to Klaviyo as an Owner, Admin or Manager. Klaviyo signs in with its own page, so there is no key to paste. For campaign drafts, also paste a key under Klaviyo campaign drafts." }],
  },
  {
    id: "analytics", name: "Google Analytics", sub: "Visits, pages, channels", builtIn: false, mcp: "ga4",
    does: "Reads visits, top pages and channels for the property you picked.",
    never: ["Change Analytics settings", "Read another property"],
    floor: { title: "One property", line: "Every tool reads the property you picked." },
    checks: [{ key: "ga4", label: "Property", setup: "Tap Connect, sign in with a Google account that can see the business’s Analytics, then pick the property below. Needs GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET in Vercel, with the Analytics APIs turned on for that Google client." }],
  },
  {
    id: "meta", name: "Meta Ads", sub: "Spend and cost per result per ad, pauses", builtIn: false, mcp: "meta", mcpMore: ["meta_pauses"],
    does: "Reads ad spend and cost per result. Can ask to pause an ad that’s over your target.",
    never: ["Change a budget or bid", "Start, resume or edit an ad", "Delete anything", "Read audiences or people"],
    floor: { title: "Pauses only over target", line: "Only ads over the cost target you set." },
    checks: [
      { key: "meta", label: "Ads (read)", setup: "Tap Connect under Meta Ads and sign in with Facebook, then turn on the business’s ad accounts below. Job steps use only those. Needs META_APP_ID and META_APP_SECRET in Vercel.", tools: ["meta_ad_accounts", "meta_ad_results"] },
      { key: "meta_pauses", label: "Ad pauses", tools: ["meta_pause_ad"], setup: "Tap Connect under Meta Ads pauses with the same Facebook account, then set a cost target below. With no target, nothing is paused." },
    ],
  },
  {
    id: "instagram", name: "Instagram", sub: "Posts, comments and messages", builtIn: false, mcp: "instagram",
    does: "Reads your posts and their numbers, new comments on them, and messages from the last day.",
    never: ["Reply, comment or message anyone", "Post, edit or delete anything", "Follow, like or block anyone"],
    floor: { title: "Reads only", line: "Replies and posts come later, each on a card you approve." },
    checks: [{ key: "instagram", label: "Account (read)", setup: "Tap Connect and sign in with the business’s Instagram professional (business or creator) account, leaving every box ticked. Needs INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET in Vercel (the Instagram product of OPERATOR’s Meta app).", tools: ["instagram_posts", "instagram_comments", "instagram_messages"] }],
  },
  {
    id: "tiktok", name: "TikTok", sub: "Account numbers and video views", builtIn: false, mcp: "tiktok",
    does: "Reads your account’s numbers and your public videos’ views, likes, comments and shares.",
    never: ["Post, upload or delete a video", "Read or answer comments or messages", "Follow or message anyone"],
    floor: { title: "Reads only", line: "TikTok gives businesses no comments or messages to read." },
    checks: [{ key: "tiktok", label: "Account (read)", setup: "Tap Connect and sign in with the business’s TikTok account, then tap Authorize. Needs TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET in Vercel (OPERATOR’s TikTok developer app).", tools: ["tiktok_account", "tiktok_videos"] }],
  },
  {
    id: "hubspot", name: "HubSpot", sub: "Deals by stage, contact counts, deal moves", builtIn: false, mcp: "hubspot", mcpMore: ["hubspot_deals"],
    does: "Reads deals by stage and contact counts. Can ask to move a deal to another stage.",
    never: ["Read a contact list, email or phone", "Create, delete or merge records", "Email anyone"],
    floor: { title: "No contact details", line: "Counts only, never a person’s email or phone." },
    checks: [
      { key: "hubspot", label: "CRM (read only)", setup: "In HubSpot: Development, Keys, Service keys, Create service key, with the scopes crm.objects.deals.read, crm.objects.contacts.read and crm.objects.companies.read. Paste it under HubSpot below.", tools: ["hubspot_deals", "hubspot_contacts"] },
      { key: "hubspot_deals", label: "Deal moves", tools: ["hubspot_move_deal"], setup: "Make a second service key with crm.objects.deals.read and crm.objects.deals.write and paste it under HubSpot deal moves." },
    ],
  },
  {
    id: "apollo", name: "Apollo", sub: "People at companies, saved contacts", builtIn: false, mcp: "apollo",
    does: "Finds people at companies and saved contacts, and looks up verified work emails for new leads.",
    never: ["Show an email address or phone to an agent", "Read a personal email or phone", "Spend credits past your caps (Settings)", "Add, change or delete contacts", "Email anyone or run a sequence"],
    floor: { title: "Free searches, capped lookups", line: "1 credit a lookup, at most 25 a run and 100 a day. Master keys are refused." },
    checks: [{ key: "apollo", label: "Searches and lookups", setup: "In Apollo: Settings, Integrations, API Keys, Create new key, with only api/v1/mixed_people/api_search, api/v1/contacts/search and api/v1/people/match ticked. Paste it under Apollo below.", tools: ["apollo_people", "apollo_saved_contacts"] }],
  },
  {
    id: "github", name: "GitHub", sub: "Pull requests and checks", builtIn: false, mcp: "github",
    does: "Reads open pull requests, changed files, issues and checks in the repos you pick.",
    never: ["Push code", "Open or merge a pull request", "Read repos you didn't turn on"],
    floor: { title: "Read only", line: "OPERATOR never pushes, opens or merges anything." },
    checks: [{ key: "github", label: "Repos", setup: "Tap Connect GitHub, install the OPERATOR app on the repos jobs should read, then turn each one on below. Needs OPERATOR’s GitHub App in Vercel (GITHUB_APP_ID, GITHUB_APP_SLUG, GITHUB_APP_CLIENT_ID, GITHUB_APP_CLIENT_SECRET, GITHUB_APP_PRIVATE_KEY)." }],
  },
  {
    id: "woo", name: "WooCommerce", sub: "Orders, best sellers, stock, order notes", builtIn: false, mcp: "woo", mcpMore: ["woo_notes"],
    does: "Reads orders, best sellers and low stock. Can ask to add a private note to an order.",
    never: ["Change an order, product or stock", "Read customer names, emails or addresses"],
    floor: { title: "Private notes only", line: "The customer never sees a note." },
    checks: [
      { key: "woo", label: "Store (read only)", setup: "In WordPress: WooCommerce, Settings, Advanced, REST API, Add key, with Permissions set to Read. Paste your store’s address, the consumer key and the consumer secret under WooCommerce below.", tools: ["woo_orders", "woo_low_stock"] },
      { key: "woo_notes", label: "Order notes", tools: ["woo_order_note"], setup: "Make a second key with Permissions set to Read/Write and paste it the same way under WooCommerce order notes." },
    ],
  },
  {
    id: "mailchimp", name: "Mailchimp", sub: "Audiences, campaign results, drafts", builtIn: false, mcp: "mailchimp", mcpMore: ["mailchimp_drafts"],
    does: "Reads audiences and campaign results. Can ask to make a campaign draft.",
    never: ["Send or schedule a campaign", "Read members or email addresses", "Change audiences"],
    floor: { title: "You send every campaign", line: "Drafts only. You send them from Mailchimp." },
    checks: [
      { key: "mailchimp", label: "Account (reads)", setup: "In Mailchimp, open your profile, Extras, API keys, and tap Create A Key. Paste it under Mailchimp below.", tools: ["mailchimp_audiences", "mailchimp_results"] },
      { key: "mailchimp_drafts", label: "Campaign drafts", tools: ["mailchimp_campaign_draft"], setup: "Make a second key the same way and paste it under Mailchimp campaign drafts." },
    ],
  },
  {
    id: "calendar", name: "Google Calendar", sub: "Your week, free time, holds", builtIn: false, mcp: "calendar", mcpMore: ["calendar_holds"],
    does: "Reads your week and free time. Can ask to put a private hold on your calendar.",
    never: ["Invite or email anyone", "Change or delete an event", "Read guests, places or links"],
    floor: { title: "Holds have no guests", line: "A hold emails no one." },
    checks: [
      { key: "calendar", label: "Calendar (read only)", setup: "Tap Connect under Google Calendar and sign in with the account whose calendar the business runs on. Needs GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET in Vercel, with the Google Calendar API turned on for that Google client.", tools: ["calendar_week", "calendar_free_time"] },
      { key: "calendar_holds", label: "Holds", tools: ["calendar_hold"], setup: "Tap Connect under Calendar holds and sign in with the same account." },
    ],
  },
  {
    id: "stripe", name: "Stripe", sub: "Payments, subscriptions, invoices", builtIn: false, mcp: "stripe", mcpMore: ["stripe_drafts"],
    does: "Reads balance, payments, subscriptions and invoices. Can ask to make a draft invoice.",
    never: ["Charge, refund or pay out", "Finalize or send an invoice", "Change customers or prices"],
    floor: { title: "Nothing is charged", line: "Drafts only. You finalize them in Stripe." },
    checks: [{ key: "stripe", label: "Read key", setup: "In Stripe, go to Developers, API keys, Create restricted key. Name it OPERATOR read, set Balance, Balance transaction sources, Subscriptions, Invoices and Customers to Read, leave everything else None, tap Create key, and paste it below. For invoice drafts, also paste a second key under Stripe invoice drafts." }],
  },
  {
    id: "quickbooks", name: "QuickBooks Online", sub: "Books", builtIn: false, mcp: "quickbooks",
    does: "Reads profit and loss, bills and invoices. Can ask to categorize an uncategorized expense.",
    never: ["Change an amount", "Create or delete anything", "Pay a bill"],
    floor: { title: "Only moves an expense", line: "Out of Uncategorized, into your own accounts." },
    checks: [{ key: "quickbooks", label: "Books", setup: "Tap Connect and sign in to QuickBooks as an admin, picking the business’s company on Intuit’s page. Needs QUICKBOOKS_CLIENT_ID and QUICKBOOKS_CLIENT_SECRET in Vercel (the app’s Intuit OAuth client, docs/mcp-everywhere.md)." }],
  },
  {
    id: "square", name: "Square", sub: "Sales, appointments, invoices", builtIn: false, mcp: "square",
    does: "Reads sales, appointments and invoices. Can ask to make a draft invoice.",
    never: ["Charge or refund", "Publish, send or cancel an invoice", "Change customers or items"],
    floor: { title: "Nothing is charged", line: "Drafts only. You publish them in Square." },
    checks: [{ key: "square", label: "Sales and invoices", setup: "Tap Connect and sign in to Square as the business’s owner, then tap Allow. Needs SQUARE_CLIENT_ID and SQUARE_CLIENT_SECRET in Vercel (the app’s Square application, docs/mcp-everywhere.md)." }],
  },
  {
    id: "email", name: "Email to you", sub: "Results and alerts", icon: "inbox", builtIn: false,
    does: "Emails job results and alerts to one of this business’s owners.",
    never: ["Email anyone else"],
    floor: { title: "Only to you", line: "The code has no way to email anyone else." },
    // what this card says it does (or why not) is worked out per business: emailLine in core/settings-rules.ts
    checks: [{ key: "email", label: "Email", setup: "No emails go out yet. Pick who gets job results and alerts on Settings > Business > Where things go." }],
  },
  {
    // the hosted browser (docs/browser.md) signs in here with a Browserbase key; Look at web pages needs it, search and fetch don't
    id: "web", name: "Web", sub: "Search, read and look at pages", icon: "globe", builtIn: false, mcp: "browser", toolRows: "catalog", sites: true,
    does: "Searches the web, reads pages and looks around them in a browser, and sends a form only after you approve it.",
    never: ["Buy anything", "Type a password or card number", "Accept terms", "Run a page’s scripts", "Upload or download files", "Open private addresses", "Let a page pick a recipient, link, product or category"],
    floor: { title: "Looking never sends", line: "Looking stops anything that would send. A form goes only once you approve it." },
    checks: [{ key: "web", label: "Web", setup: "Runs through Claude: your own key or OPERATOR’s Claude (Connections > Claude)." }],
  },
  {
    id: "control_room", name: "Control Room", sub: "Runs, numbers, leads, approvals", icon: "layout-dashboard", builtIn: true,
    does: "Reads the run log, daily numbers, leads and approvals waiting.",
    never: ["Write another step's tables"],
    floor: { title: "Own tables only", line: "Each job step writes only its own tables." },
    checks: [{ key: "supabase", label: "Database", setup: "Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY." }],
  },
  {
    id: "math", name: "Math done in code", sub: "Days of cover, burn rate, margins", icon: "calculator", builtIn: true,
    does: "Works out money, margins and counts in plain code, no model.",
    never: ["Let the AI do the math"],
    floor: { title: "Numbers in code", line: "Always computed here, never by the AI." },
    checks: [],
  },
];

export const CONN_BY_ID = Object.fromEntries(CONNECTIONS.map((c) => [c.id, c])) as Record<ConnId, Connection>;
export const isConnId = (s: string): s is ConnId => Object.hasOwn(CONN_BY_ID, s);

/** A connection's own page (connections at a glance slice 1). */
export const connHref = (id: ConnId, tab?: "signins" | "sites") => `/connections/${id}${tab ? `?tab=${tab}` : ""}`;

/** The connection an id names: a connection's own id, or one of its sign-ins (`signIn` then says so). Null for anything else. */
export function connOfId(id: string): { id: ConnId; signIn: boolean } | null {
  if (isConnId(id)) return { id, signIn: false };
  const c = CONNECTIONS.find((x) => x.mcp === id || x.mcpMore?.includes(id as McpId));
  return c ? { id: c.id, signIn: true } : null;
}

/** Which connection each tool group belongs to. */
type BuiltInGroup = Exclude<ToolGroup, "custom">;
const GROUP_CONN: Record<BuiltInGroup, ConnId> = {
  shopify: "shopify", mercury: "mercury", gmail: "gmail", klaviyo: "klaviyo", analytics: "analytics", calendar: "calendar", stripe: "stripe", quickbooks: "quickbooks", square: "square", mailchimp: "mailchimp", woo: "woo", hubspot: "hubspot", apollo: "apollo", meta: "meta", instagram: "instagram", tiktok: "tiktok", github: "github", notion: "notion", email: "email", web: "web", supabase: "control_room", calculate: "math", desk: "control_room",
};
/** For tools on the list in code. A custom server's tools belong to that server (dashboard/builder.ts customMenuFor). */
export const connOf = (t: ToolDef): ConnId => GROUP_CONN[t.group as BuiltInGroup];

/** The settings behind the Control Room itself, not something an agent is granted. */
export const BEHIND_THE_SCENES: { key: IntegrationId; name: string; icon: string; about: string; setup: string }[] = [
    { key: "supabase", name: "Supabase", icon: "database", about: "OPERATOR’s database. Service role, server only.", setup: "Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY." },
  { key: "vault", name: "Token vault", icon: "lock", about: "Locks every sign-in made with a Connect button, with a key of its own. Tokens are never shown, logged or given to a model.", setup: "Set MCP_SECRET_KEY (at least 32 characters, made with openssl rand -base64 32). Until then nothing can be connected." },
];

export type Ability = "read" | "do" | "hands";
const ABILITY: Record<ToolDef["kind"], Ability> = { read: "read", calculate: "read", action: "do", report: "hands" };
export const abilityOf = (t: ToolDef): Ability => ABILITY[t.kind];

/** One connection's tools, split the way the builder and this page show them. */
export function toolsOf(id: ConnId): Record<Ability, ToolDef[]> {
  const out: Record<Ability, ToolDef[]> = { read: [], do: [], hands: [] };
  for (const t of TOOL_LIST) if (connOf(t) === id) out[abilityOf(t)].push(t);
  return out;
}

/** Tool ids granted in each agent's active setup (agent_defs), by agent id. */
export type Grants = Record<string, string[]>;

export const isSetUp = (c: Connection, health: Record<IntegrationId, boolean>) => c.checks.every((k) => health[k.key]);

/** `ability` is the strongest one; `has` lists every kind it has there. */
export interface Reach { conn: Connection; ability: Ability; has: Ability[]; tools: string[]; by: Partial<Record<Ability, string[]>> }

/**
 * What one agent can reach, per connection: the strongest ability it has there (do, then hands,
 * then read) and the labels of the tools behind it. Empty when it has no saved setup.
 */
export function reachOf(agentId: string, grants: Grants): Reach[] {
  const ids = new Set(grants[agentId] ?? []);
  const rank: Record<Ability, number> = { read: 0, hands: 1, do: 2 };
  const by = new Map<ConnId, Reach>();
  for (const t of TOOL_LIST) {
    if (!ids.has(t.id)) continue;
    const c = CONN_BY_ID[connOf(t)];
    const ab = abilityOf(t);
    const cur = by.get(c.id) ?? { conn: c, ability: ab, has: [], tools: [], by: {} };
    if (rank[ab] > rank[cur.ability]) cur.ability = ab;
    if (!cur.has.includes(ab)) cur.has.push(ab);
    cur.tools.push(t.label);
    (cur.by[ab] ??= []).push(t.label);
    by.set(c.id, cur);
  }
  return CONNECTIONS.flatMap((c) => (by.has(c.id) ? [by.get(c.id)!] : []));
}

/** Agents that have at least one tool of this connection granted. */
export const usersOf = (id: ConnId, grants: Grants) => Object.keys(grants).filter((a) => grants[a].some((t) => TOOL_LIST.some((x) => x.id === t && connOf(x) === id)));


/** Each saved job and the tools its steps hold (reads and the one action each tool step proposes), for "used in N jobs". */
export function jobTools(uses: readonly ToolStepUse[]): Grants {
  const out: Grants = {};
  for (const u of uses) out[u.jobId] = [...(out[u.jobId] ?? []), ...u.tools, ...(u.action ? [u.action] : [])];
  return out;
}

/** The sidebar's count on Connections: connections a saved job's step uses that aren't set up yet, as setup to do, not a
 * fault (a small badge since the report page redesign, decided 2026-12-23: the words ran into the label). It counts the
 * same tiles the Connections page shows as Not set up with a job on them (`jobs` is `jobTools` of the saved jobs), so the
 * two always agree: an old agent's saved setup (agents are gone, jobs decided 2026-12-12) never counts. */
export function toConnect(health: Record<IntegrationId, boolean>, jobs: Grants): number {
  return CONNECTIONS.filter((c) => !c.builtIn && !isSetUp(c, health) && tileChips(c, jobs).users.length > 0).length;
}

/** Agents whose saved setup has a tool that needs this check. */
export function usersOfCheck(c: Connection, k: Check, grants: Grants): string[] {
  const need = new Set(k.tools ?? TOOL_LIST.filter((t) => connOf(t) === c.id).map((t) => t.id));
  return Object.keys(grants).filter((a) => grants[a].some((t) => need.has(t)));
}

/** A connection's product mark (connection icons epic): from its server, so every built-in server has one; null for the rest. */
export const connMark = (c: Connection): MarkData | null => (c.mcp ? markOfServer(c.mcp) : null);

/**
 * A grid tile's chips (connections at a glance slice 5, decided 2026-12-05): how many tools it has that read, that
 * ask first (write tools, each an approval card unless the owner set Allow) and that hand you a report, counted from
 * the same rows as its Tools tab, and the jobs (`grants`: each saved job's step tools) that use any of them.
 */
export function tileChips(c: Connection, grants: Grants): { reads: number; asks: number; hands: number; users: string[] } {
  const signIns = signInsOf(c);
  const rows = signIns.length
    ? serverRows(signIns, TOOL_LIST).map((r) => ({ kind: r.kind, by: r.by }))
    : TOOL_LIST.filter((t) => connOf(t) === c.id && t.kind !== "action").map((t) => ({ kind: t.kind === "report" ? "report" : "read", by: [t.id] }));
  const held = new Set(rows.flatMap((r) => r.by));
  const users = [...new Set([...usersOf(c.id, grants), ...Object.keys(grants).filter((a) => grants[a].some((t) => held.has(t)))])];
  return { reads: rows.filter((r) => r.kind === "read").length, asks: rows.filter((r) => r.kind === "write").length, hands: rows.filter((r) => r.kind === "report").length, users };
}
