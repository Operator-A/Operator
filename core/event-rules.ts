// Live events (docs/live-events.md, slice 1): the rules for what an outside service's event may do.
// Pure: no database, no network, no crypto, so the job editor can use the list of events and
// `npm run check:events` can test the readers. Signatures are checked in core/event-signature.ts.
//
// An event only says "this happened". It never picks a step, a recipient, a URL, a product or a
// category: it can only start a job the owner saved with that event as a start (core/job-start-rules.ts),
// and what it carries reaches the steps as untrusted facts. Each reader keeps only named fields; numbers are
// worked out here, in code; free text is cut and marked untrusted; email and street addresses are
// never kept.

export const EVENT_SOURCES = ["shopify", "stripe", "mercury", "woocommerce"] as const;
export type EventSource = (typeof EVENT_SOURCES)[number];
export const isEventSource = (v: unknown): v is EventSource => typeof v === "string" && (EVENT_SOURCES as readonly string[]).includes(v);

export type EventType = "shopify.order_created" | "shopify.refund_created" | "stripe.invoice_paid" | "stripe.invoice_payment_failed"
  // job starts slice 3 (decided 2026-12-19)
  | "shopify.order_paid" | "shopify.order_fulfilled" | "mercury.transaction_created" | "woocommerce.order_created";

export interface EventDef {
  type: EventType;
  source: EventSource;
  /** What the owner sees: in the job editor, the event log and the run's start line. */
  label: string;
  /** The service's own name for it: Shopify's topic header, Stripe's event type, Mercury's subscription, WooCommerce's topic. */
  native: string;
  /** The number a job's start may require a minimum of, and its words. */
  total: { key: "total"; label: string };
}

export const EVENTS: readonly EventDef[] = [
  { type: "shopify.order_created", source: "shopify", label: "Shopify: new order", native: "orders/create", total: { key: "total", label: "Order total at least" } },
  { type: "stripe.invoice_paid", source: "stripe", label: "Stripe: invoice paid", native: "invoice.paid", total: { key: "total", label: "Amount paid at least" } },
  // slice 3
  { type: "shopify.refund_created", source: "shopify", label: "Shopify: refund", native: "refunds/create", total: { key: "total", label: "Refund at least" } },
  { type: "stripe.invoice_payment_failed", source: "stripe", label: "Stripe: invoice payment failed", native: "invoice.payment_failed", total: { key: "total", label: "Amount due at least" } },
  // job starts slice 3 (decided 2026-12-19): read from each service's current webhook docs
  { type: "shopify.order_paid", source: "shopify", label: "Shopify: order paid", native: "orders/paid", total: { key: "total", label: "Order total at least" } },
  { type: "shopify.order_fulfilled", source: "shopify", label: "Shopify: order fulfilled", native: "orders/fulfilled", total: { key: "total", label: "Order total at least" } },
  { type: "mercury.transaction_created", source: "mercury", label: "Mercury: new transaction", native: "transaction.created", total: { key: "total", label: "Amount at least" } },
  { type: "woocommerce.order_created", source: "woocommerce", label: "WooCommerce: new order", native: "order.created", total: { key: "total", label: "Order total at least" } },
];
export const EVENT_BY_TYPE: Readonly<Record<EventType, EventDef>> = Object.fromEntries(EVENTS.map((e) => [e.type, e])) as Record<EventType, EventDef>;

export interface SourceDef {
  id: EventSource;
  name: string;
  /** The built-in server whose mark it shows (WooCommerce's server is "woo"). */
  server: string;
  /** The connection row the signing secret is sealed on (mcp_connections.id); settings.hook holds the hook id. */
  vaultId: string;
  /** Where the owner adds the hook address and finds the signing secret, click by click. */
  steps: readonly string[];
  /** Mercury (job starts slice 3): no settings page for webhooks, so the owner runs one command, shown with the address. */
  command?: (address: string) => string;
  placeholder: string;
  /** A rough shape check, so a key from somewhere else is refused. */
  shape: RegExp;
}

