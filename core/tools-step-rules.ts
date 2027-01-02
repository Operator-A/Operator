// First-run setup (cards 152, 195, docs/setup.md): the parts of a business a tool runs, and connecting them step by step. Pure, so
// `npm run check:tools-step` can test it. Which tools a department needs is worked out from its
// template's tools and each tool's `needs`, never typed by hand. Connecting itself is unchanged: the
// same Connect pages and key forms as Connections, the same profiles (core/mcp-rules.ts).
import { checkServiceName } from "@/core/connector-rules";
import { MCP_SERVERS, type McpId } from "@/core/mcp-rules";
import type { FactTopic } from "@/core/setup-rules";

export type ToolTileId = "shopify" | "mercury" | "klaviyo" | "gmail" | "analytics" | "calendar" | "stripe" | "mailchimp" | "woo" | "hubspot" | "apollo" | "meta" | "quickbooks" | "square" | "instagram" | "tiktok" | "github";

export interface ToolTile {
  id: ToolTileId;
  name: string;
  /** What agents get from it, in a few words. */
  gives: string;
  /** The sign-in or key on Connections it stands for. Null for a tool that isn't built yet. */
  mcp: McpId | null;
  /** Click-by-click, in the order the founder does them. */
  steps: readonly string[];
  /** A second sign-in some departments need, offered once the first is connected (Gmail drafts, held only by the gateway). */
  also?: { mcp: McpId; label: string; why: string };
}

