// MCP connections (docs/company-mode.md, slice 6). Pure: no database, no network, so
// `npm run check:mcp` can test it.
//
// Our runner calls an MCP server itself (never the model provider's server-side connector), so
// every call passes our gate: the agent's saved tools, the run log, the budget, untrusted labels.
// What we may call on each server is written here, tool by tool: read tools only. A tool the
// server adds later does nothing until it is named here in a pull request. A server's write tools
// are never called; a write would become a gateway action type that starts at Draft.

import { base64url, sha256 } from "./sha256";
import { SHOPIFY_TOOLS } from "@/core/shopify-queries";
import { STRIPE_DRAFT_TOOL, STRIPE_READ_TOOLS } from "@/core/stripe-rules";
import { QBO_CATEGORIZE, QBO_CATEGORIZE_TOOL, QBO_READ_TOOLS, QBO_SCOPE } from "@/core/quickbooks-rules";
import { GITHUB_API, GITHUB_SCOPES, GITHUB_TOOLS } from "@/core/github-rules";
import { IG_API, IG_READ_PERMS, IG_TOOLS } from "@/core/instagram-rules";
import { TT_API, TT_READ_SCOPES, TT_TOOLS } from "@/core/tiktok-rules";
import { SQUARE_DRAFT_TOOL, SQUARE_HOST, SQUARE_INVOICE, SQUARE_READ_TOOLS, SQUARE_SCOPES } from "@/core/square-rules";
import { SHOPIFY_COPY, SHOPIFY_COPY_TOOL, SHOPIFY_DISCOUNT, SHOPIFY_DISCOUNT_TOOL, SHOPIFY_REFUND, SHOPIFY_REFUND_TOOL, SHOPIFY_SHIP, SHOPIFY_SHIP_TOOL, SHOPIFY_STOCK, SHOPIFY_STOCK_TOOL, SHOPIFY_TAGS, SHOPIFY_TAGS_TOOL, SHOPIFY_WRITE_SCOPES } from "@/core/shopify-actions";

/**
 * A server's profile (docs/mcp-everywhere.md, slice 3). It ships with the app and only a pull
 * request changes it: a business connects its own account, never edits what may be called.
 */
export interface McpServer {
  id: string;
  name: string;
  /**
   * How it is signed in. "oauth": the server's own sign-in page (Connect). "token": a key pasted
   * once on Connections, for a server we run ourselves in the app (integrations/mcp.ts LOCAL), used
   * where the service's hosted server would reach more than the profile needs. "google": a server we
   * run ourselves, signed in on Google's own page (Connect) with the business's own Google OAuth client
   * (GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET), asking for the profile's one scope only. "meta": a server
   * we run ourselves, signed in on Facebook's own page (Connect) with OPERATOR's Meta app (META_APP_ID
   * and META_APP_SECRET), asking for the profile's permissions only. "intuit": a server we run ourselves,
   * signed in on Intuit's own page with the app's Intuit OAuth client (QUICKBOOKS_CLIENT_ID and
   * QUICKBOOKS_CLIENT_SECRET), for QuickBooks Online. "square": a server we run ourselves, signed in on
   * Square's own page with the app's Square application (SQUARE_CLIENT_ID and SQUARE_CLIENT_SECRET).
   * "github": a server we run ourselves on the business's install of OPERATOR's GitHub App. Connect signs a
   * person in once, only to list the installs they can reach; no person's token is kept. Each call mints a
   * read-only installation token (GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY). "instagram": a server we run ourselves,
   * signed in on Instagram's own page (Business Login for Instagram) with the Instagram product of OPERATOR's Meta app
   * (INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET). "tiktok": a server we run ourselves, signed in on TikTok's own page
   * (Login Kit) with OPERATOR's TikTok developer app (TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET).
   */
  auth: "oauth" | "token" | "google" | "meta" | "intuit" | "square" | "github" | "instagram" | "tiktok";
  /** The server's address (for a token server, the API our own server calls), with read-only switches on where it has them. */
  url: string;
  /** The only tools code may call on it, by the server's own names. Read tools only. */
  readTools: readonly string[];
  /**
   * Report tools: writes into the business's own workspace (a page or row the owner reads), made by code after a
   * run, like an email to the owner. A model never calls one. Only a server we run ourselves has them.
   */
  reportTools: readonly string[];
  /** The sign-in scopes asked for: only what the read tools need, never the server's whole list. For a token server, what the key reaches, in words. */
  scopes: readonly string[];
  /**
   * Write tools, each with the gateway action type it becomes (starting at Draft). Code never calls
   * one directly: only core/gateway may, after an approver approves. Empty until a slice builds one.
   */
  writeTools: readonly { tool: string; actionType: string }[];
  /** Who should sign in, shown next to Connect. */
  signInHint: string;
  /** The sign-in's one job, in a line (connections at a glance slice 3, at most 90 characters). */
  job: string;
  /** What its scopes reach, in plain words (at most 60 characters). */
  scopeWords: string;
  /** Where the service offers nothing narrower: what the sign-in could do and how our server limits it (CLAUDE.md). */
  limitNote?: string;
}

