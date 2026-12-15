// OPERATOR's Shopify app webhooks (one-click Shopify connect, slice 2, docs/shopify-connect.md): one address for
// every store, /api/shopify/webhooks. Pure, so the route, the job and scripts/check-shopify-webhooks.ts build on it.
// Shopify signs the raw body (HMAC-SHA256 with the app's secret, base64, X-Shopify-Hmac-Sha256); a bad signature
// is a 401 and nothing is kept. A body is untrusted data: only the store and numeric Shopify ids are read from it,
// never an email, phone or address, and they never pick an agent, recipient, URL, product or category.
import { createHmac, timingSafeEqual } from "node:crypto";
import { validShop } from "@/core/shopify-oauth-rules";

/**
 * The topics the app subscribes to: the uninstall and Shopify's three privacy requests. OPERATOR bills nobody (decided
 * 2026-12-15), so there are no billing topics. Any other is a 200 that does nothing.
 */
export const WEBHOOK_TOPICS = ["app/uninstalled", "customers/data_request", "customers/redact", "shop/redact"] as const;
export type WebhookTopic = (typeof WEBHOOK_TOPICS)[number];
export const isWebhookTopic = (t: unknown): t is WebhookTopic => typeof t === "string" && (WEBHOOK_TOPICS as readonly string[]).includes(t);

/** The most order ids one redact request carries into a job (Shopify sends the customer's orders to redact). */
export const MAX_ORDER_IDS = 250;

/** Whether Shopify signed this exact body with the app's secret. Constant-time; any doubt is a no. */
export function webhookHmacOk(body: string, given: string | null | undefined, secret: string | null | undefined): boolean {
  if (!given || !secret || !/^[A-Za-z0-9+/]{43}=$/.test(given)) return false;
  const want = createHmac("sha256", secret).update(body, "utf8").digest();
  const got = Buffer.from(given, "base64");
  return got.length === want.length && timingSafeEqual(got, want);
}

/** A Shopify numeric id (a customer or an order), as digits; null when it isn't one. */
export function shopifyId(v: unknown): string | null {
  const s = typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? String(v) : typeof v === "string" ? v.trim() : "";
  return /^[1-9][0-9]{0,19}$/.test(s) ? s : null;
}

/** What a privacy request asks of one business: a job's payload, with only ids in it. */
export type Privacy =
  | { topic: "customers/data_request"; shop: string; customer: string; orders: string[]; request: string | null }
  | { topic: "customers/redact"; shop: string; customer: string; orders: string[] }
  | { topic: "shop/redact"; shop: string };

/** A signed webhook, read: the uninstall, a privacy request, or null (a topic or body we don't act on). */
export function readWebhook(topic: unknown, shopHeader: unknown, body: unknown): { topic: "app/uninstalled"; shop: string } | Privacy | null {
  if (!isWebhookTopic(topic)) return null;
  const o = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as Record<string, unknown>;
  // the header names the store Shopify sent it for; a body that names another one is refused
  const shop = typeof shopHeader === "string" ? shopHeader.trim().toLowerCase() : "";
  if (!validShop(shop)) return null;
  if (o.shop_domain !== undefined && o.shop_domain !== shop) return null;
  if (topic === "app/uninstalled" || topic === "shop/redact") return { topic, shop };
  const c = (o.customer && typeof o.customer === "object" ? o.customer : {}) as Record<string, unknown>;
  const customer = shopifyId(c.id);
  if (!customer) return null;
  const orders = [...new Set((Array.isArray(o.orders_to_redact) ? o.orders_to_redact : Array.isArray(o.orders_requested) ? o.orders_requested : []).map(shopifyId).filter((x): x is string => !!x))].slice(0, MAX_ORDER_IDS);
  if (topic === "customers/redact") return { topic, shop, customer, orders };
  const r = (o.data_request && typeof o.data_request === "object" ? o.data_request : {}) as Record<string, unknown>;
  return { topic, shop, customer, orders, request: shopifyId(r.id) };
}

/** A privacy job's payload, checked again when the worker reads it; null when it is malformed. */
export function readPrivacyPayload(p: unknown): Privacy | null {
  if (!p || typeof p !== "object" || Array.isArray(p)) return null;
  const o = p as Record<string, unknown>;
  const r = readWebhook(o.topic, o.shop, {
    customer: { id: o.customer }, orders_to_redact: Array.isArray(o.orders) ? o.orders : [],
    ...(o.request ? { data_request: { id: o.request } } : {}),
  });
  return r && r.topic !== "app/uninstalled" ? r : null;
}

/** One job per webhook delivery: Shopify retries a delivery with the same id, and the second does nothing. */
export const privacyDedupe = (webhookId: string, p: Privacy) => `shopify:${p.topic}:${/^[A-Za-z0-9-]{1,80}$/.test(webhookId) ? webhookId : `${p.shop}:${"customer" in p ? p.customer : ""}`}`;

/**
 * The pattern that finds one customer's ids in a business's own records: the customer's and their orders' ids, as
 * Shopify's gid or the bare number, whole numbers only. Shopify's ids are long (13 digits or so), so a whole-number
 * match is that customer or order, not an amount.
 */
export function redactPattern(ids: readonly string[]): string {
  const ok = [...new Set(ids)].filter((x) => /^[1-9][0-9]{5,19}$/.test(x));
  if (!ok.length) throw new Error("no Shopify ids to look for");
  return `(gid://shopify/(Customer|Order)/)?\\m(${ok.join("|")})\\M`;
}

/** What the owner is told for a data request: which of their records mention the customer, by table, as counts only. */
export function dataRequestText(p: Extract<Privacy, { topic: "customers/data_request" }>, found: { tbl: string; n: number }[]): { subject: string; text: string } {
  const lines = found.filter((f) => f.n > 0).map((f) => `- ${TABLE_WORDS[f.tbl] ?? f.tbl}: ${f.n}`);
  const what = lines.length
    ? `OPERATOR holds these records that mention the customer or their orders:\n${lines.join("\n")}\nOpen them in OPERATOR (Approvals and each run's page) to send the customer what they hold.`
    : "OPERATOR holds no records that mention this customer or their orders.";
  return {
    subject: `Shopify data request for a customer of ${p.shop}`,
    text: `Shopify passed on a customer's request for their data (customer ${p.customer}${p.request ? `, request ${p.request}` : ""}, ${p.orders.length} order${p.orders.length === 1 ? "" : "s"}).\n\n${what}\n\nShopify expects an answer to the customer within 30 days.`,
  };
}

/** The tables the redact looks in, in words for the owner. */
export const TABLE_WORDS: Record<string, string> = {
  approvals: "approval cards", agent_actions: "store actions", agent_runs: "run summaries", run_steps: "steps inside runs",
  agent_outputs: "agent outputs", inbound_events: "live events from Shopify",
};
