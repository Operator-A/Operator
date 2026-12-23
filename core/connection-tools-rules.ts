// Connections at a glance (docs/connections.md, slice 1, decided 2026-12-05): every tool a connection's
// sign-ins reach, by the server's own name, in plain words, and which agent tools use it. Profiles in
// core/mcp-rules.ts say which tools code may call; this file says what each one is, in one short line,
// so the Connections page can show them the way Claude's connector screen does. Pure: no database, so
// `npm run check:conn-glance` tests it.
//
// Nothing here grants anything. A read tool is used by an agent only through the agent tools named in
// `by` (core/tools/catalog.ts); a write tool only through the gateway action type its profile names; a
// report tool only by code after a run. `code` marks a tool OPERATOR itself calls (a picker, a check),
// which no agent is given.
import { MCP_SERVERS, type McpId } from "@/core/mcp-rules";

/** At most this many characters in a tool's one line, so a row never wraps into a paragraph. */
export const LINE_MAX = 70;

export interface ToolText {
  /** Plain name, a few words. */
  label: string;
  /** What it does, in one line of at most LINE_MAX characters. */
  line: string;
  /** Read and report tools: the agent tools (catalog ids) that call it. Write tools take theirs from the gateway action type. */
  by?: readonly string[];
  /** A tool OPERATOR itself calls and no agent is given: what for, in a few words. */
  code?: string;
}

type Texts = Record<string, ToolText>;

const SNAPSHOT = ["calc_daily_snapshot", "report_kpi_snapshot"] as const;
const BRIEF = "Morning brief rows";