export const MCP_SERVERS = {
  klaviyo: {
    id: "klaviyo",
    name: "Klaviyo",
    job: "Agents read lists, campaign and flow results with it.",
    scopeWords: "read lists, metrics, campaigns and flows",
    auth: "oauth",
    // read-only=true turns off every tool that can change the account; no profile reviews or other
    // user-written content (Klaviyo's MCP docs, 2026).
    url: "https://mcp.klaviyo.com/mcp?read-only=true&disable-tools-with-user-generated-content=true",
    // get_flows (card 284, the setup check): each flow's name, status and trigger, asked for by fixed fields only
    readTools: ["get_lists", "get_list", "get_metrics", "get_campaign_report", "get_flow_report", "get_flows"],
    // Klaviyo's read scopes for those tools (lists, metrics, campaign and flow reports, flows).
    scopes: ["accounts:read", "lists:read", "metrics:read", "campaigns:read", "flows:read"],
    reportTools: [],
    writeTools: [],
    signInHint: "Sign in as an Owner, Admin or Manager.",
  },
  mercury: {
    id: "mercury",
    name: "Mercury",
    job: "Agents read accounts and transactions with it. It can’t move money.",
    scopeWords: "read only",
    // Mercury's hosted server (OAuth, dynamic client registration). Each write tool needs its own
    // scope, so this sign-in asks for `read` only: its token can't use a write tool even if code tried
    // (Mercury's MCP docs, 2026). Writes get a second, gateway-only sign-in in slice 5b.
    auth: "oauth",
    url: "https://mcp.mercury.com/mcp",
    readTools: ["getAccounts", "listTransactions", "listCategories", "getTransactionById", "getOrganization"],
    reportTools: [],
    scopes: ["read", "offline_access"],
    writeTools: [],
    signInHint: "Sign in as an admin of the business’s Mercury org, and pick the business (not a personal or household account) on Mercury’s page.",
  },
  mercury_write: {
    id: "mercury_write",
    name: "Mercury writes",
    job: "Only the approval card uses it, to set a charge’s category and memo.",
    scopeWords: "change category and memo, nothing else",
    // A second sign-in to the same server, held only by the gateway (slice 5b). It asks for
    // transactions:update alone: a charge's category and memo, after an approver approves. No payment,
    // transfer, receipt, budget or reimbursement scope, so its token can't use those tools.
    // Receipt files are mercury_files below: Mercury's MCP can't attach a file to a chosen charge.
    auth: "oauth",
    url: "https://mcp.mercury.com/mcp",
    readTools: [],
    reportTools: [],
    scopes: ["transactions:update", "offline_access"],
    writeTools: [{ tool: "updateTransaction", actionType: "mercury.annotate_transaction" }],
    signInHint: "Sign in to the business’s Mercury org again. This sign-in asks only to change a charge’s category and memo, and only the gateway uses it, after you approve.",
  },
  mercury_files: {
    id: "mercury_files",
    name: "Mercury receipt files",
    job: "Only the approval card uses it, to attach a receipt to a charge.",
    scopeWords: "attach a file to a charge",
    // Our own small server (integrations/mercury-files-server.ts) for the one write Mercury's MCP
    // can't do: attach a file to the charge an approver approved. Its key is a Mercury Custom token with
    // transaction write scope, pasted on Connections into the vault; only the gateway uses it.
    auth: "token",
    url: "https://api.mercury.com/api/v1",
    readTools: [],
    reportTools: [],
    scopes: ["a Mercury Custom token with transaction write scope, used only to attach a file to a charge"],
    writeTools: [{ tool: "mercury_attach_receipt", actionType: "mercury.annotate_transaction" }],
    signInHint: "Paste the Custom token you made for receipts (secret-token:mercury_…). Only the gateway uses it, after you approve.",
  },
  klaviyo_drafts: {
    id: "klaviyo_drafts",
    name: "Klaviyo campaign drafts",
    job: "Only the approval card uses it, to make a draft campaign you send.",
    scopeWords: "draft campaigns; it never sends",
    // Our own small server (integrations/klaviyo-drafts-server.ts, card 159b): Klaviyo's hosted server
    // stays read-only for agents. Its key is a Klaviyo private key with campaigns:write, templates:write
    // and lists:read (refused when it can also read profiles, flows or metrics), pasted on Connections
    // into the vault; only the gateway uses it, after you approve. It makes a draft and never sends:
    // the server has no send, schedule or delete code, so you send every campaign from Klaviyo.
    auth: "token",
    url: "https://a.klaviyo.com/api",
    readTools: [],
    reportTools: [],
    scopes: ["a Klaviyo private key with campaigns:write, templates:write and lists:read only, used only to make a draft campaign"],
    writeTools: [{ tool: "klaviyo_create_draft", actionType: "klaviyo.campaign_draft" }],
    signInHint: "In Klaviyo: Settings, API keys, Create Private API Key, name it Campaign drafts, pick Custom Key, then Campaigns Full Access, Templates Full Access and Lists Read Access, nothing else. Paste it here (pk_…). Only the gateway uses it, after you approve; you send from Klaviyo.",
  },
  notion: {
    id: "notion",
    name: "Notion",
    job: "Agents read shared pages, and code writes reports there after a run.",
    scopeWords: "only pages shared with it",
    // Our own server over Notion's REST API with the agents' internal integration key. Notion's hosted
    // MCP server signs in as a person and reaches their whole workspace with write tools on; this
    // key reaches only the pages shared with the integration (slice 4, the owner's choice 2026-11-16).
    auth: "token",
    url: "https://api.notion.com/v1",
    readTools: ["notion_page_text", "notion_row_on"],
    reportTools: ["notion_create_page", "notion_create_row", "notion_update_row", "notion_archive_row"],
    scopes: ["only the pages and databases shared with the integration"],
    writeTools: [],
    signInHint: "Paste the Internal Integration Secret of the agents’ Notion integration.",
  },
  shopify: {
    id: "shopify",
    name: "Shopify",
    job: "Agents read the store with it; approved changes go through it too.",
    scopeWords: "reads, plus the write scopes you gave",
    limitNote: "Shopify’s write_products also covers prices and deletes. OPERATOR’s server never sends either.",
    // Our own server (integrations/shopify-server.ts) over the Admin GraphQL API with the business's own
    // custom app. Shopify's own MCP servers are for storefronts and app building, not an Admin view of
    // one store (slice 7). Each read tool runs one fixed query (core/shopify-rules.ts) and can't change
    // anything; each write tool runs one fixed mutation (core/shopify-actions.ts), called only by the
    // gateway after an approver approves. No tool takes GraphQL. The key may carry read scopes and only
    // the write scopes named below; a key with any other write scope is refused.
    auth: "token",
    url: "https://shopify.dev/docs/api/admin-graphql",
    readTools: SHOPIFY_TOOLS,
    reportTools: [],
    scopes: ["the app’s read scopes", ...SHOPIFY_WRITE_SCOPES],
    writeTools: [{ tool: SHOPIFY_TAGS_TOOL, actionType: SHOPIFY_TAGS }, { tool: SHOPIFY_STOCK_TOOL, actionType: SHOPIFY_STOCK }, { tool: SHOPIFY_COPY_TOOL, actionType: SHOPIFY_COPY }, { tool: SHOPIFY_SHIP_TOOL, actionType: SHOPIFY_SHIP }, { tool: SHOPIFY_DISCOUNT_TOOL, actionType: SHOPIFY_DISCOUNT }, { tool: SHOPIFY_REFUND_TOOL, actionType: SHOPIFY_REFUND }],
    signInHint: "Paste your Dev Dashboard app’s Client ID and Secret with the store’s address (an older app’s shpat_ token works in the Secret box on its own). Give it read scopes, plus write_orders and write_customers if agents may tag orders and customers (write_orders also lets agents refund an order, always after you approve and inside your refund caps), write_inventory if they may set stock (always after you approve), write_products if they may rewrite product descriptions and SEO text, and write_merchant_managed_fulfillment_orders if they may mark orders shipped (Shopify then emails the customer its shipping confirmation), and write_discounts and read_discounts if they may create discount codes (always after you approve, inside the caps on Settings). Shopify’s write_products also covers prices and deletes; OPERATOR’s server never sends either. Any other write scope is refused.",
  },
  gmail_read: {
    id: "gmail_read",
    name: "Gmail (read only)",
    job: "Job steps search and read mail with it. It can’t change anything in Gmail.",
    scopeWords: "read mail, nothing else",
    // Our own server (integrations/gmail-server.ts) over Gmail's API. Google's Gmail MCP server is a
    // preview program with no self-registration and no attachment download, which Quinn needs for
    // receipt files (slice 6). This sign-in is granted gmail.readonly alone: it can search and read,
    // and Google refuses it anything that drafts, sends, labels or deletes.
    auth: "google",
    url: "https://gmail.googleapis.com/gmail/v1",
    readTools: ["gmail_search", "gmail_message", "gmail_attachment"],
    reportTools: [],
    scopes: ["https://www.googleapis.com/auth/gmail.readonly"],
    writeTools: [],
    signInHint: "Sign in as the business mailbox your bills, receipts and customer mail come to, and leave the one box Google shows ticked.",
  },
  gmail: {
    id: "gmail",
    name: "Gmail drafts and sends",
    job: "Only the gateway uses it: a draft or an email you said yes to, or set to Allow.",
    scopeWords: "drafts and sends; never reads, labels or deletes",
    // A second Google sign-in, held only by the gateway: gmail.compose, which Google grants for drafts
    // and sending together. Two tools, each only after an approval or the owner's Allow: a plain draft
    // to the address on a lead's row, and (decided 2026-12-05) the same email sent, under the email
    // floor (suppressions, a stop reply, daily caps, a stop line code adds). It can't read mail.
    auth: "google",
    url: "https://gmail.googleapis.com/gmail/v1",
    readTools: [],
    reportTools: [],
    scopes: ["https://www.googleapis.com/auth/gmail.compose"],
    writeTools: [{ tool: "gmail_create_draft", actionType: "gmail.create_draft" }, { tool: "gmail_send", actionType: "gmail.send" }],
    signInHint: "Sign in as the same business mailbox. Only the gateway uses this sign-in, to put an email you approved in Drafts or send one you said yes to.",
    limitNote: "Google’s gmail.compose covers drafts and sending; OPERATOR sends only to a lead’s own address, under your email caps.",
  },
  ga4: {
    id: "ga4",
    name: "Google Analytics",
    job: "Agents read one Analytics property with it.",
    scopeWords: "read only",
    // Our own server (integrations/ga4-server.ts) over Google Analytics' Data and Admin APIs (card 152b).
    // Google's own Analytics MCP server runs on a person's machine with their own credentials, so it
    // can't be a business's connection. This sign-in is granted analytics.readonly alone: Google refuses
    // it any change to the account. Each tool runs one fixed report on the property the owner picked.
    auth: "google",
    url: "https://analyticsdata.googleapis.com/v1beta",
    readTools: ["ga4_properties", "ga4_overview", "ga4_top_pages", "ga4_channels", "ga4_setup"],
    reportTools: [],
    scopes: ["https://www.googleapis.com/auth/analytics.readonly"],
    writeTools: [],
    signInHint: "Sign in with a Google account that can see the business’s Google Analytics, and leave the one box Google shows ticked.",
  },
  mailchimp: {
    id: "mailchimp",
    name: "Mailchimp",
    job: "Agents read audience counts and campaign reports with it.",
    scopeWords: "whole account; OPERATOR only reads",
    limitNote: "Mailchimp keys reach the whole account. OPERATOR’s server only reads.",
    // Our own server (integrations/mailchimp-server.ts) over Mailchimp's Marketing API (card 252).
    // Mailchimp's hosted MCP server isn't documented for other apps, and Mailchimp has no narrower key:
    // every key reaches the whole account. So our server is the limit: these three reads, asking
    // Mailchimp for counts, names and settings only, never a member or an email address.
    auth: "token",
    url: "https://mailchimp.com/developer/marketing/api/",
    readTools: ["mailchimp_audiences", "mailchimp_campaigns", "mailchimp_setup"],
    reportTools: [],
    scopes: ["a Mailchimp API key (Mailchimp keys can't be narrowed; our server only reads audience counts, campaign reports and automation settings)"],
    writeTools: [],
    signInHint: "In Mailchimp: your profile picture, Profile, Extras, API keys, Create A Key, name it OPERATOR agents, Generate Key, then copy it (it ends in -us and a number) and paste it here.",
  },
  mailchimp_drafts: {
    id: "mailchimp_drafts",
    name: "Mailchimp campaign drafts",
    job: "Only the approval card uses it, to make a draft campaign you send.",
    scopeWords: "draft campaigns; it never sends",
    limitNote: "Mailchimp keys reach the whole account. OPERATOR’s server only makes drafts.",
    // A second key, held only by the gateway: one tool, a draft campaign to one of the business's own
    // audiences after an approver approves. Our server has no send, schedule or delete code, so the
    // owner sends every campaign from Mailchimp.
    auth: "token",
    url: "https://mailchimp.com/developer/marketing/api/",
    readTools: [],
    reportTools: [],
    scopes: ["a second Mailchimp API key, used only to make a draft campaign you approved"],
    writeTools: [{ tool: "mailchimp_create_draft", actionType: "mailchimp.campaign_draft" }],
    signInHint: "Make a second key the same way (name it OPERATOR drafts) and paste it here. Only the gateway uses it, after you approve; you send from Mailchimp.",
  },
  woo: {
    id: "woo",
    name: "WooCommerce",
    job: "Agents read orders and products with it.",
    scopeWords: "Read key; a Read/Write key is refused",
    // Our own server (integrations/woo-server.ts) over the store's REST API (card 254). WooCommerce's MCP
    // adapter is a per-store plugin in preview with no read-only mode. This key is a WooCommerce Read
    // key (a Read/Write key is refused when pasted); the server asks the store for no customer name,
    // email, phone or address. The store address must be a public https host, checked before every request.
    auth: "token",
    url: "https://woocommerce.github.io/woocommerce-rest-api-docs/",
    readTools: ["woo_orders", "woo_low_stock"],
    reportTools: [],
    scopes: ["a WooCommerce REST key with Read permission (a Read/Write key is refused)"],
    writeTools: [],
    signInHint: "In WordPress: WooCommerce, Settings, Advanced, REST API, Add key. Name it OPERATOR agents, pick your user, set Permissions to Read, tap Generate API key. Paste your store’s address, the Consumer key and the Consumer secret here, separated by spaces.",
  },
  woo_notes: {
    id: "woo_notes",
    name: "WooCommerce order notes",
    job: "Only the approval card uses it, to add a private order note.",
    scopeWords: "private order notes only",
    // A second key, held only by the gateway: a Read/Write key (a Read key is refused), used for one tool,
    // a private note on an order after an approver approves. Our server has no other write.
    auth: "token",
    url: "https://woocommerce.github.io/woocommerce-rest-api-docs/",
    readTools: [],
    reportTools: [],
    scopes: ["a WooCommerce REST key with Read/Write permission, used only to add a private note you approved"],
    writeTools: [{ tool: "woo_add_order_note", actionType: "woocommerce.order_note" }],
    signInHint: "Make a second key the same way, named OPERATOR order notes, with Permissions set to Read/Write. Paste the store’s address, Consumer key and Consumer secret here. Only the gateway uses it, to add a private note you approved.",
  },
  hubspot: {
    id: "hubspot",
    name: "HubSpot",
    job: "Agents read deals, contacts and companies with it.",
    scopeWords: "read deals, contacts and companies",
    // Our own server (integrations/hubspot-server.ts) over HubSpot's CRM API (card 253). HubSpot's hosted
    // MCP server takes its scopes from its own tool list, writes included. This is a service key with
    // read scopes only (a key that can change deals is refused when pasted); the server asks HubSpot for
    // no contact list, email or phone, only deals and counts.
    auth: "token",
    url: "https://developers.hubspot.com/docs/api-reference/latest/crm/objects/deals/guide",
    readTools: ["hubspot_deals", "hubspot_contacts"],
    reportTools: [],
    scopes: ["a HubSpot service key with crm.objects.deals.read, crm.objects.contacts.read and crm.objects.companies.read only (a key that can change deals is refused)"],
    writeTools: [],
    signInHint: "In HubSpot: Development, Keys, Service keys, Create service key. Name it OPERATOR agents, add the scopes crm.objects.deals.read, crm.objects.contacts.read and crm.objects.companies.read, tap Create, then copy the key here.",
  },
  hubspot_deals: {
    id: "hubspot_deals",
    name: "HubSpot deal moves",
    job: "Only the approval card uses it, to move a deal and note why.",
    scopeWords: "read and move deals",
    // A second service key, held only by the gateway: deal read and write (a key that can't change deals
    // is refused), used for one tool, moving a deal to another stage of its own pipeline with a note,
    // after an approver approves. Our server has no other write.
    auth: "token",
    url: "https://developers.hubspot.com/docs/api-reference/latest/crm/objects/deals/guide",
    readTools: [],
    reportTools: [],
    scopes: ["a second HubSpot service key with crm.objects.deals.read and crm.objects.deals.write, used only to move a deal you approved and note why"],
    writeTools: [{ tool: "hubspot_move_deal", actionType: "hubspot.deal_stage" }],
    signInHint: "Make a second service key named OPERATOR deal moves with the scopes crm.objects.deals.read and crm.objects.deals.write, and paste it here. Only the gateway uses it, after you approve.",
  },
  apollo: {
    id: "apollo",
    name: "Apollo",
    job: "Agents find people at companies; code looks up verified work emails for new leads.",
    scopeWords: "two searches, capped email lookups; no master key",
    // Our own server (integrations/apollo-server.ts) over Apollo's REST API (decided 2026-12-17). Apollo's hosted MCP
    // server can send emails, run sequences and spend credits. This key is limited in Apollo to People API Search and
    // Search for Contacts (both free) and People Enrichment; a key that reaches any other endpoint is refused when
    // pasted. People Enrichment is a report tool: only code calls it, after a run, inside APOLLO_CAPS (1 credit each).
    auth: "token",
    url: "https://docs.apollo.io/reference/people-api-search",
    readTools: ["apollo_people", "apollo_saved_contacts"],
    reportTools: ["apollo_work_email"],
    scopes: ["an Apollo API key with only api/v1/mixed_people/api_search, api/v1/contacts/search and api/v1/people/match ticked (a master key is refused)"],
    writeTools: [],
    signInHint: "In Apollo: Settings, Integrations, API Keys, Create new key. Name it OPERATOR agents, tick only api/v1/mixed_people/api_search, api/v1/contacts/search and api/v1/people/match (leave Set as master key off), tap Create API key, then copy the key here.",
  },
  stripe: {
    id: "stripe",
    name: "Stripe",
    job: "Agents read balance, subscriptions, invoices and customers with it.",
    scopeWords: "read only; a key that can change things is refused",
    // Our own server (integrations/stripe-server.ts, card 240). Stripe's hosted MCP server has only
    // generic tools (any GET, any write, refunds included) and no read-only switch, so it can't be held
    // to named tools. A restricted key with Read on five lists, refused when it can change anything.
    // Each tool runs one fixed request (core/stripe-rules.ts); sums are made in code.
    auth: "token",
    url: "https://api.stripe.com/v1",
    readTools: STRIPE_READ_TOOLS,
    reportTools: [],
    scopes: ["a Stripe restricted key with Read on Balance, Balance transaction sources, Subscriptions, Invoices and Customers, and None on everything else (a key that can change anything is refused)"],
    writeTools: [],
    signInHint: "In Stripe: Developers, API keys, Create restricted key, name it OPERATOR read. Set Balance, Balance transaction sources, Subscriptions, Invoices and Customers to Read, leave everything else None, then Create key. Paste it here (rk_…).",
  },
  stripe_drafts: {
    id: "stripe_drafts",
    name: "Stripe invoice drafts",
    job: "Only the approval card uses it, to make a draft invoice you send.",
    scopeWords: "draft invoices; you finalize them",
    // A second restricted key, held only by the gateway (card 240): Write on Invoices and Invoice
    // items, Read on Customers, None on everything else (refunds, charges, payouts and customers
    // writes are refused when it is pasted). One tool: a draft invoice with auto_advance off. The
    // server has no finalize, send, pay, void or refund code, so the owner finalizes in Stripe.
    auth: "token",
    url: "https://api.stripe.com/v1",
    readTools: [],
    reportTools: [],
    scopes: ["a Stripe restricted key with Write on Invoices and Invoice items, Read on Customers, and None on everything else, used only to make a draft invoice"],
    writeTools: [{ tool: STRIPE_DRAFT_TOOL, actionType: "stripe.invoice_draft" }],
    signInHint: "In Stripe: Developers, API keys, Create restricted key, name it OPERATOR invoice drafts. Set Invoices to Write (and Invoice items too, if Stripe lists it on its own), Customers to Read, leave everything else None, then Create key. Paste it here (rk_…). Only the gateway uses it, after you approve; you finalize and send from Stripe.",
  },
  quickbooks: {
    id: "quickbooks",
    name: "QuickBooks Online",
    job: "Agents read the books; approved category moves go through it.",
    scopeWords: "the one accounting scope Intuit offers",
    limitNote: "Intuit’s one scope reads and writes everything. OPERATOR’s server only reads and moves an expense out of Uncategorized.",
    // Our own server (integrations/quickbooks-server.ts, card 241). Intuit's QuickBooks MCP server runs
    // on a person's machine and can create, change and delete almost anything. Intuit has one accounting
    // scope and it can read and write, so the limits are in code: each read tool runs one fixed request
    // (core/quickbooks-rules.ts) and sums are made there; the one write tool, called only by the gateway
    // after an approver approves, moves an expense line out of Uncategorized Expense and changes nothing else.
    auth: "intuit",
    url: "https://quickbooks.api.intuit.com/v3/company",
    readTools: QBO_READ_TOOLS,
    reportTools: [],
    scopes: [QBO_SCOPE],
    writeTools: [{ tool: QBO_CATEGORIZE_TOOL, actionType: QBO_CATEGORIZE }],
    signInHint: "Sign in as an admin of the business’s QuickBooks company, and pick that company on Intuit’s page.",
  },
  square: {
    id: "square",
    name: "Square",
    job: "Agents read sales and customers; approved draft invoices go through it.",
    scopeWords: "reads, plus draft invoices",
    limitNote: "Square’s invoice scope also publishes and cancels. OPERATOR’s server never sends either.",
    // Our own server (integrations/square-server.ts, card 242). Square's hosted MCP server reaches
    // everything Square's APIs offer and lets only allow-listed apps sign in. One sign-in, held to these
    // scopes exactly (checked with Square right after Connect): each read tool runs fixed requests
    // (core/square-rules.ts) and totals are made there; the one write tool, called only by the gateway
    // after an approver approves, makes a draft invoice that Square never sends. ORDERS_WRITE is there only
    // because a Square invoice must sit on an order; INVOICES_WRITE also covers publish and cancel, which
    // our server never sends.
    auth: "square",
    url: SQUARE_HOST,
    readTools: SQUARE_READ_TOOLS,
    reportTools: [],
    scopes: SQUARE_SCOPES,
    writeTools: [{ tool: SQUARE_DRAFT_TOOL, actionType: SQUARE_INVOICE }],
    signInHint: "Sign in as the owner of the business’s Square account and allow what Square lists. Invoices are only ever made as drafts; you publish them from Square.",
  },
  calendar: {
    id: "calendar",
    name: "Google Calendar",
    job: "Agents read events with it.",
    scopeWords: "read events only",
    // Our own server (integrations/calendar-server.ts) over Google Calendar's API (card 251). Google's
    // Calendar MCP server is a gated Developer Preview. This sign-in is granted calendar.events.readonly
    // alone: it reads the primary calendar's events, and the server asks Google for no attendee email,
    // description, place or link. Free slots are worked out in code (core/calendar-rules.ts).
    auth: "google",
    url: "https://www.googleapis.com/calendar/v3",
    readTools: ["calendar_events", "calendar_free"],
    reportTools: [],
    scopes: ["https://www.googleapis.com/auth/calendar.events.readonly"],
    writeTools: [],
    signInHint: "Sign in with the Google account whose calendar the business runs on, and leave the one box Google shows ticked.",
  },
  calendar_holds: {
    id: "calendar_holds",
    name: "Calendar holds",
    job: "Only the approval card uses it, to add a private hold with no guests.",
    scopeWords: "events; it emails no one",
    // A second Google sign-in, held only by the gateway: calendar.events, used for one tool, a private
    // hold with no guests on the primary calendar after an approver approves, made with
    // sendUpdates=none so it emails no one. Our server has no update, move or delete code.
    auth: "google",
    url: "https://www.googleapis.com/calendar/v3",
    readTools: [],
    reportTools: [],
    scopes: ["https://www.googleapis.com/auth/calendar.events"],
    writeTools: [{ tool: "calendar_create_hold", actionType: "calendar.hold" }],
    signInHint: "Sign in with the same Google account. Only the gateway uses this sign-in, to put a private hold you approved on the calendar; it never invites or emails anyone.",
  },
  meta: {
    id: "meta",
    name: "Meta Ads",
    job: "Agents read ad results with it, in the ad accounts you turn on.",
    scopeWords: "read ads only",
    // Our own server (integrations/meta-server.ts) over the Marketing API (card 255). Meta's hosted Ads
    // MCP server asks for ads_management on every sign-in. This sign-in asks for ads_read alone: ad
    // accounts, and spend and results per ad, with cost per result worked out in code
    // (core/meta-rules.ts). Meta grants permissions to a person and an app, not to one sign-in, so once
    // the same person connects pauses this sign-in can manage ads too; our server only reads with it.
    auth: "meta",
    url: "https://graph.facebook.com/v26.0",
    readTools: ["meta_ad_accounts", "meta_ad_results", "meta_setup"],
    reportTools: [],
    scopes: ["ads_read"],
    writeTools: [],
    signInHint: "Sign in with a Facebook account that can see the business’s ad account, and allow OPERATOR to read your ads.",
  },
  meta_pauses: {
    id: "meta_pauses",
    name: "Meta Ads pauses",
    job: "Only the approval card uses it, to pause an ad over your target.",
    scopeWords: "manage ads; OPERATOR only pauses",
    limitNote: "Meta grants permissions to a person, so this sign-in could manage ads. OPERATOR’s server only pauses one ad over your target.",
    // A second sign-in, held only by the gateway: ads_management, used for one tool, pausing one active
    // ad that is over its cost target right now, after an approver approves. Our server has no budget,
    // bid, create, resume or delete code: budget changes wait for a cap the owner sets.
    auth: "meta",
    url: "https://graph.facebook.com/v26.0",
    readTools: [],
    reportTools: [],
    scopes: ["ads_management"],
    writeTools: [{ tool: "meta_pause_ad", actionType: "meta.pause_ad" }],
    signInHint: "Sign in with the same Facebook account and allow OPERATOR to manage your ads. Only the gateway uses this sign-in, to pause an ad you approved; it can’t change a budget or start anything.",
  },
  instagram: {
    id: "instagram",
    name: "Instagram",
    job: "Agents read your posts, their numbers, new comments and messages with it.",
    scopeWords: "read posts, comments and messages",
    limitNote: "Instagram's comment and message permissions could also reply. OPERATOR’s server only reads with this sign-in.",
    // Our own server (integrations/instagram-server.ts, Instagram and TikTok slice 1) over the Instagram API with
    // Instagram Login. Reading comments and messages takes manage_comments and manage_messages, which could also reply;
    // the server has GETs only. Replies and posts come later as gateway action types on their own sign-ins.
    auth: "instagram",
    url: IG_API,
    readTools: IG_TOOLS,
    reportTools: [],
    scopes: IG_READ_PERMS,
    writeTools: [],
    signInHint: "Sign in with the business’s Instagram professional (business or creator) account and leave every box ticked.",
  },
  tiktok: {
    id: "tiktok",
    name: "TikTok",
    job: "Agents read your account’s numbers and your videos’ views and likes with it.",
    scopeWords: "read profile, its counts and public videos",
    // Our own server (integrations/tiktok-server.ts, Instagram and TikTok slice 1) over TikTok's open API with Login Kit:
    // the profile, its counts and the account's own public videos. TikTok's open API has no comments or messages for
    // businesses, so there are none here.
    auth: "tiktok",
    url: TT_API,
    readTools: TT_TOOLS,
    reportTools: [],
    scopes: TT_READ_SCOPES,
    writeTools: [],
    signInHint: "Sign in with the business’s TikTok account and tap Authorize.",
  },
  browser: {
    id: "browser",
    name: "Browser",
    job: "Agents you pick open and read web pages, and send a form only after you approve it.",
    scopeWords: "looks; a form goes only after your approval",
    // Our own server (integrations/browser-server.ts, docs/browser.md, agents browse the web slice 1). It
    // drives a hosted Browserbase browser for one run at a time with the business's own key. Every request the
    // page makes is checked first (core/browser-rules.ts requestAllowed): only plain reads to public hosts
    // leave, so no form, sign-in, purchase or post is ever sent while an agent looks. `browser_record` only reads a
    // filled form off the page. The one write tool, `browser_submit` (slice 3), is gateway action browser.submit: called
    // only by core/gateway after approval, it fills the approved form again in a fresh browser, checks every label,
    // and lets exactly one request out to the site when it presses the button.
    auth: "token",
    url: "https://api.browserbase.com/v1",
    readTools: ["browser_open", "browser_act", "browser_record", "browser_close"],
    reportTools: [],
    scopes: ["a Browserbase API key (it starts browsers in your Browserbase project; agents only look, and a form goes only after your approval)"],
    writeTools: [{ tool: "browser_submit", actionType: "browser.submit" }],
    signInHint: "In Browserbase: Settings, API Keys, copy your API key. Paste it here (bb_live_…). Browser time is billed by Browserbase to your account.",
  },
  github: {
    id: "github",
    name: "GitHub",
    job: "Agents read the repos you turn on. OPERATOR keeps no one’s token.",
    scopeWords: "read only, repos you pick",
    // Our own server (integrations/github-server.ts, engineering isolation slice 1). GitHub's hosted MCP
    // server signs in as a person with everything that person can do. This runs on the business's install
    // of OPERATOR's GitHub App, set to read only: each call mints a one-hour token narrowed to these
    // permissions and to the repos the owner turned on, and GitHub's list of what the token may do is checked
    // (core/github-rules.ts). There is no write tool and no gateway action type: OPERATOR never pushes,
    // opens or merges anything in GitHub.
    auth: "github",
    url: GITHUB_API,
    readTools: GITHUB_TOOLS,
    reportTools: [],
    scopes: GITHUB_SCOPES,
    writeTools: [],
    signInHint: "Opens GitHub to install the OPERATOR app. Choose “Only select repositories” and pick the repos agents should read; you turn each on here after.",
  },
} as const satisfies Record<string, McpServer>;
export type McpId = keyof typeof MCP_SERVERS;
export const MCP_IDS = Object.keys(MCP_SERVERS) as McpId[];
export const isMcpId = (s: string): s is McpId => s in MCP_SERVERS;