export const TOOL_TILES: readonly ToolTile[] = [
  {
    id: "shopify", name: "Shopify", gives: "Orders, products and stock", mcp: "shopify",
    steps: [
      "Type your store’s address below (it ends in .myshopify.com; Shopify shows it under Settings > Domains).",
      "In Shopify admin, open **Settings > Apps > Develop apps** and tap **Build apps in Dev Dashboard**. Tap **Create app** and name it OPERATOR.",
      "In the new version, tick **read_orders**, **read_products** and **read_inventory**, tap **Release**, then **Install** it on your store.",
      "Open the app’s **Settings**, copy the **Client ID** and **Secret**, and paste both below.",
    ],
  },
  {
    id: "mercury", name: "Mercury", gives: "Bank balances and charges", mcp: "mercury",
    steps: [
      "Tap Connect Mercury below. Mercury’s own sign-in page opens.",
      "Sign in as an admin of the business’s Mercury account.",
      "On Mercury’s page, pick the business (not a personal or household account) and tap Allow.",
      "Back here, check that the name shown is your business.",
    ],
  },
  {
    id: "klaviyo", name: "Klaviyo", gives: "Email lists, campaigns and flows", mcp: "klaviyo",
    steps: [
      "Tap Connect Klaviyo below. Klaviyo’s own sign-in page opens.",
      "Sign in as an Owner, Admin or Manager of the account.",
      "If you have more than one account, pick the business’s, then tap Allow.",
    ],
  },
  {
    id: "gmail", name: "Gmail", gives: "Receipts from your inbox", mcp: "gmail_read",
    steps: [
      "Tap Connect Gmail below. Google’s own sign-in page opens.",
      "Pick the business mailbox your receipts come to.",
      "Google shows one box, to read your email. Leave it ticked and tap Continue.",
    ],
    also: { mcp: "gmail", label: "Gmail drafts", why: "Prospecting puts each email you approve in Drafts with a second sign-in that can only make drafts. Only the gateway uses it, and you send every email from Gmail." },
  },
  {
    id: "analytics", name: "Google Analytics", gives: "Visits, pages and conversions", mcp: "ga4",
    steps: [
      "Tap Connect Google Analytics below. Google’s own sign-in page opens.",
      "Pick a Google account that can see the business’s Analytics (any role, even Viewer, is enough).",
      "Google shows one box, to see your Analytics data. Leave it ticked and tap Continue.",
      "Back here, if the account sees more than one property, tap Use this one next to the business’s site.",
    ],
  },
  {
    id: "meta", name: "Meta Ads", gives: "Spend and cost per result for each ad", mcp: "meta",
    steps: [
      "Tap Connect Meta Ads below. Facebook’s own sign-in page opens.",
      "Sign in with a Facebook account that can see the business’s ad account in Ads Manager.",
      "Facebook asks to let OPERATOR read your ads. Tap Continue, then pick the business and its ad account if it asks.",
      "Back here, it shows how many ad accounts it can see.",
    ],
    also: { mcp: "meta_pauses", label: "Meta Ads pauses", why: "An agent you give pauses to can pause a running ad whose cost per result is over the target you set, after you approve, with a second sign-in that only the gateway uses. It can’t change a budget or start anything." },
  },
  {
    id: "hubspot", name: "HubSpot", gives: "Deals by stage and who went quiet", mcp: "hubspot",
    steps: [
      "In HubSpot, open Development > Keys > Service keys and tap Create service key. You need to be a super admin.",
      "Name it OPERATOR agents and tap Add new scope.",
      "Tick crm.objects.deals.read, crm.objects.contacts.read and crm.objects.companies.read, tap Update, then Create.",
      "Copy the key (it starts with pat-) and paste it below.",
    ],
    also: { mcp: "hubspot_deals", label: "HubSpot deal moves", why: "An agent you give deal moves to can move a deal to another stage and log why, after you approve, with a second key that can change deals and that only the gateway uses. It never emails anyone." },
  },
  {
    id: "apollo", name: "Apollo", gives: "People to contact at the companies you sell to", mcp: "apollo",
    steps: [
      "In Apollo, open Settings > Integrations > API Keys and tap Create new key.",
      "Name it OPERATOR agents. Leave Set as master key off.",
      "Tick only api/v1/mixed_people/api_search, api/v1/contacts/search and api/v1/people/match, then tap Create API key.",
      "Copy the key (Apollo shows it once) and paste it below.",
    ],
  },
  {
    id: "woo", name: "WooCommerce", gives: "Orders, best sellers and stock", mcp: "woo",
    steps: [
      "In WordPress, open WooCommerce > Settings > Advanced > REST API and tap Add key.",
      "Name it OPERATOR agents, pick your own user, and set Permissions to Read.",
      "Tap Generate API key. WooCommerce shows the consumer key and secret once.",
      "Paste your store’s address (https://…), the consumer key and the consumer secret below, separated by spaces.",
    ],
    also: { mcp: "woo_notes", label: "WooCommerce order notes", why: "An agent you give order notes to can add a private note you approved to an order, with a second Read/Write key only the gateway uses. Customers never see these notes." },
  },
  {
    id: "mailchimp", name: "Mailchimp", gives: "Audiences and campaign results", mcp: "mailchimp",
    steps: [
      "In Mailchimp, tap your profile picture, then Profile.",
      "Open Extras, then API keys, and tap Create A Key.",
      "Name it OPERATOR agents and tap Generate Key.",
      "Copy the key (it ends in -us and a number) and paste it below. Mailchimp shows it only once.",
    ],
    also: { mcp: "mailchimp_drafts", label: "Mailchimp campaign drafts", why: "An agent you give campaign drafts to can put a campaign you approved in Mailchimp as a draft, with a second key only the gateway uses. You send every campaign from Mailchimp." },
  },
  {
    id: "calendar", name: "Google Calendar", gives: "Your week and free time", mcp: "calendar",
    steps: [
      "Tap Connect Google Calendar below. Google’s own sign-in page opens.",
      "Pick the Google account whose calendar the business runs on.",
      "Google shows one box, to see your calendar events. Leave it ticked and tap Continue.",
    ],
    also: { mcp: "calendar_holds", label: "Calendar holds", why: "An agent you give holds to can block time for you, as a private event with no guests. Only the gateway uses this second sign-in, after you approve, and it never invites or emails anyone." },
  },
  {
    id: "stripe", name: "Stripe", gives: "Payments, subscriptions and open invoices", mcp: "stripe",
    steps: [
      "In Stripe, open Developers > API keys (on the Stripe dashboard, bottom left).",
      "Tap Create restricted key. If Stripe asks how you’ll use it, pick the option for your own integration.",
      "Name it OPERATOR read.",
      "Set Balance, Balance transaction sources, Subscriptions, Invoices and Customers to Read. Leave everything else on None.",
      "Tap Create key, then copy the key (it starts with rk_live_) and paste it below.",
    ],
    also: { mcp: "stripe_drafts", label: "Stripe invoice drafts", why: "To draft invoices you approve, paste a second restricted key that can write invoices and nothing else. Only the gateway uses it, and you finalize and send each invoice from Stripe." },
  },
  {
    id: "quickbooks", name: "QuickBooks Online", gives: "Profit and loss, bills, what customers owe, and expenses to categorize", mcp: "quickbooks",
    steps: [
      "Tap Connect QuickBooks below. Intuit’s own sign-in page opens.",
      "Sign in as an admin of the business’s QuickBooks company.",
      "If you have more than one company, pick the business’s, then tap Connect.",
      "Back here, check that the company name shown is your business.",
    ],
  },
  {
    id: "square", name: "Square", gives: "Sales, appointments, unpaid invoices, and invoice drafts", mcp: "square",
    steps: [
      "Tap Connect Square below. Square’s own sign-in page opens.",
      "Sign in as the owner of the business’s Square account.",
      "Square lists what OPERATOR asks for. Tap Allow.",
      "Back here, check that the business name shown is yours.",
    ],
  },
  {
    id: "instagram", name: "Instagram", gives: "Your posts and their numbers, new comments and messages", mcp: "instagram",
    steps: [
      "Check the business’s Instagram is a professional account: in Instagram, open Settings, Account type and tools. It should say Business or Creator.",
      "Tap Connect Instagram below. Instagram’s own sign-in page opens.",
      "Sign in with the business’s Instagram account.",
      "Instagram lists what OPERATOR asks for. Leave every box ticked and tap Allow.",
      "Back here, check that the handle shown is the business’s.",
    ],
  },
  {
    id: "tiktok", name: "TikTok", gives: "Your account’s numbers and your videos’ views", mcp: "tiktok",
    steps: [
      "Tap Connect TikTok below. TikTok’s own sign-in page opens.",
      "Sign in with the business’s TikTok account.",
      "TikTok lists what OPERATOR asks for. Tap Authorize.",
      "Back here, check that the name shown is the business’s.",
    ],
  },
  {
    id: "github", name: "GitHub", gives: "Open pull requests, issues and checks, read only", mcp: "github",
    steps: [
      "Tap Connect GitHub below. GitHub’s own sign-in page opens.",
      "Sign in with a GitHub account that owns the business’s repos, and tap Authorize.",
      "If GitHub asks where to install the OPERATOR app, pick that account, choose Only select repositories, pick the repos agents should read, and tap Install.",
      "Then open Connections, tap GitHub, and turn on each repo agents may read.",
    ],
  },
];

