// The rules every Shopify query on our own MCP server follows (docs/mcp-everywhere.md, slice 7).
// Pure, so the server and the checks can both build on it. There is no
// "run any GraphQL" tool: a model or agent picks a tool, never a query, and each tool's variables
// are built in code from checked inputs. Every document here is a read (`assertReadOnly`, and
// scripts/validate-graphql.mjs against Shopify's schema). Store actions are fixed mutations in
// core/shopify-actions.ts, run only by the gateway. The app's key is refused at paste time if it carries
// a write scope the Shopify profile doesn't name.
import { offsetOn } from "@/core/time";


/** Identity tag so scripts/validate-graphql.mjs can find and check every document. */
export const gql = String.raw;

type Json = Record<string, unknown>;
/** What a query's variables builder sees: the caller's raw input, already an object. */
export type ShopifyArgs = Json;
/** Settings a query may use; they come from the business's settings, never a caller. */
export type ShopifyCtx = {
  /** The collections agents may read product facts from (Handbook › Products and prices; stored with the business settings), by handle. */
  productCollections: readonly string[];
  /** The product fields (namespace.key) read with them (Handbook › Products and prices). */
  productFields: readonly string[];
  /** The business's time zone (card 187): days in order queries start at its midnight. */
  timeZone: string;
};

/**
 * Shopify returns every metafield when `keys` is empty, so a business that chose no fields sends a
 * key no store can have (namespaces must be at least 3 characters): no field leaves Shopify.
 */
export const NO_FIELDS_KEY = "__.none";
export type ShopifyVars = { variables: Record<string, unknown> } | { problem: string };

/** One tool on our Shopify server: one fixed read query and the checks on its inputs. */
export interface ShopifyQuery {
  tool: string;
  description: string;
  inputSchema: unknown;
  doc: string;
  variables: (args: ShopifyArgs, ctx: ShopifyCtx) => ShopifyVars;
}

/** A document is one query: no mutation or subscription anywhere in it. Our server refuses anything else. */
export function assertReadOnly(doc: string): void {
  const body = doc.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/#[^\n]*/g, "");
  let depth = 0, end = -1;
  for (let i = 0; i < body.length && end < 0; i++) {
    if (body[i] === "{") depth++;
    else if (body[i] === "}" && --depth === 0) end = i;
  }
  const single = end > 0 && body.slice(end + 1).trim() === "";
  if (!/^\s*query\s+[A-Za-z_]\w*/.test(body) || /\b(mutation|subscription)\b/.test(body) || !single) throw new Error("only a single query may run on Shopify");
}

/**
 * The scopes a key carries beyond what the profile asks for: anything that isn't a read (read_* or
 * unauthenticated_read_*) or one of the write scopes named in `allowed`. A key with any is refused.
 */
export const scopesBeyond = (handles: readonly string[], allowed: readonly string[]) => handles.filter((h) => !/^(unauthenticated_)?read_[a-z_]+$/.test(h) && !allowed.includes(h));