/** Code calls only the tools named for that server. */
export function mayCall(id: string, tool: string): boolean {
  return isMcpId(id) && (MCP_SERVERS[id].readTools as readonly string[]).includes(tool);
}

/** A server's write tools: only core/gateway calls one, after an approver approves (integrations/mcp.ts callWriteTool). */
export function mayWrite(id: string, tool: string): boolean {
  return isMcpId(id) && (MCP_SERVERS[id].writeTools as readonly { tool: string }[]).some((w) => w.tool === tool);
}

/** Every tool the tool check watches on a server: its read tools and its write tools. */
export const checkedTools = (id: McpId): string[] => [...MCP_SERVERS[id].readTools, ...(MCP_SERVERS[id].writeTools as readonly { tool: string }[]).map((w) => w.tool)];

/** Report tools: code-delivered writes into the business's own workspace, only on a server we run. */
export function mayReport(id: string, tool: string): boolean {
  return isMcpId(id) && MCP_SERVERS[id].auth === "token" && (MCP_SERVERS[id].reportTools as readonly string[]).includes(tool);
}

/** Hosted servers, signed in on their own page (Connect) with dynamic client registration. */
export const isHosted = (id: McpId) => MCP_SERVERS[id].auth === "oauth";
/** Servers we run ourselves, signed in on Google's page with our own OAuth client. */
export const isGoogle = (id: McpId) => MCP_SERVERS[id].auth === "google";
/** Servers we run ourselves, signed in on the service's own page with the app's own OAuth client or app: Google, Meta, Intuit, Square, Instagram and TikTok. */
export const isAppSignIn = (id: McpId) => ["google", "meta", "intuit", "square", "instagram", "tiktok"].includes(MCP_SERVERS[id].auth);
export const isMeta = (id: McpId) => MCP_SERVERS[id].auth === "meta";
/** Our own GitHub server, on the business's install of OPERATOR's GitHub App: no person's token is kept. */
export const isGitHubApp = (id: McpId) => MCP_SERVERS[id].auth === "github";
/** Signed in with a Connect button (hosted or Google), not a pasted key. */
export const usesConnect = (id: McpId) => MCP_SERVERS[id].auth !== "token";