export const SOURCES: readonly SourceDef[] = [
  {
    id: "shopify", server: "shopify", name: "Shopify", vaultId: "shopify_events", placeholder: "The key under the webhooks list",
    steps: [
      "In Shopify admin, open Settings > Notifications > Webhooks.",
      "Click Create webhook. Event: Order creation. Format: JSON. URL: the hook address above. Webhook API version: the newest. Save.",
      "For each other event a job starts on, click Create webhook again with the same address: Order payment, Order fulfillment or Refund create.",
      "Under the webhooks list Shopify says “Your webhooks will be signed with …”. Copy that key and paste it here.",
    ],
    shape: /^[A-Za-z0-9_-]{20,200}$/,
  },
  {
    id: "stripe", server: "stripe", name: "Stripe", vaultId: "stripe_events", placeholder: "whsec_…",
    steps: [
      "In the Stripe Dashboard, open Developers > Webhooks (Workbench > Webhooks) and click Add destination.",
      "Pick Your account, then the events invoice.paid and invoice.payment_failed, then Webhook endpoint. Endpoint URL: the hook address above. Create it.",
      "On the new destination, reveal the Signing secret (whsec_…), copy it and paste it here.",
    ],
    shape: /^whsec_[A-Za-z0-9+/=_-]{20,200}$/,
  },
  {
    // Mercury (job starts slice 3, docs.mercury.com/reference/webhooks): endpoints are made only through its API, and the
    // signing secret comes back once, in the answer. The owner runs the command with their own Mercury API token, so
    // OPERATOR never holds a token that can change Mercury's settings.
    id: "mercury", server: "mercury", name: "Mercury", vaultId: "mercury_events", placeholder: "The secret from Mercury’s answer",
    steps: [
      "In Mercury, click your business name at the top left, then All Settings > Tokens > Create an API Token. Pick Custom with only the webhooks permission if Mercury offers it, otherwise Read and Write. A write token asks for an IP address: add your computer's current one (search “what is my IP”). Keep the token to yourself: it is only for the command below.",
      "Open Terminal (Mac) or PowerShell (Windows), paste the command below, put your token where it says YOUR_TOKEN, and press Enter.",
      "Mercury answers with the new webhook. Copy the value after \"secret\" (without the quotes) and paste it here. Mercury shows it only this once.",
      "Delete the token in Mercury afterwards (Settings > Tokens); the webhook keeps working.",
    ],
    command: (address) => `curl -X POST https://api.mercury.com/api/v1/webhooks -H "Authorization: Bearer YOUR_TOKEN" -H "Content-Type: application/json" -d '{"url":"${address}","eventTypes":["transaction.created"]}'`,
    shape: /^[A-Za-z0-9+/=_.:-]{16,200}$/,
  },
  {
    // WooCommerce (job starts slice 3): WooCommerce > Settings > Advanced > Webhooks, one topic per webhook, signed with
    // the webhook's own Secret (X-WC-Webhook-Signature, base64 HMAC-SHA256 of the body). It never retries a delivery.
    id: "woocommerce", server: "woo", name: "WooCommerce", vaultId: "woocommerce_events", placeholder: "The webhook’s Secret",
    steps: [
      "In WordPress admin, open WooCommerce > Settings > Advanced > Webhooks and click Add webhook.",
      "Name: OPERATOR. Status: Active. Topic: Order created. Delivery URL: the hook address above. API version: the newest (WP REST API Integration v3).",
      "Copy the Secret field (WooCommerce fills one in; keep it), paste it here, then click Save webhook in WooCommerce.",
      "WooCommerce turns a webhook off after 5 failed deliveries in a row. If events stop, set its Status back to Active.",
    ],
    shape: /^[\x21-\x7e]{8,200}$/,
  },
];
export const SOURCE_BY_ID: Readonly<Record<EventSource, SourceDef>> = Object.fromEntries(SOURCES.map((s) => [s.id, s])) as Record<EventSource, SourceDef>;

/** The largest body read: Shopify orders with many lines stay well under it. */
export const MAX_BODY = 256 * 1024;
/** A hook id: 32 base64url characters (192 random bits), made in integrations/mcp.ts. */
export const HOOK_ID = /^[A-Za-z0-9_-]{32}$/;
/** How long the event log keeps a row. */
export const KEEP_DAYS = 30;
/** Free text an event may carry to the agent, cut to this. */
export const MAX_UNTRUSTED = 280;

const SHAPE_WORDS: Record<EventSource, string> = {
  shopify: "That doesn’t look like a Shopify webhook signing key.",
  stripe: "That doesn’t look like a Stripe signing secret (it starts with whsec_).",
  mercury: "That doesn’t look like the secret from Mercury’s answer (copy the value after \"secret\", without the quotes).",
  woocommerce: "That doesn’t look like a WooCommerce webhook Secret (at least 8 characters, no spaces).",
};

/** The pasted signing secret, trimmed, or why it is refused. */
export function readSigningSecret(s: SourceDef, pasted: unknown): { key: string } | { problem: string } {
  const key = typeof pasted === "string" ? pasted.trim() : "";
  if (!key || key.length > 220) return { problem: "That isn’t a signing secret." };
  if (!s.shape.test(key)) return { problem: SHAPE_WORDS[s.id] };
  return { key };
}