export const TILE_BY_ID = Object.fromEntries(TOOL_TILES.map((t) => [t.id, t])) as Record<ToolTileId, ToolTile>;

/**
 * Where a tile's Connect goes from setup (decided 2026-12-06): a sign-in that comes back to /start; a key pasted on
 * Connections (no sign-in to come back from); Shopify's key form, which /start draws itself (null). `pick`: Google
 * Analytics is signed in but has no property yet, which is picked on Connections.
 */
export function setupConnectHref(tile: ToolTile, pick = false): string | null {
  if (!tile.mcp || tile.id === "shopify") return null;
  if (pick || MCP_SERVERS[tile.mcp].auth === "token") return `/connections?c=${tile.mcp}&from=start`;
  return `/connections/${tile.mcp}/connect?from=start`;
}

/** What each permission a tile asks for is for, in plain words. Every scope of every tile's profile is here (check:tools-step). */
export const SCOPE_WORDS: Record<string, string> = {
  "pull requests: read": "see open pull requests and the files they change",
  "checks: read": "see whether checks pass",
  "issues: read": "see open issues",
  "metadata: read": "see the names of the repos you picked",
  "accounts:read": "see which Klaviyo account this is",
  "lists:read": "see your lists and how many people are on each",
  "metrics:read": "read opens, clicks and other counts",
  "campaigns:read": "read how each campaign did",
  "flows:read": "read how each flow did",
  read: "see accounts, balances, charges and categories. It can’t move money or change anything",
  offline_access: "stay signed in, so morning runs work while you sleep",
  "https://www.googleapis.com/auth/gmail.readonly": "search and read email. Google refuses it anything that drafts, sends, labels or deletes",
  "https://www.googleapis.com/auth/analytics.readonly": "see your Analytics reports. Google refuses it any change to your Analytics account",
  "a Mailchimp API key (Mailchimp keys can't be narrowed; our server only reads audience counts, campaign reports and automation settings)": "read your audiences’ sizes, how each campaign did, and how your automations are set up. Mailchimp keys reach the whole account, so our server is the limit: it has no other calls",
  "a second Mailchimp API key, used only to make a draft campaign you approved": "make a draft campaign you approved. Our server has no send or schedule call, so you send it from Mailchimp",
  "ads_read": "read your ad accounts and each ad’s spend and results. Our server never asks for audiences or people.",
  "ads_management": "pause a running ad you approved, when it is over your cost target. Only the gateway uses it; our server can’t change a budget, start, edit or delete anything.",
  "a HubSpot service key with crm.objects.deals.read, crm.objects.contacts.read and crm.objects.companies.read only (a key that can change deals is refused)": "read your deals and count your contacts and companies. Our server never asks for a contact list, an email or a phone number",
  "a second HubSpot service key with crm.objects.deals.read and crm.objects.deals.write, used only to move a deal you approved and note why": "move a deal you approved to another stage and log why. Only the gateway uses it; it can’t create, delete or merge records, or email anyone",
  "an Apollo API key with only api/v1/mixed_people/api_search, api/v1/contacts/search and api/v1/people/match ticked (a master key is refused)": "find people at companies and read the contacts saved in your Apollo, both free, and look up verified work emails for new leads after a run, 1 credit each inside your caps. Never a personal email or phone",
  "a WooCommerce REST key with Read permission (a Read/Write key is refused)": "read orders, best sellers and stock. Our server never asks for customer names, emails or addresses",
  "a WooCommerce REST key with Read/Write permission, used only to add a private note you approved": "add a private note you approved to an order. Our server has no other write, so it can’t change orders, products or stock",
  "https://www.googleapis.com/auth/calendar.events.readonly": "see the events on your calendars. It can’t change, add or delete anything",
  "https://www.googleapis.com/auth/calendar.events": "add a private hold you approved to your calendar. Our server has no code to change or delete an event, or to invite anyone",
  "https://www.googleapis.com/auth/gmail.compose": "Gmail drafts only: put an email you approved in Drafts. There is no send tool, so you send it from Gmail",
  "a Stripe restricted key with Read on Balance, Balance transaction sources, Subscriptions, Invoices and Customers, and None on everything else (a key that can change anything is refused)": "see your balance, payments, subscriptions, open invoices and customers. A key that can change anything is refused",
  "a Stripe restricted key with Write on Invoices and Invoice items, Read on Customers, and None on everything else, used only to make a draft invoice": "make a draft invoice you approved. It can’t finalize, send, charge or refund",
  "com.intuit.quickbooks.accounting": "see your profit and loss, expenses, accounts, unpaid bills and what customers owe, and move an expense out of Uncategorized Expense after you approve. Intuit’s one accounting permission can do more, so our server holds it to exactly that: it never changes an amount and never creates or deletes anything",
  MERCHANT_PROFILE_READ: "see your business’s name and locations",
  PAYMENTS_READ: "see your payments, refunds and Square’s fees",
  CUSTOMERS_READ: "see your customers, so an invoice can name one",
  INVOICES_READ: "see your invoices and what is still owed",
  INVOICES_WRITE: "make a draft invoice you approved. Square’s permission can also publish and cancel invoices; our server has no code to do either, so you publish from Square",
  ORDERS_WRITE: "make the order a Square invoice sits on, only for a draft you approved. Our server never changes or cancels an order",
  APPOINTMENTS_READ: "see your bookings in Square Appointments, counted by day. It can’t book, move or cancel one",
  APPOINTMENTS_ALL_READ: "see bookings for every staff member and location, not only your own. Customer names and contact details aren’t read",
  "the app’s read scopes": "read orders, products and stock",
  write_orders: "add tags to an order, and refund an order to its original payment inside your refund caps on Settings, each only after you approve",
  write_customers: "add tags to a customer, only after you approve",
  write_inventory: "set an item’s stock count at a location, only after you approve each change",
  write_products: "rewrite a product’s description and SEO text, after you approve (later on its own, once it has earned trust); never prices or deletes",
  write_merchant_managed_fulfillment_orders: "mark an order you ship yourself shipped, with a tracking number, only after you approve each one. Shopify then emails the customer its shipping confirmation",
  instagram_business_basic: "see your Instagram account’s handle, followers and posts",
  instagram_business_manage_comments: "read the comments on your posts. Instagram’s permission can also reply; our server only reads with this sign-in",
  instagram_business_manage_messages: "read messages people sent the account in the last day. Instagram’s permission can also reply; our server only reads with this sign-in",
  "user.info.basic": "see your TikTok account’s name",
  "user.info.stats": "see your followers, total likes and number of videos",
  "video.list": "see your public videos and their views, likes, comments and shares. It can’t post or delete anything",
  write_discounts: "create a percent-off discount code you approved, inside your caps on Settings (most off, uses and days). It never changes or deletes a code",
};