/** Google's fixed sign-in addresses (no discovery, no self-registration: our own OAuth client). */
/** Facebook Login with OPERATOR's Meta app, on the one Graph API version our Meta server pins. No revoke address: a sign-in is removed in Facebook's own settings. */
export const META_AUTH: AuthServer = {
  authorization_endpoint: "https://www.facebook.com/v26.0/dialog/oauth",
  token_endpoint: "https://graph.facebook.com/v26.0/oauth/access_token",
};

export const GOOGLE_AUTH: AuthServer = {
  authorization_endpoint: "https://accounts.google.com/o/oauth2/v2/auth",
  token_endpoint: "https://oauth2.googleapis.com/token",
  revocation_endpoint: "https://oauth2.googleapis.com/revoke",
};

/**
 * Intuit's fixed sign-in addresses, from its OpenID discovery document (developer.api.intuit.com/.well-known/openid_configuration):
 * no self-registration, our own OAuth client. The token reply carries no scope list; the company comes back as realmId.
 */
export const INTUIT_AUTH: AuthServer = {
  authorization_endpoint: "https://appcenter.intuit.com/connect/oauth2",
  token_endpoint: "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer",
  revocation_endpoint: "https://developer.api.intuit.com/v2/oauth2/tokens/revoke",
};

/** The scopes a token reply says were granted, or null when it doesn't say. */
export function grantedScopes(j: unknown): string[] | null {
  const s = obj(j).scope;
  return typeof s === "string" ? s.split(/\s+/).filter(Boolean) : null;
}