/** Every profile tool of every built-in server. check:conn-glance fails on a tool with no entry, or an entry with no tool. */
export const SERVER_TOOL_TEXT: Record<McpId, Texts> = {
  klaviyo: {
    get_lists: { label: "List your lists", line: "Names of your email lists", by: ["klaviyo_lists", "klaviyo_setup"] },
    get_list: { label: "Count a list", line: "How many profiles are on one list", by: ["klaviyo_list_size"] },
    get_metrics: { label: "List metrics", line: "Names of the events Klaviyo tracks", by: ["klaviyo_campaigns", "klaviyo_flows", "klaviyo_setup"] },
    get_campaign_report: { label: "Campaign results", line: "Opens, clicks and orders per campaign", by: ["klaviyo_campaigns"] },
    get_flow_report: { label: "Flow results", line: "Opens, clicks and orders per flow", by: ["klaviyo_flows"] },
    get_flows: { label: "List flows", line: "Each flow's name, status and trigger", by: ["klaviyo_setup"] },
  },
  klaviyo_drafts: {
    klaviyo_create_draft: { label: "Create a campaign draft", line: "Makes a draft campaign to one of your lists" },
  },
  mercury: {
    getAccounts: { label: "Read balances", line: "Your accounts and what's in each", by: ["mercury_balances", "calc_burn_rate", ...SNAPSHOT] },
    listTransactions: { label: "Read charges", line: "Money in and out, by date", by: ["mercury_charges", "calc_burn_rate", "report_books_sync"] },
    listCategories: { label: "Read categories", line: "The categories a charge can have", by: ["mercury_categories"] },
    getTransactionById: { label: "Check one charge", line: "Reads a charge again right before a change", code: "Checked before each approved change" },
    getOrganization: { label: "Read the account name", line: "Which Mercury organization is signed in", code: "Shown on Sign-ins" },
  },
  mercury_write: {
    updateTransaction: { label: "Set category and memo", line: "Changes one charge's category or memo" },
  },
  mercury_files: {
    mercury_attach_receipt: { label: "Attach a receipt", line: "Adds a receipt file to one charge" },
  },
  notion: {
    notion_page_text: { label: "Read a page", line: "The text of a page you linked", by: ["notion_read_page"] },
    notion_row_on: { label: "Find a day's row", line: "Looks up one dated row in a database", by: ["report_morning_brief"], code: BRIEF },
    notion_create_page: { label: "Write a report page", line: "Adds a page under the page you picked", by: ["report_notion_page", "report_leads", "report_books_sync"] },
    notion_create_row: { label: "Add a row", line: "Adds a brief or Build Board row", by: ["report_morning_brief"], code: BRIEF },
    notion_update_row: { label: "Update a row", line: "Changes a row it added", by: ["report_morning_brief"], code: BRIEF },
    notion_archive_row: { label: "Archive a row", line: "Moves an old brief row to the trash", by: ["report_morning_brief"], code: BRIEF },
  },
  shopify: {
    shopify_orders_between: { label: "Read orders by day", line: "Orders and sales between two dates", by: ["calc_days_of_stock", "calc_sales_gap", ...SNAPSHOT] },
    shopify_order_costs: { label: "Read order costs", line: "Unit costs of what sold, for margins", by: [...SNAPSHOT] },
    shopify_open_orders: { label: "Read open orders", line: "Orders not shipped yet", by: ["shopify_open_orders"] },
    shopify_recent_orders: { label: "Read recent orders", line: "The latest orders, with no names or addresses", by: ["shopify_recent_orders", "shopify_setup"] },
    shopify_stock_levels: { label: "Read stock", line: "How many of each item you have", by: ["shopify_stock_levels"] },
    shopify_variant_stock: { label: "Read stock per variant", line: "Stock for each size or flavor", by: ["calc_days_of_stock"] },
    shopify_product_copy: { label: "Read product text", line: "Each product's description and SEO text", by: ["shopify_product_copy", "shopify_setup"] },
    shopify_orders_to_ship: { label: "Read orders to ship", line: "Paid orders you ship yourself", by: ["shopify_orders_to_ship"] },
    shopify_discount_codes: { label: "Read discount codes", line: "Codes live now and how often used", by: ["shopify_discount_codes"] },
    shopify_orders_to_refund: { label: "Read refundable orders", line: "Recent orders and what can be refunded", by: ["shopify_orders_to_refund"] },
    shopify_product_facts: { label: "Read product facts", line: "Facts from your products, for claims", by: ["product_facts"] },
    shopify_collections: { label: "List collections", line: "Collection names and counts, nothing else", code: "Shown in Handbook › Products and prices" },
    shopify_add_tags: { label: "Tag an order or customer", line: "Adds tags to one order or customer" },
    shopify_set_stock: { label: "Set a stock count", line: "Sets one item's count at one location" },
    shopify_update_copy: { label: "Rewrite product text", line: "New description or SEO text on one product" },
    shopify_mark_shipped: { label: "Mark shipped", line: "Marks an order shipped, with tracking" },
    shopify_create_discount: { label: "Create a discount code", line: "One percent-off code inside your caps" },
    shopify_refund: { label: "Refund an order", line: "Refunds to the original payment, inside caps" },
  },
  gmail_read: {
    gmail_search: { label: "Search mail", line: "Finds emails by sender, words and date", by: ["gmail_search_mail", "report_books_sync"] },
    gmail_message: { label: "Open a message", line: "Reads one email", by: ["gmail_search_mail", "gmail_read_mail", "report_books_sync"] },
    gmail_attachment: { label: "Download an attachment", line: "Gets a file from one email", by: ["gmail_read_mail", "report_books_sync"] },
  },
  gmail: {
    gmail_create_draft: { label: "Create a draft", line: "Puts an email in your Drafts folder" },
    gmail_send: { label: "Send an email", line: "Sends one email to a lead, with a stop line code adds" },
  },
  ga4: {
    ga4_properties: { label: "List properties", line: "The Analytics properties you can pick from", code: "The property picker" },
    ga4_overview: { label: "Read visits", line: "Visitors, sessions and key events", by: ["analytics_overview", "weekly_numbers"] },
    ga4_top_pages: { label: "Read top pages", line: "Your most viewed pages", by: ["analytics_top_pages"] },
    ga4_channels: { label: "Read channels", line: "Where visitors came from", by: ["analytics_channels"] },
    ga4_setup: { label: "Check setup", line: "Whether key events and links are set up", by: ["analytics_setup", "calc_sales_gap"] },
  },
  mailchimp: {
    mailchimp_audiences: { label: "Read audiences", line: "Your audiences and how many are on each", by: ["mailchimp_audiences"] },
    mailchimp_campaigns: { label: "Campaign results", line: "Opens and clicks per campaign", by: ["mailchimp_results"] },
    mailchimp_setup: { label: "Check setup", line: "Automations and account health", by: ["mailchimp_account_setup"] },
  },
  mailchimp_drafts: {
    mailchimp_create_draft: { label: "Create a campaign draft", line: "Makes a draft campaign to one audience" },
  },
  woo: {
    woo_orders: { label: "Read orders", line: "Orders, best sellers and repeat buyers", by: ["woo_orders"] },
    woo_low_stock: { label: "Read low stock", line: "Products at or below a count", by: ["woo_low_stock"] },
  },
  woo_notes: {
    woo_add_order_note: { label: "Add an order note", line: "A private note the customer doesn't see" },
  },
  hubspot: {
    hubspot_deals: { label: "Read deals", line: "Open deals by stage, and ones gone quiet", by: ["hubspot_deals"] },
    hubspot_contacts: { label: "Count contacts", line: "How many contacts and companies, no list", by: ["hubspot_contacts"] },
  },
  apollo: {
    apollo_people: { label: "Find people", line: "People at companies by title and place, no emails", by: ["apollo_people"] },
    apollo_saved_contacts: { label: "Read saved contacts", line: "Contacts saved in your Apollo, no emails", by: ["apollo_saved_contacts"] },
    apollo_work_email: { label: "Look up a work email", line: "For new leads after a run: verified only, 1 credit each, capped", by: ["report_leads"] },
  },
  hubspot_deals: {
    hubspot_move_deal: { label: "Move a deal", line: "Moves a deal to another stage, with a note" },
  },
  stripe: {
    stripe_balance: { label: "Read balance", line: "Available and pending money", by: ["stripe_balance"] },
    stripe_money_in: { label: "Read money in", line: "Payments, fees and refunds over a period", by: ["stripe_money_in"] },
    stripe_subscriptions: { label: "Read subscriptions", line: "Active, new and cancelled subscriptions", by: ["stripe_subscriptions"] },
    stripe_open_invoices: { label: "Read open invoices", line: "Unpaid invoices and what's overdue", by: ["stripe_open_invoices"] },
    stripe_customers: { label: "List customers", line: "Customers an invoice can go to", by: ["stripe_customers"] },
  },
  stripe_drafts: {
    stripe_create_invoice_draft: { label: "Create an invoice draft", line: "A draft invoice you finalize in Stripe" },
  },
  quickbooks: {
    quickbooks_profit_loss: { label: "Read profit and loss", line: "Income, expenses and profit for a period", by: ["quickbooks_profit_loss"] },
    quickbooks_uncategorized: { label: "Read uncategorized", line: "Expenses still in Uncategorized Expense", by: ["quickbooks_uncategorized", "quickbooks_setup"] },
    quickbooks_expense_accounts: { label: "List expense accounts", line: "The accounts an expense can move to", by: ["quickbooks_expense_accounts", "quickbooks_setup"] },
    quickbooks_unpaid_bills: { label: "Read unpaid bills", line: "Bills you owe and what's overdue", by: ["quickbooks_unpaid_bills", "quickbooks_setup"] },
    quickbooks_receivables: { label: "Read money owed to you", line: "Unpaid customer invoices by age", by: ["quickbooks_receivables"] },
    quickbooks_categorize_expense: { label: "Categorize an expense", line: "Moves one expense out of Uncategorized" },
  },
  square: {
    square_payments: { label: "Read payments", line: "Sales and refunds over some days", by: ["square_payments"] },
    square_locations: { label: "List locations", line: "Your active locations", by: ["square_locations"] },
    square_open_invoices: { label: "Read open invoices", line: "Unpaid invoices and what's overdue", by: ["square_open_invoices"] },
    square_customers: { label: "List customers", line: "Customers an invoice can go to", by: ["square_customers"] },
    square_appointments: { label: "Read appointments", line: "Bookings, past or coming up", by: ["square_appointments"] },
    square_create_invoice_draft: { label: "Create an invoice draft", line: "A draft invoice you publish in Square" },
  },
  calendar: {
    calendar_events: { label: "Read your week", line: "Event times and titles, no guests", by: ["calendar_week"] },
    calendar_free: { label: "Find free time", line: "Open slots inside your hours", by: ["calendar_free_time"] },
  },
  calendar_holds: {
    calendar_create_hold: { label: "Add a private hold", line: "A hold on your calendar, with no guests" },
  },
  meta: {
    meta_ad_accounts: { label: "List ad accounts", line: "The ad accounts your sign-in can see", by: ["meta_ad_accounts"] },
    meta_ad_results: { label: "Read ad results", line: "Spend and cost per result for each ad", by: ["meta_ad_results"] },
    meta_setup: { label: "Check setup", line: "Pixel, results and spend across accounts", by: ["meta_ads_setup"] },
  },
  instagram: {
    instagram_account: { label: "Read the account", line: "Handle, followers and number of posts", by: ["instagram_account"] },
    instagram_posts: { label: "Read posts", line: "Your latest posts and their numbers", by: ["instagram_posts"] },
    instagram_comments: { label: "Read comments", line: "New comments on your posts", by: ["instagram_comments"] },
    instagram_messages: { label: "Read messages", line: "Conversations from the last day", by: ["instagram_messages"] },
  },
  tiktok: {
    tiktok_account: { label: "Read the account", line: "Followers, likes and number of videos", by: ["tiktok_account"] },
    tiktok_videos: { label: "Read videos", line: "Your latest videos' views and likes", by: ["tiktok_videos"] },
  },
  meta_pauses: {
    meta_pause_ad: { label: "Pause an ad", line: "Pauses one ad that's over your cost target" },
  },
  github: {
    github_open_prs: { label: "Read pull requests", line: "Open pull requests in the repos you picked", by: ["github_open_prs"] },
    github_pr_files: { label: "Read changed files", line: "The files one pull request changes", by: ["github_pr_files"] },
    github_open_issues: { label: "Read issues", line: "Open issues in the repos you picked", by: ["github_open_issues"] },
    github_checks: { label: "Read checks", line: "Passing and failing checks per branch", by: ["github_checks"] },
  },
  browser: {
    browser_open: { label: "Start a browser", line: "A hosted browser for one run, that only reads", by: ["browser_look"] },
    browser_act: { label: "Look at web pages", line: "Open, click, scroll, read and take screenshots", by: ["browser_look"] },
    browser_record: { label: "Read a filled form", line: "Reads a form's fields and button, to ask you first", by: ["browser_submit"] },
    browser_close: { label: "End the browser", line: "Closes the run's browser when it's done", by: ["browser_look"] },
    browser_submit: { label: "Fill and send a form", line: "Sends one form you approved, on a site you listed" },
  },
};