/** The permissions a tile asks for, each with what it is for. */
export function permissionsOf(tile: ToolTile): { scope: string; words: string }[] {
  if (!tile.mcp) return [];
  return [tile.mcp, ...(tile.also ? [tile.also.mcp] : [])].flatMap((id) => MCP_SERVERS[id].scopes.map((s) => ({ scope: s, words: SCOPE_WORDS[s] ?? s })))
    .filter((p, i, all) => all.findIndex((q) => q.scope === p.scope) === i);
}

/** A tool's `needs` setting that means a tile must be connected. */
export const NEED_TILE: Record<string, ToolTileId> = {
  SHOPIFY_CONNECTED: "shopify", MERCURY_CONNECTED: "mercury", KLAVIYO_CONNECTED: "klaviyo", GMAIL_CONNECTED: "gmail", GMAIL_READ_CONNECTED: "gmail", ANALYTICS_CONNECTED: "analytics", CALENDAR_CONNECTED: "calendar", CALENDAR_HOLDS_CONNECTED: "calendar", MAILCHIMP_CONNECTED: "mailchimp", MAILCHIMP_DRAFTS_CONNECTED: "mailchimp", WOO_CONNECTED: "woo", WOO_NOTES_CONNECTED: "woo", HUBSPOT_CONNECTED: "hubspot", HUBSPOT_DEALS_CONNECTED: "hubspot", APOLLO_CONNECTED: "apollo", META_CONNECTED: "meta", META_PAUSES_CONNECTED: "meta", STRIPE_CONNECTED: "stripe", QUICKBOOKS_CONNECTED: "quickbooks", SQUARE_CONNECTED: "square", GITHUB_CONNECTED: "github", INSTAGRAM_CONNECTED: "instagram", TIKTOK_CONNECTED: "tiktok",
};