/**
 * Why a sign-in's granted scopes aren't the profile's, or null when they match. Google lets the
 * person untick a box, and an OAuth client can carry older grants, so both ways are refused: a
 * missing scope (the tools wouldn't work) and an extra one (more reach than the profile needs).
 */
export function scopeProblem(granted: readonly string[] | null, wanted: readonly string[]): string | null {
  if (!granted) return "the sign-in didn't say what it was granted";
  const extra = granted.filter((g) => !wanted.includes(g));
  const missing = wanted.filter((w) => !granted.includes(w));
  if (missing.length) return `the sign-in wasn't granted ${missing.join(", ")} (leave the box ticked on Google's page)`;
  if (extra.length) return `the sign-in was granted more than it needs (${extra.join(", ")})`;
  return null;
}

export const MCP_PROTOCOL = "2025-06-18";

// ---- JSON-RPC over Streamable HTTP: a reply is plain JSON or a short event stream.

export type RpcReply = { result: unknown } | { error: string };

/** The reply to request `id`, from a JSON body or an event stream's data lines. */
export function parseRpc(contentType: string | null, body: string, id: number): RpcReply {
  const msgs: unknown[] = [];
  if ((contentType ?? "").includes("text/event-stream")) {
    for (const ev of body.split(/\r?\n\r?\n/)) {
      const data = ev.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
      if (!data) continue;
      try { msgs.push(JSON.parse(data)); } catch { /* not JSON: skip */ }
    }
  } else {
    try { const j = JSON.parse(body); msgs.push(...(Array.isArray(j) ? j : [j])); } catch { return { error: `the server sent something that isn't JSON: ${body.slice(0, 120)}` }; }
  }
  const m = msgs.find((x) => !!x && typeof x === "object" && (x as { id?: unknown }).id === id) as { result?: unknown; error?: { message?: string } } | undefined;
  if (!m) return { error: "the server didn't answer the request" };
  if (m.error) return { error: String(m.error.message ?? "error").slice(0, 300) };
  return { result: m.result };
}