export type ToolKindHere = "write" | "report" | "read";

/** One row on a connection's Tools tab. */
export interface ToolRowData {
  /** The sign-in it is on; null for a tool of a connection with no sign-in (built in, email, the web). */
  server: McpId | null;
  tool: string;
  kind: ToolKindHere;
  label: string;
  line: string;
  /** The agent tools behind it: catalog ids. */
  by: string[];
  code?: string;
}

/** A catalog tool, as much of it as this file needs. */
export interface CatalogRef { id: string; kind: string; becomes?: string }

/** Every tool on these sign-ins, write tools first (the profile's order), then report tools, then read tools. */
export function serverRows(servers: readonly McpId[], catalog: readonly CatalogRef[]): ToolRowData[] {
  const out: ToolRowData[] = [];
  const kinds: ToolKindHere[] = ["write", "report", "read"];
  for (const kind of kinds) for (const server of servers) {
    const srv = MCP_SERVERS[server];
    const names = kind === "write" ? (srv.writeTools as readonly { tool: string; actionType: string }[]).map((w) => w.tool) : kind === "report" ? srv.reportTools : srv.readTools;
    for (const tool of names) {
      const t = SERVER_TOOL_TEXT[server]?.[tool] ?? { label: tool, line: "" };
      const action = kind === "write" ? (srv.writeTools as readonly { tool: string; actionType: string }[]).find((w) => w.tool === tool)!.actionType : null;
      const by = action ? catalog.filter((c) => c.kind === "action" && c.becomes === action).map((c) => c.id) : [...(t.by ?? [])];
      out.push({ server, tool, kind, label: t.label, line: t.line, by, ...(t.code ? { code: t.code } : {}) });
    }
  }
  return out;
}