/** The hook address of a business for a source. The org id names the business; the hook id must match the saved one. */
export const hookPath = (source: EventSource, org: string, hook: string) => `/api/hooks/${source}/${org}/${hook}`;

// ---- Reading an event: named fields only

export interface EventFacts {
  type: EventType;
  label: string;
  /** Ids at the service, for the agent to look the thing up with its own read tools. */
  ids: Record<string, string>;
  /** Numbers worked out here, in the currency's main unit. */
  numbers: Record<string, number>;
  /** Free text from the service (a customer's note), cut, never instructions. */
  untrusted: string | null;
  /** A test event from the service (Shopify test orders, Stripe test mode). */
  test: boolean;
}

export type ReadResult = { event: { providerId: string; facts: EventFacts } } | { ignore: string };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const idText = (v: unknown, re = /^[A-Za-z0-9_.:#-]{1,64}$/): string | null => {
  const s = typeof v === "number" && Number.isSafeInteger(v) ? String(v) : typeof v === "string" ? v.trim() : "";
  return re.test(s) ? s : null;
};
const plain = (v: unknown, n = MAX_UNTRUSTED): string | null => {
  if (typeof v !== "string") return null;
  const s = v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return s ? (s.length > n ? `${s.slice(0, n - 1)}…` : s) : null;
};
const currency = (v: unknown) => (typeof v === "string" && /^[A-Za-z]{3}$/.test(v) ? v.toUpperCase() : null);

/** A decimal money string ("12.30") as cents, in code; null when it isn't one. */
export function toCents(v: unknown): number | null {
  const s = typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : "";
  const m = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}

const header = (h: Record<string, string | null>, name: string) => h[name.toLowerCase()] ?? null;

/** A Shopify webhook: Order creation and Refund create are read. */
function readShopify(h: Record<string, string | null>, body: unknown): ReadResult {
  const topic = header(h, "x-shopify-topic");
  const type = typeof topic === "string" ? SHOPIFY_ORDER_TOPICS[topic] : undefined;
  if (!type && topic !== "refunds/create") return { ignore: `Shopify sent ${plain(topic, 40) ?? "an unnamed topic"}, which no job can start on.` };
  const providerId = idText(header(h, "x-shopify-event-id")) ?? idText(header(h, "x-shopify-webhook-id"));
  if (!providerId) return { ignore: "Shopify sent no event id, so a retry couldn’t be told apart." };
  if (!type) return readShopifyRefund(providerId, obj(body));
  return readShopifyOrder(providerId, type, obj(body));
}

/** Shopify's order topics a job may start on, and the event each is (slice 3 added paid and fulfilled). */
export const SHOPIFY_ORDER_TOPICS: Readonly<Record<string, EventType>> = { "orders/create": "shopify.order_created", "orders/paid": "shopify.order_paid", "orders/fulfilled": "shopify.order_fulfilled" };
/** Every Shopify topic a job may start on, for OPERATOR's Shopify app webhooks (slice 3). */
export const SHOPIFY_EVENT_TOPICS = [...Object.keys(SHOPIFY_ORDER_TOPICS), "refunds/create"] as const;

/** A Shopify order (new, paid or fulfilled): its ids, total, item and line counts, and its note as untrusted text. */
function readShopifyOrder(providerId: string, type: EventType, o: Obj): ReadResult {
  const order = idText(o.id, /^\d{1,20}$/);
  if (!order) return { ignore: "The order has no id." };
  const cents = toCents(o.current_total_price ?? o.total_price);
  const lines = Array.isArray(o.line_items) ? o.line_items : [];
  const items = lines.reduce<number>((n, l) => n + (Number.isSafeInteger(obj(l).quantity) ? Math.max(0, obj(l).quantity as number) : 0), 0);
  const ids: Record<string, string> = { order };
  const name = idText(o.name, /^#?[A-Za-z0-9-]{1,32}$/); if (name) ids.order_name = name;
  const cur = currency(o.currency); if (cur) ids.currency = cur;
  const customer = idText(obj(o.customer).id, /^\d{1,20}$/); if (customer) ids.customer = customer;
  const numbers: Record<string, number> = { items, lines: lines.length };
  if (cents !== null) numbers.total = cents / 100;
  return { event: { providerId, facts: { type, label: EVENT_BY_TYPE[type].label, ids, numbers, untrusted: plain(o.note), test: o.test === true } } };
}

/**
 * A Shopify refund (slice 3): the refund and order ids, the amount refunded worked out in code from the refund's
 * successful refund transactions, how many items came back, and the refund's note as untrusted text.
 */
function readShopifyRefund(providerId: string, o: Obj): ReadResult {
  const refund = idText(o.id, /^\d{1,20}$/);
  const order = idText(o.order_id, /^\d{1,20}$/);
  if (!refund || !order) return { ignore: "The refund has no id or order id." };
  const txs = (Array.isArray(o.transactions) ? o.transactions : []).map(obj).filter((t) => t.kind === "refund" && t.status === "success");
  const cents = txs.reduce<number | null>((n, t) => { const c = toCents(t.amount); return c === null || n === null ? null : n + c; }, txs.length ? 0 : null);
  const lines = Array.isArray(o.refund_line_items) ? o.refund_line_items : [];
  const items = lines.reduce<number>((n, l) => n + (Number.isSafeInteger(obj(l).quantity) ? Math.max(0, obj(l).quantity as number) : 0), 0);
  const ids: Record<string, string> = { refund, order };
  const cur = currency(txs[0]?.currency); if (cur) ids.currency = cur;
  const numbers: Record<string, number> = { items };
  if (cents !== null) numbers.total = cents / 100;
  return { event: { providerId, facts: { type: "shopify.refund_created", label: EVENT_BY_TYPE["shopify.refund_created"].label, ids, numbers, untrusted: plain(o.note), test: txs.some((t) => t.test === true) } } };
}

/** A Stripe event: invoice.paid and invoice.payment_failed are read. */
function readStripe(body: unknown): ReadResult {
  const e = obj(body);
  const providerId = idText(e.id, /^evt_[A-Za-z0-9]{8,64}$/);
  if (!providerId) return { ignore: "Stripe sent no event id." };
  if (e.type === "invoice.payment_failed") return readStripeFailed(providerId, e);
  if (e.type !== "invoice.paid") return { ignore: `Stripe sent ${plain(e.type, 60) ?? "an unnamed event"}, which no job can start on.` };
  const inv = obj(obj(e.data).object);
  const invoice = idText(inv.id, /^in_[A-Za-z0-9]{8,64}$/);
  if (!invoice) return { ignore: "The invoice has no id." };
  const ids: Record<string, string> = { invoice };
  const num = idText(inv.number, /^[A-Za-z0-9-]{1,40}$/); if (num) ids.invoice_number = num;
  const cus = idText(inv.customer, /^cus_[A-Za-z0-9]{8,64}$/); if (cus) ids.customer = cus;
  const cur = currency(inv.currency); if (cur) ids.currency = cur;
  const numbers: Record<string, number> = {};
  if (Number.isSafeInteger(inv.amount_paid) && (inv.amount_paid as number) >= 0) numbers.total = (inv.amount_paid as number) / 100;
  const lines = obj(inv.lines);
  if (Number.isSafeInteger(lines.total_count)) numbers.lines = lines.total_count as number;
  return { event: { providerId, facts: { type: "stripe.invoice_paid", label: EVENT_BY_TYPE["stripe.invoice_paid"].label, ids, numbers, untrusted: plain(inv.description), test: e.livemode === false } } };
}

/** A failed invoice payment (slice 3): the invoice, the amount still due and how many tries Stripe has made. */
function readStripeFailed(providerId: string, e: Obj): ReadResult {
  const inv = obj(obj(e.data).object);
  const invoice = idText(inv.id, /^in_[A-Za-z0-9]{8,64}$/);
  if (!invoice) return { ignore: "The invoice has no id." };
  const ids: Record<string, string> = { invoice };
  const num = idText(inv.number, /^[A-Za-z0-9-]{1,40}$/); if (num) ids.invoice_number = num;
  const cus = idText(inv.customer, /^cus_[A-Za-z0-9]{8,64}$/); if (cus) ids.customer = cus;
  const cur = currency(inv.currency); if (cur) ids.currency = cur;
  const numbers: Record<string, number> = {};
  if (Number.isSafeInteger(inv.amount_due) && (inv.amount_due as number) >= 0) numbers.total = (inv.amount_due as number) / 100;
  if (Number.isSafeInteger(inv.attempt_count) && (inv.attempt_count as number) >= 0) numbers.attempts = inv.attempt_count as number;
  return { event: { providerId, facts: { type: "stripe.invoice_payment_failed", label: EVENT_BY_TYPE["stripe.invoice_payment_failed"].label, ids, numbers, untrusted: plain(inv.description), test: e.livemode === false } } };
}

/**
 * A Mercury webhook (slice 3, docs.mercury.com/reference/webhooks): Events API shape (RFC 7396 merge patch). A new
 * transaction is resourceType "transaction" with operationType "create"; its id is resourceId and the delivery's own id
 * is the top-level id (Mercury sends at least once). The amount is in dollars, negative for money out; kept as a positive
 * total and a direction. The counterparty's name, as Mercury shows it, is untrusted text. Anything else is ignored.
 */
function readMercury(body: unknown): ReadResult {
  const e = obj(body);
  const providerId = idText(e.id, /^[A-Za-z0-9_-]{8,64}$/);
  if (!providerId) return { ignore: "Mercury sent no event id." };
  if (e.resourceType !== "transaction" || e.operationType !== "create") return { ignore: `Mercury sent ${plain(`${e.resourceType ?? "?"} ${e.operationType ?? "?"}`, 60)}, which no job can start on.` };
  const transaction = idText(e.resourceId, /^[A-Za-z0-9_-]{8,64}$/);
  if (!transaction) return { ignore: "The transaction has no id." };
  const t = obj(e.mergePatch);
  const ids: Record<string, string> = { transaction };
  const numbers: Record<string, number> = {};
  if (typeof t.amount === "number" && Number.isFinite(t.amount) && Math.abs(t.amount) < 1e12) {
    numbers.total = Math.round(Math.abs(t.amount) * 100) / 100;
    ids.direction = t.amount < 0 ? "out" : "in";
  }
  const status = idText(t.status, /^[a-zA-Z]{2,20}$/); if (status) ids.status = status;
  const kind = idText(t.kind, /^[a-zA-Z]{2,40}$/); if (kind) ids.kind = kind;
  const words = plain(t.counterpartyName, 80) ?? plain(t.bankDescription, 80);
  return { event: { providerId, facts: { type: "mercury.transaction_created", label: EVENT_BY_TYPE["mercury.transaction_created"].label, ids, numbers, untrusted: words, test: false } } };
}

/** A WooCommerce ping: when a webhook is saved, WooCommerce posts `webhook_id=<n>` unsigned and needs a 2xx to save it. */
export const isWooPing = (raw: string) => /^webhook_id=\d{1,20}$/.test(raw.trim());

/**
 * A WooCommerce webhook (slice 3): Order created (X-WC-Webhook-Topic order.created), the body the REST API's order. Its id,
 * number, total, currency, customer id, item and line counts and the customer's note (untrusted). WooCommerce doesn't
 * retry, and its delivery id is new each time, so the order id names the event: one start per new order.
 */
function readWoo(h: Record<string, string | null>, body: unknown): ReadResult {
  const topic = header(h, "x-wc-webhook-topic");
  if (topic !== "order.created") return { ignore: `WooCommerce sent ${plain(topic, 40) ?? "an unnamed topic"}, which no job can start on.` };
  const o = obj(body);
  const order = idText(o.id, /^\d{1,20}$/);
  if (!order) return { ignore: "The order has no id." };
  const ids: Record<string, string> = { order };
  const num = idText(o.number, /^#?[A-Za-z0-9-]{1,32}$/); if (num) ids.order_name = num.startsWith("#") ? num : `#${num}`;
  const cur = currency(o.currency); if (cur) ids.currency = cur;
  const customer = idText(o.customer_id, /^[1-9]\d{0,19}$/); if (customer) ids.customer = customer;
  const st = idText(o.status, /^[a-z-]{2,30}$/); if (st) ids.status = st;
  const lines = Array.isArray(o.line_items) ? o.line_items : [];
  const items = lines.reduce<number>((n, l) => n + (Number.isSafeInteger(obj(l).quantity) ? Math.max(0, obj(l).quantity as number) : 0), 0);
  const numbers: Record<string, number> = { items, lines: lines.length };
  const cents = toCents(o.total); if (cents !== null) numbers.total = cents / 100;
  return { event: { providerId: `order.created:${order}`, facts: { type: "woocommerce.order_created", label: EVENT_BY_TYPE["woocommerce.order_created"].label, ids, numbers, untrusted: plain(o.customer_note), test: false } } };
}

/**
 * Reads a signed event's named fields. Headers come lower-cased. `{ ignore }` when it is an event no
 * job can start on, or it lacks what's needed: answered 200 so the service doesn't retry, never kept.
 */
export function readEvent(source: EventSource, headers: Record<string, string | null>, raw: string): ReadResult {
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return { ignore: "The body isn’t JSON." }; }
  switch (source) {
    case "shopify": return readShopify(headers, body);
    case "stripe": return readStripe(body);
    case "mercury": return readMercury(body);
    case "woocommerce": return readWoo(headers, body);
  }
}