/**
 * What a tools/call gave back, as data: structuredContent when the server sends it, else the JSON
 * in its first text block, else the text. A single `result` wrapper is taken off.
 */
export function toolPayload(result: unknown): { data: unknown } | { error: string } {
  const r = (result ?? {}) as { isError?: boolean; structuredContent?: unknown; content?: { type: string; text?: string }[] };
  const text = (r.content ?? []).filter((c) => c.type === "text" && typeof c.text === "string").map((c) => c.text!).join("\n");
  if (r.isError) return { error: text.slice(0, 300) || "the tool failed" };
  let data: unknown = r.structuredContent;
  if (data === undefined) { try { data = JSON.parse(text); } catch { data = text; } }
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const keys = Object.keys(data);
    if (keys.length === 1 && keys[0] === "result") data = (data as { result: unknown }).result;
  }
  return { data };
}

// ---- Reading Klaviyo's replies. Every number is taken from the raw reply and added up here.

type Json = Record<string, unknown>;
const obj = (x: unknown): Json => (x && typeof x === "object" && !Array.isArray(x) ? (x as Json) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const num = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) ? x : 0);
const str = (x: unknown, max = 160): string => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Rows of a JSON:API list reply (lists, metrics): id and name. */
export function namedRows(payload: unknown): { id: string; name: string }[] {
  return arr(obj(payload).data).map((d) => ({ id: str(obj(d).id, 40), name: str(obj(obj(d).attributes).name) })).filter((r) => r.id);
}

export const FLOW_STATUSES = ["live", "draft", "manual"] as const;
export interface FlowRow { id: string; name: string; status: string; trigger: string; archived: boolean }
/** Each flow's name, status and trigger from get_flows (fields_flow only). Names are the business's own words: untrusted. */
export function flowRows(payload: unknown): FlowRow[] {
  return arr(obj(payload).data).map((d) => {
    const a = obj(obj(d).attributes);
    return { id: str(obj(d).id, 40), name: str(a.name, 80), status: str(a.status, 20).toLowerCase(), trigger: str(a.trigger_type, 30), archived: a.archived === true };
  }).filter((r) => r.id);
}

/** The cursor for the next page, from links.next (`page[cursor]=…`), or null. */
export function nextCursor(payload: unknown): string | null {
  const next = obj(obj(payload).links).next;
  if (typeof next !== "string" || !next) return null;
  try { return new URL(next).searchParams.get("page[cursor]"); } catch { return null; }
}

/** A list's name and profile count from get_list with profile_count. */
export function listSize(payload: unknown): { id: string; name: string; profiles: number } | null {
  const d = obj(obj(payload).data);
  const a = obj(d.attributes);
  if (!str(d.id) || typeof a.profile_count !== "number" || !Number.isFinite(a.profile_count)) return null;
  return { id: str(d.id, 40), name: str(a.name), profiles: a.profile_count };
}

export const REPORT_PERIODS = ["last_7_days", "last_30_days", "last_90_days", "last_365_days"] as const;
export const REPORT_STATS = ["recipients", "delivered", "opens_unique", "clicks_unique", "conversions", "unsubscribes"] as const;
export interface ReportRow { id: string; name: string; channel: string; sent: string; recipients: number; delivered: number; opens: number; clicks: number; orders: number; revenue: number; unsubscribes: number }

/** One row per campaign or flow message, with the counts it reported. Names are the business's own words, still shown as data. */
export function reportRows(payload: unknown, kind: "campaign" | "flow"): ReportRow[] {
  return arr(obj(obj(obj(payload).data).attributes).results).map((x) => {
    const r = obj(x), s = obj(r.statistics), g = obj(r.groupings);
    const det = obj(obj(kind === "campaign" ? r.campaign_details : r.flow_details).attributes);
    return {
      id: str(g[`${kind}_id`], 80),
      name: str(det.name) || str(g.flow_name) || str(g.campaign_message_name) || str(g[`${kind}_id`], 40),
      channel: str(g.send_channel, 30),
      sent: str(det.send_time, 40),
      recipients: num(s.recipients), delivered: num(s.delivered), opens: num(s.opens_unique), clicks: num(s.clicks_unique),
      orders: num(s.conversions), revenue: num(s.conversion_value), unsubscribes: num(s.unsubscribes),
    };
  });
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const rate = (a: number, b: number) => (b > 0 ? r2((a / b) * 100) : 0);

/** Totals and rates over the rows, worked out here (rates in percent of delivered). */
export function reportTotals(rows: readonly ReportRow[]): Record<string, number> {
  const sum = (k: keyof ReportRow) => rows.reduce((t, r) => t + (r[k] as number), 0);
  const delivered = sum("delivered");
  return {
    messages: rows.length, recipients: sum("recipients"), delivered,
    opens: sum("opens"), clicks: sum("clicks"), orders: sum("orders"), revenue_usd: r2(sum("revenue")), unsubscribes: sum("unsubscribes"),
    open_rate_pct: rate(sum("opens"), delivered), click_rate_pct: rate(sum("clicks"), delivered), unsubscribe_rate_pct: rate(sum("unsubscribes"), delivered),
  };
}

// ---- Signing in (OAuth 2.1 with PKCE and dynamic client registration, as MCP's auth spec says).

/** Where to look for the server's sign-in details: the protected-resource document first, then the server's own origin. */
export function discoveryUrls(serverUrl: string): { resource: string[]; authServer: (issuer: string) => string[] } {
  const u = new URL(serverUrl);
  const path = u.pathname.replace(/\/+$/, "");
  return {
    resource: [`${u.origin}/.well-known/oauth-protected-resource${path}`, `${u.origin}/.well-known/oauth-protected-resource`],
    authServer: (issuer: string) => {
      const i = new URL(issuer);
      const p = i.pathname.replace(/\/+$/, "");
      return p
        ? [`${i.origin}/.well-known/oauth-authorization-server${p}`, `${i.origin}/.well-known/openid-configuration${p}`, `${i.origin}${p}/.well-known/openid-configuration`]
        : [`${i.origin}/.well-known/oauth-authorization-server`, `${i.origin}/.well-known/openid-configuration`];
    },
  };
}

/** The server address without its query (what a token is for, RFC 8707). */
export const resourceOf = (serverUrl: string) => { const u = new URL(serverUrl); return `${u.origin}${u.pathname}`; };

export interface AuthServer { authorization_endpoint: string; token_endpoint: string; registration_endpoint?: string; revocation_endpoint?: string; scopes_supported?: string[] }

/** The sign-in details, checked: every endpoint https. */
export function readAuthServer(j: unknown): AuthServer | null {
  const o = obj(j);
  const https = (x: unknown) => typeof x === "string" && /^https:\/\//.test(x);
  if (!https(o.authorization_endpoint) || !https(o.token_endpoint)) return null;
  if (o.registration_endpoint !== undefined && !https(o.registration_endpoint)) return null;
  return {
    authorization_endpoint: o.authorization_endpoint as string, token_endpoint: o.token_endpoint as string,
    registration_endpoint: o.registration_endpoint as string | undefined,
    // a revoke address that isn't https is ignored, not trusted
    revocation_endpoint: https(o.revocation_endpoint) ? (o.revocation_endpoint as string) : undefined,
    scopes_supported: Array.isArray(o.scopes_supported) ? (o.scopes_supported as unknown[]).filter((s): s is string => typeof s === "string") : undefined,
  };
}

/** The address the owner's browser goes to, to say yes on the server's own sign-in page. */
export function authorizeUrl(a: AuthServer, o: { clientId: string; redirectUri: string; challenge: string; state: string; resource?: string; scope?: string; extra?: Record<string, string> }): string {
  const u = new URL(a.authorization_endpoint);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", o.clientId);
  u.searchParams.set("redirect_uri", o.redirectUri);
  u.searchParams.set("code_challenge", o.challenge);
  u.searchParams.set("code_challenge_method", "S256");
  u.searchParams.set("state", o.state);
  if (o.resource) u.searchParams.set("resource", o.resource);
  if (o.scope) u.searchParams.set("scope", o.scope);
  for (const [k, v] of Object.entries(o.extra ?? {})) u.searchParams.set(k, v);
  return u.toString();
}

export interface Tokens { accessToken: string; refreshToken: string | null; expiresAt: number | null }

/** A token reply, checked. `now` in ms. */
export function readTokens(j: unknown, now: number, keepRefresh: string | null = null): Tokens | null {
  const o = obj(j);
  if (typeof o.access_token !== "string" || !o.access_token) return null;
  const exp = typeof o.expires_in === "number" && o.expires_in > 0 ? now + o.expires_in * 1000 : null;
  return { accessToken: o.access_token, refreshToken: typeof o.refresh_token === "string" && o.refresh_token ? o.refresh_token : keepRefresh, expiresAt: exp };
}

/** Refresh a minute early. */
export const needsRefresh = (t: Tokens, now: number) => t.expiresAt != null && t.expiresAt - now < 60_000;

// ---- The tool check (slice 3): a server's tools must still be the ones code was written against.

/** A tool as the server lists it: its name and what inputs it takes. */
export interface ListedTool { name: string; inputSchema: unknown }

const canon = (x: unknown): unknown => Array.isArray(x) ? x.map(canon) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x as object).sort().map((k) => [k, canon((x as Record<string, unknown>)[k])])) : x;