/** The pasted key: the app's Admin API access token, or the client secret of a Dev Dashboard app (its client id is on Settings); or an app sign-in's key for one call. */
export function shopifyKeyKind(key: string): "token" | "secret" | "app" | null {
  if (/^shpat_[A-Za-z0-9]{20,100}$/.test(key)) return "token";
  // an app sign-in (core/shopify-oauth-rules.ts appKey): made by integrations/mcp.ts for one call, never pasted
  if (/^app:[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com:[A-Za-z0-9_-]{16,300}$/.test(key)) return "app";
  if (/^(shpss_)?[A-Za-z0-9_-]{24,100}$/.test(key)) return "secret";
  return null;
}

/**
 * The Connect Shopify form (slice A, docs/shopify-connect.md): the store, a Dev Dashboard app's client id and its
 * secret, pasted together. A legacy app's shpat_ token still works on its own (no client id needed). What to
 * save, or why it is refused; nothing is saved until Shopify says which store the key opens.
 */
export function shopifyConnectInput(store: unknown, clientId: unknown, secret: unknown): { shop: string; clientId: string | null; key: string } | { problem: string } {
  const shop = String(store ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!/^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$/.test(shop)) return { problem: "Use the store’s .myshopify.com address, like your-store.myshopify.com." };
  const key = String(secret ?? "").trim();
  const id = String(clientId ?? "").trim();
  const kind = key.length <= 300 ? shopifyKeyKind(key) : null;
  if (kind === "token") return { shop, clientId: null, key };
  if (kind !== "secret") return { problem: "Paste the app’s Secret from its Settings in the Dev Dashboard (or a shpat_ token from an older app)." };
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(id)) return { problem: "Paste the app’s Client ID too. It’s next to the Secret in the app’s Settings." };
  if (id === key) return { problem: "The Client ID and the Secret are two different values. Copy each one from the app’s Settings." };
  return { shop, clientId: id, key };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CURSOR = /^[A-Za-z0-9+/=_-]{1,500}$/;
/** A YYYY-MM-DD input, or null. */
export const dayArg = (a: ShopifyArgs, k: string): string | null =>
  typeof a[k] === "string" && DAY.test(a[k] as string) && !Number.isNaN(Date.parse(a[k] as string)) ? (a[k] as string) : null;
/** A page cursor from the last page: null for the first page, undefined when it isn't a cursor. */
export const afterArg = (a: ShopifyArgs): string | null | undefined =>
  a.after == null ? null : typeof a.after === "string" && CURSOR.test(a.after) ? a.after : undefined;
/** The search for orders from one business-day up to another (the app's time zone). */
export const createdBetween = (start: string, end: string, tz: string) => `created_at:>='${start}T00:00:00${offsetOn(start, tz)}' created_at:<'${end}T00:00:00${offsetOn(end, tz)}'`;

const day = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" };
const after = { type: "string", maxLength: 500 };
/** JSON schemas for the inputs queries share. */
export const SHOPIFY_INPUTS = { day, after } as const;

// Checked when a key is pasted: which shop it is, and every scope the app was granted.
export const WHO = gql`
  query AgentWhoAmI { shop { name myshopifyDomain } currentAppInstallation { accessScopes { handle } } }
`;

// A day's orders for any store: totals, whether the customer is new, and the lines. No names or addresses.
const BETWEEN = gql`
  query AgentOrdersBetween($query: String!, $after: String) {
    orders(first: 100, after: $after, sortKey: CREATED_AT, query: $query) {
      nodes {
        id name tags cancelledAt sourceName
        totalPriceSet { shopMoney { amount } }
        subtotalPriceSet { shopMoney { amount } }
        customer { numberOfOrders }
        lineItems(first: 100) { nodes { quantity sku variant { id } customAttributes { key value } } }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

// The same days' orders with each line's quantity and its product's unit cost in Shopify (today's
// cost), for cost of goods when the business picked Shopify's unit cost (docs/daily-numbers.md). A
// separate tool, so a key that can't read inventory costs never stops the orders read above.
const ORDER_COSTS = gql`
  query AgentOrderCosts($query: String!, $after: String) {
    orders(first: 100, after: $after, sortKey: CREATED_AT, query: $query) {
      nodes {
        cancelledAt
        lineItems(first: 100) { nodes { quantity variant { inventoryItem { unitCost { amount } } } } }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

// Open orders that aren't fully shipped, by Shopify's own fulfillment status, for the morning brief.
// Order numbers and status only: no customer, address or money fields.
const OPEN_ORDERS = gql`
  query AgentOpenOrders($query: String!, $after: String) {
    orders(first: 100, after: $after, sortKey: CREATED_AT, reverse: true, query: $query) {
      nodes { name cancelledAt displayFulfillmentStatus }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

// The products in one collection the business chose, with only the product fields it chose. No
// customer, order or cost data, unless the business itself lists a cost field (Settings says not to).
const PRODUCT_FACTS = gql`
  query AgentProductFacts($handle: String!, $keys: [String!]!) {
    collectionByIdentifier(identifier: { handle: $handle }) {
      handle title
      products(first: 100, sortKey: COLLECTION_DEFAULT) {
        nodes {
          handle title description productType vendor tags status tracksInventory totalInventory
          priceRangeV2 { minVariantPrice { amount currencyCode } maxVariantPrice { amount currencyCode } }
          metafields(first: 20, keys: $keys) { nodes { namespace key value } }
        }
      }
    }
  }
`;

// The store's collections, for the Handbook's Products and prices picker (handbook slice 2): handle, title and how many
// products each holds. Nothing about any product, customer or order.
const COLLECTIONS = gql`
  query AgentCollections {
    collections(first: 100, sortKey: TITLE) {
      nodes { handle title productsCount { count } }
    }
  }
`;

// The latest orders with their Shopify ids, for store actions: an agent names one by its pick code.
// Order number, date, total, tags and status; the customer only by id, order count and tags. No names or addresses.
const RECENT_ORDERS = gql`
  query AgentRecentOrders($query: String!, $after: String) {
    orders(first: 50, after: $after, sortKey: CREATED_AT, reverse: true, query: $query) {
      nodes {
        id name createdAt tags cancelledAt displayFulfillmentStatus
        totalPriceSet { shopMoney { amount currencyCode } }
        customer { id numberOfOrders tags }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

// Tracked stock by location, with the ids a stock change names: product and variant, SKU, available
// and on hand. 50 items a page; at most 10 locations each. No customer data.
const STOCK_LEVELS = gql`
  query AgentStockLevels($after: String) {
    inventoryItems(first: 50, after: $after) {
      nodes {
        id tracked sku
        variant { title product { title status } }
        inventoryLevels(first: 10) { nodes { location { id name } quantities(names: ["available", "on_hand"]) { name quantity } } }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

// Each item's stock across every location, for days of stock left (docs/stock.md): product and variant name, SKU,
// Shopify's own available count and whether it's tracked. 100 a page. No customer data.
const VARIANT_STOCK = gql`
  query AgentVariantStock($after: String) {
    productVariants(first: 100, after: $after) {
      nodes {
        id title sku inventoryQuantity
        inventoryItem { tracked }
        product { title status }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

// Active products with their copy, for copy changes: title, type, vendor, tags, the description (plain
// text and HTML, so a change can tell whether it moved), SEO text and the fact fields chosen in the Handbook (Products and prices).
// 25 a page. No customer data.
const PRODUCT_COPY = gql`
  query AgentProductCopy($after: String, $keys: [String!]!) {
    products(first: 25, after: $after, query: "status:active", sortKey: TITLE) {
      nodes {
        id title description descriptionHtml productType vendor tags
        seo { title description }
        metafields(first: 20, keys: $keys) { nodes { namespace key value } }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

// Open, unshipped orders with their fulfillment orders, for marking an order shipped: order number, date,
// status, and each fulfillment order's state, location name and items left. 50 a page. No names or addresses.
const ORDERS_TO_SHIP = gql`
  query AgentOrdersToShip($after: String) {
    orders(first: 50, after: $after, sortKey: CREATED_AT, reverse: true, query: "status:open fulfillment_status:unshipped") {
      nodes {
        id name createdAt cancelledAt closed displayFulfillmentStatus
        fulfillmentOrders(first: 10) {
          nodes {
            id status requestStatus
            supportedActions { action }
            fulfillmentHolds { id }
            deliveryMethod { methodType }
            assignedLocation { name location { id } }
            lineItems(first: 50) { nodes { remainingQuantity } }
          }
        }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

// Discount codes, newest first, for staging a new code: each code's title, code, status, dates, percent or
// amount off, use limit and uses so far, and tags. 50 a page. No customer data.
const DISCOUNT_CODES = gql`
  query AgentDiscountCodes($after: String) {
    codeDiscountNodes(first: 50, after: $after, sortKey: CREATED_AT, reverse: true) {
      nodes {
        id
        codeDiscount {
          __typename
          ... on DiscountCodeBasic {
            title status startsAt endsAt usageLimit asyncUsageCount appliesOncePerCustomer tags
            codes(first: 1) { nodes { code } }
            customerGets { value { __typename ... on DiscountPercentage { percentage } ... on DiscountAmount { amount { amount currencyCode } } } }
          }
          ... on DiscountCodeBxgy { title status startsAt endsAt }
          ... on DiscountCodeFreeShipping { title status startsAt endsAt }
        }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

// Paid orders from the last 60 days, for staging a refund: order number, date, status, total, refunded so
// far, Shopify's own whole-order refund (with shipping), and each line item's refundable quantity, unit
// price after discounts and tax. 25 a page. No names or addresses.
const ORDERS_TO_REFUND = gql`
  query AgentOrdersToRefund($query: String!, $after: String) {
    orders(first: 25, after: $after, sortKey: CREATED_AT, reverse: true, query: $query) {
      nodes {
        id name createdAt cancelledAt test displayFinancialStatus currencyCode
        totalPriceSet { shopMoney { amount } }
        totalRefundedSet { shopMoney { amount } }
        suggestedRefund(suggestFullRefund: true, refundShipping: true) { amountSet { shopMoney { amount currencyCode } } }
        lineItems(first: 20) {
          nodes {
            id name quantity refundableQuantity
            discountedUnitPriceAfterAllDiscountsSet { shopMoney { amount } }
            taxLines { priceSet { shopMoney { amount } } }
          }
        }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

/** Core's Shopify tools: what every business on Shopify can read. */
export const CORE_SHOPIFY: readonly ShopifyQuery[] = [
  {
    tool: "shopify_orders_between",
    description: "Orders from one day up to another (the business's time zone), 100 a page, with totals and line items. No names or addresses.",
    inputSchema: { type: "object", required: ["start", "end"], properties: { start: day, end: day, after } },
    doc: BETWEEN,
    variables: (a, ctx) => {
      const start = dayArg(a, "start"), end = dayArg(a, "end"), cur = afterArg(a);
      if (cur === undefined) return { problem: "after must be a cursor from the last page" };
      if (!start || !end || end <= start) return { problem: "start and end must be YYYY-MM-DD, end after start" };
      return { variables: { query: createdBetween(start, end, ctx.timeZone), after: cur } };
    },
  },
  {
    tool: "shopify_order_costs",
    description: "Orders from one day up to another, 100 a page, with each line's quantity and its product's unit cost in Shopify today. No names, addresses or prices.",
    inputSchema: { type: "object", required: ["start", "end"], properties: { start: day, end: day, after } },
    doc: ORDER_COSTS,
    variables: (a, ctx) => {
      const start = dayArg(a, "start"), end = dayArg(a, "end"), cur = afterArg(a);
      if (cur === undefined) return { problem: "after must be a cursor from the last page" };
      if (!start || !end || end <= start) return { problem: "start and end must be YYYY-MM-DD, end after start" };
      return { variables: { query: createdBetween(start, end, ctx.timeZone), after: cur } };
    },
  },
  {
    tool: "shopify_open_orders",
    description: "Open orders placed since a day that aren't fully shipped, 100 a page: order number and Shopify's fulfillment status only.",
    inputSchema: { type: "object", required: ["since"], properties: { since: day, after } },
    doc: OPEN_ORDERS,
    variables: (a, ctx) => {
      const since = dayArg(a, "since"), cur = afterArg(a);
      if (cur === undefined) return { problem: "after must be a cursor from the last page" };
      if (!since) return { problem: "since must be YYYY-MM-DD" };
      return { variables: { query: `status:open AND created_at:>='${since}T00:00:00${offsetOn(since, ctx.timeZone)}' AND (fulfillment_status:unshipped OR fulfillment_status:partial)`, after: cur } };
    },
  },
  {
    tool: "shopify_recent_orders",
    description: "The latest orders placed since a day, newest first, 50 a page, with their Shopify ids: order number, date, total, tags, fulfillment status, and the customer only by id, order count and tags. No names or addresses.",
    inputSchema: { type: "object", required: ["since"], properties: { since: day, after } },
    doc: RECENT_ORDERS,
    variables: (a, ctx) => {
      const since = dayArg(a, "since"), cur = afterArg(a);
      if (cur === undefined) return { problem: "after must be a cursor from the last page" };
      if (!since) return { problem: "since must be YYYY-MM-DD" };
      return { variables: { query: `created_at:>='${since}T00:00:00${offsetOn(since, ctx.timeZone)}'`, after: cur } };
    },
  },
  {
    tool: "shopify_stock_levels",
    description: "Stock of tracked items by location, 50 items a page, with their Shopify ids: product and variant, SKU, available and on hand. No customer data.",
    inputSchema: { type: "object", properties: { after } },
    doc: STOCK_LEVELS,
    variables: (a) => {
      const cur = afterArg(a);
      if (cur === undefined) return { problem: "after must be a cursor from the last page" };
      return { variables: { after: cur } };
    },
  },
  {
    tool: "shopify_variant_stock",
    description: "Every item's stock across all locations, 100 a page: product and variant name, SKU, Shopify's available count and whether it's tracked. No customer data.",
    inputSchema: { type: "object", properties: { after } },
    doc: VARIANT_STOCK,
    variables: (a) => {
      const cur = afterArg(a);
      if (cur === undefined) return { problem: "after must be a cursor from the last page" };
      return { variables: { after: cur } };
    },
  },
  {
    tool: "shopify_product_copy",
    description: "Active products, 25 a page, with their Shopify ids: title, type, vendor, tags, description and SEO text, and the product fields chosen in the Handbook. No customer data.",
    inputSchema: { type: "object", properties: { after } },
    doc: PRODUCT_COPY,
    variables: (a, ctx) => {
      const cur = afterArg(a);
      if (cur === undefined) return { problem: "after must be a cursor from the last page" };
      return { variables: { after: cur, keys: ctx.productFields.length ? [...ctx.productFields] : [NO_FIELDS_KEY] } };
    },
  },
  {
    tool: "shopify_orders_to_ship",
    description: "Open, unshipped orders, newest first, 50 a page, with their Shopify ids: order number, date, and each fulfillment order's state, location and items left. No names or addresses.",
    inputSchema: { type: "object", properties: { after } },
    doc: ORDERS_TO_SHIP,
    variables: (a) => {
      const cur = afterArg(a);
      if (cur === undefined) return { problem: "after must be a cursor from the last page" };
      return { variables: { after: cur } };
    },
  },
  {
    tool: "shopify_discount_codes",
    description: "Discount codes, newest first, 50 a page: title, code, status, dates, percent or amount off, use limit and uses so far, and which ones agents made. No customer data.",
    inputSchema: { type: "object", properties: { after } },
    doc: DISCOUNT_CODES,
    variables: (a) => {
      const cur = afterArg(a);
      if (cur === undefined) return { problem: "after must be a cursor from the last page" };
      return { variables: { after: cur } };
    },
  },
  {
    tool: "shopify_orders_to_refund",
    description: "Paid orders from the last 60 days, newest first, 25 a page, with their Shopify ids: order number, date, total, refunded so far, Shopify's whole-order refund, and each item's refundable quantity, price and tax. No names or addresses.",
    inputSchema: { type: "object", properties: { after } },
    doc: ORDERS_TO_REFUND,
    variables: (a, ctx) => {
      const cur = afterArg(a);
      if (cur === undefined) return { problem: "after must be a cursor from the last page" };
      const start = new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10);
      return { variables: { query: `created_at:>='${start}T00:00:00${offsetOn(start, ctx.timeZone)}' (financial_status:paid OR financial_status:partially_refunded)`, after: cur } };
    },
  },
  {
    tool: "shopify_collections",
    description: "The store's collections, up to 100 by title: handle, title and product count. For the owner's Handbook picker; nothing about any product, customer or order.",
    inputSchema: { type: "object", properties: {} },
    doc: COLLECTIONS,
    variables: () => ({ variables: {} }),
  },
  {
    tool: "shopify_product_facts",
    description: "The active products in one collection the business chose in its Handbook (Products and prices), with only the product fields it chose. The collection must be one of those; nothing else is read.",
    inputSchema: { type: "object", required: ["collection"], properties: { collection: { type: "string", maxLength: 100 } } },
    doc: PRODUCT_FACTS,
    variables: (a, ctx) => {
      const handle = typeof a.collection === "string" ? a.collection.trim().toLowerCase() : "";
      if (!ctx.productCollections.length) return { problem: "no collections are chosen in Handbook › Products and prices" };
      if (!ctx.productCollections.includes(handle)) return { problem: "collection must be one of the collections chosen in Handbook › Products and prices" };
      return { variables: { handle, keys: ctx.productFields.length ? [...ctx.productFields] : [NO_FIELDS_KEY] } };
    },
  },
];

/** Open orders by Shopify's own fulfillment status (Open orders): shipped and restocked ones don't count; on-hold ones by number. */
export interface OpenCounts { unfulfilled: number; partial: number; onHold: string[] }
export function openCounts(orders: readonly { name: string; displayFulfillmentStatus: string }[]): OpenCounts {
  const out: OpenCounts = { unfulfilled: 0, partial: 0, onHold: [] };
  for (const o of orders) {
    const s = o.displayFulfillmentStatus;
    if (s === "FULFILLED" || s === "RESTOCKED") continue;
    if (s === "ON_HOLD") out.onHold.push(o.name);
    else if (s === "PARTIALLY_FULFILLED") out.partial++;
    else out.unfulfilled++;
  }
  return out;
}