/**
 * The parts of a business a tool runs (card 195, docs/setup.md). Avery asks about one inside her
 * interview by naming its id only; code draws the card from this list: the common tools for the part,
 * Something else, None yet and Skip. A tool with a tile connects right there; any other is the founder's
 * answer, saved as a fact and put on our build list. Core parts show in the Your tools panel from the
 * start; the others only once Avery asks, because only she knows whether a part fits this business.
 * Nobody types which department a part feeds: that comes from the tiles' needs.
 */
export const CATEGORY_IDS = ["store", "payments", "money", "books", "list", "inbox", "site", "leads", "ads", "social", "support", "bookings", "shipping", "team"] as const;
export type CategoryId = (typeof CATEGORY_IDS)[number];
/** A tool Avery walks a founder into when they have none for the part (card 183): the founder creates the account and accepts its terms. */
export interface Starter { tile: ToolTileId; name: string; promise: string; steps: readonly string[] }
/** A tool on a part's card: its name, and its tile when it connects today. */
export interface ListedTool { name: string; tile?: ToolTileId }
export interface ToolCategory {
  id: CategoryId; area: string; question: string; value: string; ready: string;
  /** What the part means, in the words Avery reads when she picks a card (card 206). */
  covers: string;
  /** What Avery learns once it is connected, in a few words (the card's top line). */
  learns: string;
  /** Shown in the Your tools panel from the start; the rest appear once Avery asks. */
  core: boolean;
  /** The fact topic the founder's answer is saved under. */
  topic: FactTopic;
  /** The common tools, the connectable ones first. At most MAX_LISTED. */
  tools: readonly ListedTool[];
  /** The tools that connect today, from `tools`. */
  tiles: readonly ToolTileId[];
  starter?: Starter;
}
export const MAX_LISTED = 6;
type Def = Omit<ToolCategory, "tiles">;
const part = (d: Def): ToolCategory => ({ ...d, tiles: d.tools.flatMap((t) => (t.tile ? [t.tile] : [])) });
export const TOOL_CATEGORIES: readonly ToolCategory[] = [
  part({ id: "store", covers: "an online store or shop software where customers order", area: "Where you sell", core: true, topic: "channels", learns: "orders, products and stock", question: "Where do you sell?", value: "Your agents read orders, products and stock, and tell you what sold in plain words.", ready: "Your agents can see your orders, products and stock.",
    tools: [{ name: "Shopify", tile: "shopify" }, { name: "WooCommerce", tile: "woo" }, { name: "Square Online" }, { name: "Wix" }, { name: "Squarespace" }, { name: "Etsy" }] }),
  part({ id: "payments", covers: "how customers pay: the register or card reader at the counter, payment links and invoices", area: "Payments", core: true, topic: "sells", learns: "what you’re paid, refunds and unpaid invoices", question: "How do people pay you?", value: "Know what came in, what’s owed and what got refunded, without opening another dashboard.", ready: "Your payments are in reach.",
    tools: [{ name: "Stripe", tile: "stripe" }, { name: "Square", tile: "square" }, { name: "Clover" }, { name: "PayPal" }] }),
  part({ id: "money", covers: "the business bank account", area: "Bank", core: true, topic: "other", learns: "balances and every charge", question: "Where does the money live?", value: "Your bookkeeper categorizes every charge and matches the receipts.", ready: "Your books can start from your real transactions.",
    tools: [{ name: "Mercury", tile: "mercury" }, { name: "Chase" }, { name: "Bank of America" }, { name: "Wells Fargo" }] }),
  part({ id: "books", covers: "the bookkeeping software", area: "Books", core: true, topic: "other", learns: "profit and loss, bills and what’s owed to you", question: "What do you keep your books in?", value: "Monthly numbers come from your own books, not a guess.", ready: "Your books are in reach.",
    tools: [{ name: "QuickBooks Online", tile: "quickbooks" }, { name: "Xero" }, { name: "Wave" }] }),
  part({ id: "list", covers: "email newsletters and campaigns to customers", area: "Email marketing", core: true, topic: "channels", learns: "your lists and how campaigns did", question: "What do you use for email marketing?", value: "Campaigns get drafted from what sold best. You press send.", ready: "Your lists and past campaigns are in reach.",
    tools: [{ name: "Klaviyo", tile: "klaviyo" }, { name: "Mailchimp", tile: "mailchimp" }, { name: "Shopify Email" }, { name: "Kit" }],
    starter: { tile: "klaviyo", name: "Klaviyo", promise: "The free plan needs no card. It’s your account, I show you each tap, then you connect it here.", steps: [
      "Open klaviyo.com and tap Sign up.",
      "Type your email, your business’s name and your store’s address, and choose a password. Klaviyo shows its terms: read them and accept them yourself.",
      "Open the email Klaviyo sends you and tap the button to confirm your address.",
      "When Klaviyo asks about your store, choose Shopify and follow its steps so your customers and orders come across.",
      "Stay on the free plan: you don’t need to add a card.",
      "Come back here and tap Connect Klaviyo.",
    ] } }),
  part({ id: "inbox", covers: "the business email inbox and calendar", area: "Inbox and calendar", core: true, topic: "other", learns: "receipts, threads and your week", question: "What do you use for email?", value: "Receipts get matched from your inbox, and emails you approve wait in your Drafts.", ready: "Your agents can read your inbox and your week.",
    tools: [{ name: "Gmail", tile: "gmail" }, { name: "Google Calendar", tile: "calendar" }, { name: "Outlook" }] }),
  part({ id: "site", covers: "website visitor stats", area: "Website traffic", core: true, topic: "channels", learns: "visits, pages and where people drop off", question: "How do you track your website?", value: "Know where visitors come from and where they drop off.", ready: "Visits and conversions go into your summaries.",
    tools: [{ name: "Google Analytics", tile: "analytics" }, { name: "Plausible" }],
    starter: { tile: "analytics", name: "Google Analytics", promise: "It’s free. You create the property, I show you each tap, then you connect it here.", steps: [
      "Open analytics.google.com and sign in with the Google account you use for the business.",
      "Tap Start measuring. Type the business’s name as the account name, then tap Next.",
      "Type a property name (your store’s name), pick your time zone and currency, then tap Next.",
      "Pick your industry and size, tap Next, pick what you want to measure, then tap Create. Google shows its terms: read them and accept them yourself.",
      "Choose Web, type your store’s address, and tap Create stream.",
      "In Shopify, open Sales channels > Google & YouTube (add the app if it isn’t there), sign in with the same Google account and pick the property you just made.",
      "Come back here and tap Connect Google Analytics.",
    ] } }),
  part({ id: "leads", covers: "a CRM or list of leads, customers and deals", area: "Leads and customers", core: true, topic: "customers", learns: "your contacts, deals and who went quiet", question: "Where do you keep track of leads and customers?", value: "Follow-ups get drafted for the people who went quiet.", ready: "Your contacts and deals are in reach.",
    tools: [{ name: "HubSpot", tile: "hubspot" }, { name: "Apollo", tile: "apollo" }, { name: "Salesforce" }, { name: "Pipedrive" }] }),
  part({ id: "ads", covers: "paid ads on social media or search", area: "Ads", core: false, topic: "channels", learns: "spend and what each ad brought in", question: "Where do you run ads?", value: "See what each dollar of ads brought back.", ready: "Your ad numbers are in reach.",
    tools: [{ name: "Meta Ads", tile: "meta" }, { name: "Google Ads" }, { name: "TikTok Ads" }] }),
  part({ id: "social", covers: "social media posts", area: "Social", core: false, topic: "channels", learns: "posts and what people respond to", question: "Where do you post?", value: "Posts get drafted from what your customers respond to. You approve each one.", ready: "Your posts are in reach.",
    tools: [{ name: "Instagram", tile: "instagram" }, { name: "Facebook" }, { name: "TikTok", tile: "tiktok" }] }),
  part({ id: "support", covers: "where customer questions and help requests land", area: "Customer support", core: false, topic: "customers", learns: "what customers ask and how long they wait", question: "Where do customer questions land?", value: "Replies get drafted for the common questions.", ready: "Your support inbox is in reach.",
    tools: [{ name: "Gorgias" }, { name: "Zendesk" }, { name: "Help Scout" }] }),
  part({ id: "bookings", covers: "appointments and online booking", area: "Bookings", core: false, topic: "sells", learns: "appointments, no-shows and busy hours", question: "What do people book you through?", value: "Open slots and no-shows get followed up.", ready: "Your bookings are in reach.",
    tools: [{ name: "Square Appointments" }, { name: "Calendly" }, { name: "Acuity" }] }),
  part({ id: "shipping", covers: "shipping labels and tracking", area: "Shipping", core: false, topic: "other", learns: "what shipped, what’s late and what it cost", question: "How do you ship?", value: "Late and lost packages get flagged before the customer asks.", ready: "Your shipments are in reach.",
    tools: [{ name: "ShipStation" }, { name: "Shippo" }, { name: "Pirate Ship" }] }),
  part({ id: "team", covers: "where the team chats, tracks work and keeps its code", area: "Team and work", core: false, topic: "other", learns: "who’s doing what", question: "Where does your team keep its work?", value: "Your crew posts its updates where your team already looks.", ready: "Your team’s tools are in reach.",
    tools: [{ name: "GitHub", tile: "github" }, { name: "Slack" }, { name: "Notion" }, { name: "Asana" }] }),
];