/** A short fingerprint of a tool's inputs (key order doesn't matter; descriptions do, kept simple on purpose). */
export function toolFingerprint(t: ListedTool): string {
  return base64url(sha256(JSON.stringify(canon(t.inputSchema ?? null)))).slice(0, 16);
}

/** The tools in one tools/list reply, and the cursor for the next page. */
export function listedTools(result: unknown): { tools: ListedTool[]; next: string | null } {
  const r = obj(result);
  const tools = arr(r.tools).map((t) => ({ name: str(obj(t).name, 120), inputSchema: obj(t).inputSchema })).filter((t) => t.name);
  return { tools, next: typeof r.nextCursor === "string" && r.nextCursor ? r.nextCursor : null };
}

export interface ToolCheck { missing: string[]; changed: string[]; updated: string[]; seen: Record<string, string>; off: Record<string, string> }

/**
 * What a tool's inputs promise the code that calls it (decided 2026-12-18): each input's name with a short hash of its
 * kind (its schema without titles, descriptions, examples or defaults), and which inputs are required. OPERATOR calls
 * every built-in tool with fixed inputs written in code, so a new optional input or new wording changes nothing it sends.
 */
export interface ToolShape { r: string[]; p: Record<string, string> }

const WORDS = new Set(["title", "description", "examples", "example", "default", "$comment"]);
const bare = (x: unknown): unknown => Array.isArray(x) ? x.map(bare) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x as object).filter(([k]) => !WORDS.has(k)).map(([k, v]) => [k, bare(v)])) : x;

export function toolShape(t: ListedTool): ToolShape {
  const s = obj(t.inputSchema), props = obj(s.properties);
  const p: Record<string, string> = {};
  for (const k of Object.keys(props).sort()) p[k] = base64url(sha256(JSON.stringify(canon(bare(props[k]))))).slice(0, 8);
  return { r: arr(s.required).filter((x): x is string => typeof x === "string").sort(), p };
}

/**
 * A seen tool as stored: its fingerprint and shape as last accepted (older rows hold the fingerprint alone, so their
 * shape is unknown), and why it is off when the server has since changed it (`x`, decided 2027-01-01).
 */
export function readSeen(v: string | undefined): { f: string; shape: ToolShape | null; off: string | null } {
  if (!v) return { f: "", shape: null, off: null };
  if (!v.startsWith("{")) return { f: v, shape: null, off: null };
  try {
    const j = obj(JSON.parse(v));
    const p = obj(j.p);
    return {
      f: String(j.f ?? ""),
      shape: j.p === undefined ? null : { r: arr(j.r).filter((x): x is string => typeof x === "string"), p: Object.fromEntries(Object.entries(p).filter(([, h]) => typeof h === "string")) as Record<string, string> },
      off: typeof j.x === "string" && j.x ? j.x.slice(0, 200) : null,
    };
  } catch { return { f: v, shape: null, off: null }; }
}

/**
 * The inputs code sends to each tool on a server we don't run (decided 2027-01-01). The tool check judges only these, and
 * `integrations/mcp.ts` refuses to send any other, so the list can't fall behind the code. A tool with no row here is
 * judged on every input it had.
 */
export const SENT_INPUTS: Partial<Record<McpId, Readonly<Record<string, readonly string[]>>>> = {
  klaviyo: {
    get_lists: ["fields_list", "page_cursor"],
    get_list: ["id", "additional_fields_list"],
    get_metrics: ["fields_metric", "page_cursor"],
    get_campaign_report: ["statistics", "value_statistics", "conversion_metric_id", "timeframe"],
    get_flow_report: ["statistics", "value_statistics", "conversion_metric_id", "timeframe"],
    get_flows: ["fields_flow", "page_size", "page_cursor"],
  },
  mercury: {
    getAccounts: ["limit"],
    listTransactions: ["postedStart", "postedEnd", "limit", "order", "status", "start_after"],
    listCategories: ["limit", "start_after"],
    getTransactionById: ["transactionId"],
    getOrganization: [],
  },
  mercury_write: { updateTransaction: ["transactionId", "note", "categoryId"] },
};
export const sentInputs = (id: McpId, tool: string): readonly string[] | null => SENT_INPUTS[id]?.[tool] ?? null;

/** An input's name as a server wrote it, safe to show: a server's words are data. */
const inputName = (k: string) => k.replace(/[^\w.-]/g, "").slice(0, 40) || "an input";

/**
 * Why a tool's new inputs no longer take what code sends, or null when they still do: an input code sends was removed or
 * is another kind now, or one became required. New optional inputs, new wording, and any change to an input code never
 * sends are fine (decided 2026-12-18 and 2027-01-01).
 */
export function misfit(before: ToolShape, now: ToolShape, sent: readonly string[] | null): string | null {
  const own = (o: Record<string, string>, k: string) => (Object.hasOwn(o, k) ? o[k] : null);
  const judged = Object.keys(before.p).filter((k) => !sent || sent.includes(k));
  const gone = judged.filter((k) => own(now.p, k) === null);
  const kind = judged.filter((k) => own(now.p, k) !== null && own(now.p, k) !== before.p[k]);
  const need = now.r.filter((k) => !before.r.includes(k));
  const parts = [
    gone.length ? `took away ${gone.map(inputName).join(", ")}` : "",
    kind.length ? `changed ${kind.map(inputName).join(", ")}` : "",
    need.length ? `now requires ${need.map(inputName).join(", ")}` : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" and ").slice(0, 160) : null;
}
export const stillFits = (before: ToolShape, now: ToolShape, sent: readonly string[] | null = null): boolean => misfit(before, now, sent) === null;