/** How a job step uses one tool: a read is always on for it; a write is Ask me or Allow (its doer's level). */
export type Use = "off" | "ask" | "allow_undo" | "allow";
export const USE_WORD: Record<Use, string> = { off: "Off", ask: "Ask me", allow_undo: "Allow, with undo", allow: "Allow" };
/** The trust level an action runs at, as the use the owner sees. */
export const levelUse = (l: "draft" | "act_undo" | "act"): Use => (l === "draft" ? "ask" : l === "act_undo" ? "allow_undo" : "allow");

export type Tone = "off" | "ask" | "allow" | "code";
export interface Summary { word: string; tone: Tone }

/**
 * The state shown on a row's button: the strongest use any job step has, "for some steps" when steps differ or
 * some have it off, "Not in a job" when none uses it. A tool only OPERATOR calls says so.
 */
export function summarize(uses: readonly Use[], code?: string, reportOnly = false): Summary {
  const on = uses.filter((u) => u !== "off");
  if (!on.length) return code ? { word: "OPERATOR only", tone: "code" } : { word: "Not in a job", tone: "off" };
  if (reportOnly) return { word: "After a run", tone: "allow" };
  const top: Use = on.includes("allow") ? "allow" : on.includes("allow_undo") ? "allow_undo" : "ask";
  const mixed = on.some((u) => u !== top) || on.length < uses.length;
  const word = top === "ask" ? "Ask me" : "Allow";
  return { word: mixed ? `${word} for some steps` : word, tone: top === "ask" ? "ask" : "allow" };
}