/** The categories the founder skipped, as stored: only real ones, each once. */
export function readSkipped(raw: unknown): CategoryId[] {
  return Array.isArray(raw) ? CATEGORY_IDS.filter((c) => raw.includes(c)) : [];
}

/**
 * What the founder chose for a part they can't connect today (card 183): Avery guides them into the
 * part's starter tool after setup, or the part starts from an export of a tool that has no connection.
 * The tool's name is the founder's typed text: checked, shown, and never used to choose anything.
 * Card 195 adds two: `uses`, a tool from the part's list that doesn't connect yet (it's on our build
 * list), and `none`, the founder has no tool for the part.
 */
export type CategoryPlan = { kind: "guide" } | { kind: "export"; tool: string } | { kind: "uses"; tool: string } | { kind: "none" };
export type Plans = Partial<Record<CategoryId, CategoryPlan>>;
export function readPlans(raw: unknown): Plans {
  const r = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out: Plans = {};
  for (const c of TOOL_CATEGORIES) {
    const p = r[c.id] as { kind?: unknown; tool?: unknown } | null | undefined;
    if (!p || typeof p !== "object") continue;
    if (p.kind === "guide" && c.starter) out[c.id] = { kind: "guide" };
    if (p.kind === "export" && typeof p.tool === "string") { const n = checkServiceName(p.tool); if (!("problem" in n)) out[c.id] = { kind: "export", tool: n.name }; }
    // a listed tool that doesn't connect, or one the founder typed (card 196); never a tool that connects here
    if (p.kind === "uses" && typeof p.tool === "string") {
      const t = c.tools.find((x) => x.name === p.tool);
      if (t) { if (!t.tile) out[c.id] = { kind: "uses", tool: t.name }; }
      else { const n = checkServiceName(p.tool); if (!("problem" in n)) out[c.id] = { kind: "uses", tool: n.name }; }
    }
    if (p.kind === "none") out[c.id] = { kind: "none" };
  }
  return out;
}


/**
 * Where Connect sends the founder back to. Only "start" is a place; anything else is Connections, so it
 * can't become an open redirect. From setup (First run's Connect buttons) it comes back to /start.
 */
export const BACK_COOKIE = "op_conn_back";
export function backTarget(from: string | null | undefined, id: string): string {
  return from === "start" ? "/start" : `/connections?c=${encodeURIComponent(id)}`;
}