/**
 * The tool check: each tool code calls must still be on the server, taking the inputs code sends it. A change that
 * doesn't touch those is accepted on its own (`updated`). A missing tool, or one that no longer fits, is off on its own
 * (`off`, by tool, in words): its saved row keeps the inputs last accepted, so it comes back by itself if the server
 * puts them back, or when the owner signs in again. `accepted` null (signing in) takes the tools as they are now.
 */
export function checkTools(tools: readonly string[], listed: readonly ListedTool[], accepted: Record<string, string> | null, sentOf: (tool: string) => readonly string[] | null = () => null): ToolCheck {
  const by = new Map(listed.map((t) => [t.name, t]));
  const seen: Record<string, string> = {}, off: Record<string, string> = {};
  const missing: string[] = [], changed: string[] = [], updated: string[] = [];
  for (const name of tools) {
    const t = by.get(name);
    const was = accepted?.[name] ? readSeen(accepted[name]) : null;
    const turnOff = (why: string) => {
      off[name] = why;
      seen[name] = JSON.stringify({ f: was?.f ?? "", ...(was?.shape ?? {}), x: why });
    };
    if (!t) { missing.push(name); turnOff("no longer offered"); continue; }
    const f = toolFingerprint(t), shape = toolShape(t);
    // never accepted, or only ever seen missing: taken as it is now, as at sign-in
    if (was && was.f && was.f !== f) {
      const why = was.shape ? misfit(was.shape, shape, sentOf(name)) : "changed its inputs";
      if (why) { changed.push(name); turnOff(why); continue; }
      updated.push(name);
    }
    seen[name] = JSON.stringify({ f, r: shape.r, p: shape.p });
  }
  return { missing, changed, updated, seen, off };
}

/** The tools the last check turned off on a server, by name, with why. */
export function offTools(seen: Record<string, string> | null | undefined): Record<string, string> {
  return Object.fromEntries(Object.entries(seen ?? {}).flatMap(([name, v]) => { const why = readSeen(v).off; return why ? [[name, why]] : []; }));
}
/** Why a tool is off, in words: "the server changed page_size". */
export const offWhy = (why: string) => (why === "no longer offered" ? "the server no longer offers it" : `the server ${why}`);
/** One off tool in words: "get_flows is off: the server changed page_size". */
export const offWords = (tool: string, why: string) => `${tool} is off: ${offWhy(why)}`;

/** In words, for the paused note and the log. Empty when the check passed. */
export function toolCheckNote(c: ToolCheck): string {
  const parts: string[] = [];
  if (c.missing.length) parts.push(`no longer offers ${c.missing.join(", ")}`);
  if (c.changed.length) parts.push(`changed the inputs of ${c.changed.map((t) => `${t} (${c.off[t]})`).join(", ")}`);
  return parts.length ? `the server ${parts.join(" and ")}` : "";
}

/** For the log when a change was accepted on its own. Empty when there was none. */
export const toolUpdateNote = (c: ToolCheck): string =>
  c.updated.length ? `accepted on its own: ${c.updated.join(", ")} changed nothing OPERATOR sends` : "";

// ---- Renewing a sign-in (decided 2026-12-18). A hosted server's sign-in server may hand out a new refresh token on
// every renewal and keep only the newest one good, so two renewals at once can leave us holding a dead one. One worker
// renews at a time: it takes a short lease on the connection row first, and the others wait for its new token.

/** How long one worker may hold a renewal before another may take it over. */
export const RENEW_LEASE_MS = 20_000;
/** How long a worker waits for another's renewal before it gives up for now (without pausing). */
export const RENEW_WAIT_MS = 15_000;

/** Whether another worker's renewal lease still holds. */
export const leaseHeld = (until: number | null | undefined, now: number) => typeof until === "number" && until > now;

/**
 * What a refused renewal means. Only a sign-in the server rejected (400 or 401: a dead refresh token or client) pauses
 * the connection; a busy or broken server (429, 5xx, no answer) is tried again on the next call. The reason keeps the
 * server's own error code and a short description, never a token (scrubbed again where it is saved).
 */
export function renewFailure(status: number, json: unknown): { pause: boolean; why: string } {
  const j = obj(json);
  const code = typeof j.error === "string" ? j.error.replace(/[^\w.:-]/g, "").slice(0, 40) : "";
  const desc = typeof j.error_description === "string" ? j.error_description.replace(/\s+/g, " ").trim().slice(0, 100) : "";
  const why = `${status || "no answer"}${code ? ` ${code}` : ""}${desc ? `: ${desc}` : ""}`;
  return { pause: status === 400 || status === 401, why };
}

/** How long a passed check holds before the next call checks again. */
export const TOOL_CHECK_HOURS = 6;

// ---- Keeping sign-ins safe (docs/mcp-everywhere.md, slice 2).

/**
 * The scopes to ask for: the profile's own list, cut to what the server says it supports. When the
 * server supports none of them the sign-in is not started, rather than asking for everything.
 */
export function pickScopes(wanted: readonly string[], supported?: readonly string[]): { scope: string; missing: string[] } {
  if (!supported?.length) return { scope: wanted.join(" "), missing: [] };
  const ok = wanted.filter((s) => supported.includes(s));
  if (!ok.length) throw new Error(`the server offers none of the scopes code asks for (${wanted.join(", ")}); it offers: ${supported.slice(0, 20).join(", ")}`);
  return { scope: ok.join(" "), missing: wanted.filter((s) => !supported.includes(s)) };
}

const HIDDEN = "[hidden]";

/**
 * Takes sign-in values out of text before it is saved or shown: the given secrets wherever they
 * appear, bearer tokens, and token fields in JSON or form bodies a server may echo back.
 */
export function scrubSecrets(text: string, secrets: readonly (string | null | undefined)[] = []): string {
  let out = text;
  for (const s of secrets) if (s && s.length >= 8) out = out.split(s).join(HIDDEN);
  return out
    .replace(/(bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, `$1${HIDDEN}`)
    .replace(/("(?:access_token|refresh_token|id_token|client_secret|code|code_verifier|token)"\s*:\s*")[^"]*(")/gi, `$1${HIDDEN}$2`)
    .replace(/(\b(?:access_token|refresh_token|id_token|client_secret|code|code_verifier|token)=)[^&\s"]+/gi, `$1${HIDDEN}`);
}

/** What the sign-in log records. Never a token value. */
export const MCP_EVENTS = ["connected", "refreshed", "refresh_failed", "refused", "revoked", "revoke_failed", "disconnected", "resealed", "tools_changed", "tools_checked", "added", "tool_on", "tool_off", "paused", "resumed", "tools_accepted"] as const;
export type McpEvent = (typeof MCP_EVENTS)[number];

/** A connection row as the status query reads it (card 202): never the sealed secret. */
export interface StatusRow { id: string; settings: Record<string, string> | null; connected_at: string | null; last_error: string | null; paused_at: string | null; tools_seen: Record<string, string> | null; tools_checked_at: string | null }

/** Every signed-in connection's status by id, from one query's rows (only rows with a saved sign-in are read). */
export function statusMap(rows: readonly StatusRow[]): Record<string, { connected: boolean; paused: boolean; connectedAt: string | null; lastError: string | null; settings: Record<string, string>; toolsCheckedAt: string | null; toolsSeen: string[]; toolsOff: Record<string, string> }> {
  return Object.fromEntries(rows.map((r) => [r.id, { connected: true, paused: !!r.paused_at, connectedAt: r.connected_at ?? null, lastError: r.last_error ?? null, settings: r.settings ?? {}, toolsCheckedAt: r.tools_checked_at ?? null, toolsSeen: Object.keys(r.tools_seen ?? {}), toolsOff: offTools(r.tools_seen) }]));
}