/** "Rowan", "Rowan and Quinn", "Rowan, Quinn and 2 more". */
export function namesLine(names: readonly string[], max = 2): string {
  if (!names.length) return "No job";
  if (names.length <= max) return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `${names.slice(0, max).join(", ")} and ${names.length - max} more`;
}

/** Which of `servers` sign-in a connection's page lists first: the reading one, then the rest as the profile names them. */
export const signInsOf = (c: { mcp?: McpId; mcpMore?: readonly McpId[] }): McpId[] => (c.mcp ? [c.mcp, ...(c.mcpMore ?? [])] : []);

/** The tab a connection page shows. */
export type ConnTab = "tools" | "signins" | "sites";
export const tabOf = (v: string | undefined): ConnTab => (v === "signins" ? "signins" : v === "sites" ? "sites" : "tools");

// ---- The Sign-ins tab (connections at a glance slice 3, to the approved mockup's Gmail Sign-ins board)

/** The most a sign-in's job and its scope words may be: one line each on the row. */
export const JOB_MAX = 90;
export const SCOPE_WORDS_MAX = 60;

/** The scope chips on a sign-in's row: the scope names asked for, short. A pasted key has none (its words say what it reaches). */
export function scopeChips(srv: { auth: string; scopes: readonly string[] }): string[] {
  if (srv.auth === "token") return [];
  const short = srv.scopes.filter((s) => s !== "offline_access").map((s) => s.replace(/^https:\/\/www\.googleapis\.com\/auth\//, ""));
  return short.length > 3 ? [...short.slice(0, 2), `+${short.length - 2} more`] : short;
}

/** Whether a sign-in reads or changes: a write or report tool makes it a changing one (the hand), else the eye. */
export const signInKind = (srv: { writeTools: readonly unknown[]; reportTools: readonly unknown[] }): "write" | "read" => (srv.writeTools.length || srv.reportTools.length ? "write" : "read");

export type SignInState = "missing" | "new" | "on" | "paused";
export const SIGN_IN_WORD: Record<SignInState, string> = { missing: "Not set up", new: "Not connected", on: "Working", paused: "Paused" };
export const signInState = (s: { connected: boolean; paused: boolean } | null): SignInState => (!s ? "missing" : !s.connected ? "new" : s.paused ? "paused" : "on");

/**
 * How the connection is limited, in at most four short lines worked out from its profiles: whose server it is,
 * the vault, and where the service offers nothing narrower (CLAUDE.md: "Connections says so").
 */
export function limitLines(conn: string, servers: readonly { name: string; auth: string; readTools: readonly string[]; writeTools: readonly unknown[]; limitNote?: string }[]): string[] {
  const out: string[] = [];
  if (servers.some((s) => s.auth !== "oauth")) out.push(`OPERATOR’s own ${conn} server, run in the app. It is the only code that talks to ${conn}.`);
  for (const s of servers.filter((x) => x.auth === "oauth")) out.push(`${s.name}’s own server. OPERATOR calls only the ${s.readTools.length + s.writeTools.length} tools named in its code; if one changes, it pauses.`);
  if (servers.length) out.push("Sign-ins are locked in this business’s vault and never shown, logged or given to the AI.");
  for (const n of [...new Set(servers.map((s) => s.limitNote).filter((x): x is string => !!x))]) out.push(n);
  return out.slice(0, 4);
}

/** Every sign-in's log as one history, newest first, each line naming its sign-in when there are several. */
export function mergedLog<E extends { at: string }>(logs: readonly { name: string; log: readonly E[] }[]): (E & { who: string | null })[] {
  const many = logs.filter((l) => l.log.length).length > 1;
  return logs.flatMap((l) => l.log.map((e) => ({ ...e, who: many ? l.name : null }))).sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}
