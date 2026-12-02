// Sign in with Shopify (one-click Shopify connect, slice 1): the rules for OPERATOR's own Shopify app.
// Pure, so the routes, integrations/mcp.ts and scripts/check-shopify-oauth.ts all build on them.
// Shopify's authorization code grant for an app that runs outside Shopify admin: the install request and
// the callback are signed by Shopify (HMAC-SHA256 of the sorted query with the app's secret), the shop is a
// .myshopify.com host, the state is ours, and the code is traded with `expiring=1` for an access token that
// lasts an hour and a refresh token that lasts 90 days and rotates on every refresh.
// The app asks only for read scopes at install; a grant carrying a write scope the Shopify profile
// doesn't name is refused (scopesBeyond), the same rule a pasted key is held to.
import { createHmac, timingSafeEqual } from "node:crypto";
import { scopesBeyond } from "@/core/shopify-rules";
import {
  DISCOUNT_SCOPE, SHIP_SCOPE, SHOPIFY_COPY_GRANT, SHOPIFY_DISCOUNT_GRANT, SHOPIFY_REFUND_GRANT, SHOPIFY_SHIP_GRANT, SHOPIFY_STOCK_GRANT,
  SHOPIFY_TAGS_GRANT, SHOPIFY_WRITE_SCOPES,
} from "@/core/shopify-actions";

/** What the install asks for: the reads OPERATOR's fixed Shopify queries need, nothing that changes the store. */
export const APP_READ_SCOPES = [
  "read_orders", "read_products", "read_inventory", "read_locations", "read_customers", "read_discounts", "read_merchant_managed_fulfillment_orders",
] as const;

/** A store's own Shopify host, the only place a sign-in request or token request goes. */
export const SHOP_HOST = /^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$/;
export const validShop = (s: unknown): s is string => typeof s === "string" && SHOP_HOST.test(s);

/** How old Shopify's signed install request may be when it reaches us (a login may come in between). */
export const INSTALL_MAX_AGE_S = 60 * 60;

/** The query Shopify signed: every parameter but `hmac` (and the legacy `signature`), sorted, as k=v joined by &. */
export function signedMessage(q: Iterable<[string, string]>): string {
  const pairs: [string, string][] = [];
  for (const [k, v] of q) if (k !== "hmac" && k !== "signature") pairs.push([k, v]);
  pairs.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return pairs.map(([k, v]) => `${k}=${v}`).join("&");
}

/** Whether Shopify signed this query with the app's secret. Compared in constant time; any doubt is a no. */
export function hmacOk(q: Iterable<[string, string]>, given: string | null | undefined, secret: string): boolean {
  if (!given || !/^[0-9a-f]{64}$/i.test(given) || !secret) return false;
  const want = createHmac("sha256", secret).update(signedMessage(q)).digest();
  const got = Buffer.from(given.toLowerCase(), "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}

/** A signed request from Shopify that names a store: the store, or why it is refused. */
export function checkShopifySigned(q: URLSearchParams, secret: string, nowS: number, maxAgeS = INSTALL_MAX_AGE_S): { shop: string } | { problem: string } {
  const shop = q.get("shop");
  if (!validShop(shop)) return { problem: "Shopify didn't name a .myshopify.com store" };
  if (!hmacOk(q.entries(), q.get("hmac"), secret)) return { problem: "the request wasn't signed by Shopify" };
  const ts = Number(q.get("timestamp"));
  if (!Number.isFinite(ts) || ts > nowS + 300 || nowS - ts > maxAgeS) return { problem: "Shopify's request is too old. Start again from Shopify" };
  return { shop };
}

/** Shopify's permission page for one store, asking for exactly `scopes` (offline: no per-user grant). */
export function authorizeUrl(shop: string, o: { clientId: string; scopes: readonly string[]; redirectUri: string; state: string }): string {
  if (!validShop(shop)) throw new Error("not a .myshopify.com store");
  const u = new URL(`https://${shop}/admin/oauth/authorize`);
  u.searchParams.set("client_id", o.clientId);
  u.searchParams.set("scope", o.scopes.join(","));
  u.searchParams.set("redirect_uri", o.redirectUri);
  u.searchParams.set("state", o.state);
  return u.toString();
}

/** The app's tokens for one store, as kept in the vault. Times are ms since the epoch. */
export interface AppTokens { accessToken: string; refreshToken: string; expiresAt: number; refreshExpiresAt: number | null; scopes: string[] }

/** A token reply (code trade or refresh) as AppTokens, or null when it isn't an expiring offline token pair. */
export function appTokensOf(j: unknown, now: number): AppTokens | null {
  const o = (j && typeof j === "object" ? j : {}) as Record<string, unknown>;
  const access = typeof o.access_token === "string" ? o.access_token : "";
  const refresh = typeof o.refresh_token === "string" ? o.refresh_token : "";
  const exp = typeof o.expires_in === "number" && o.expires_in > 0 ? o.expires_in : null;
  if (!/^[A-Za-z0-9_-]{16,300}$/.test(access) || !/^[A-Za-z0-9_-]{16,300}$/.test(refresh) || !exp) return null;
  const rexp = typeof o.refresh_token_expires_in === "number" && o.refresh_token_expires_in > 0 ? o.refresh_token_expires_in : null;
  const scopes = typeof o.scope === "string" ? o.scope.split(",").map((s) => s.trim()).filter(Boolean) : [];
  return { accessToken: access, refreshToken: refresh, expiresAt: now + exp * 1000, refreshExpiresAt: rexp ? now + rexp * 1000 : null, scopes };
}

/** Refresh a minute before the hour runs out. */
export const appNeedsRefresh = (t: AppTokens, now: number) => t.expiresAt - now < 60_000;

/** A refresh token close to its 90 days: the daily schedule refreshes a store that hasn't been used. */
export const refreshDueSoon = (t: AppTokens, now: number, days = 30) => t.refreshExpiresAt != null && t.refreshExpiresAt - now < days * 86_400_000;

/**
 * The daily refresh's rule for a store nobody used: under 30 days left on the refresh token, or, when Shopify didn't
 * say how long it lasts, 60 days since the last refresh (an access token expires an hour after it, so its expiry dates it).
 */
export const dormantRefreshDue = (t: AppTokens, now: number) => t.refreshExpiresAt != null ? refreshDueSoon(t, now) : now - t.expiresAt > 60 * 86_400_000;

/**
 * What Shopify granted, held to the profile: every read asked for must be there (a write_x covers its
 * read_x), and no write scope beyond the profile's. Null when it is fine.
 */
export function grantProblem(granted: readonly string[], asked: readonly string[]): string | null {
  const bad = scopesBeyond(granted, SHOPIFY_WRITE_SCOPES);
  if (bad.length) return `Shopify granted more than OPERATOR asks for (${bad.slice(0, 6).join(", ")})`;
  const has = (s: string) => granted.includes(s) || (s.startsWith("read_") && granted.includes(`write_${s.slice(5)}`));
  const short = asked.filter((s) => !has(s));
  return short.length ? `Shopify didn't grant ${short.slice(0, 6).join(", ")}` : null;
}

/**
 * The key our Shopify server gets for an app sign-in: the store and the current access token, made in
 * integrations/mcp.ts right before each call and never kept. `shopifyKeyKind` reads it as "app".
 */
export const appKey = (shop: string, accessToken: string) => `app:${shop}:${accessToken}`;
export function parseAppKey(key: string): { shop: string; token: string } | null {
  const m = /^app:([a-z0-9][a-z0-9-]{0,60}\.myshopify\.com):([A-Za-z0-9_-]{16,300})$/.exec(key);
  return m ? { shop: m[1], token: m[2] } : null;
}

// ---- Write scopes when an action is turned on (slice 3, docs/shopify-connect.md). The install asks for reads only;
// the first time an action that needs a write scope is turned on for a store connected through the app, the owner
// goes back through Shopify's permission page for that scope. Shopify's page is the confirm; the action still has to
// be turned on by an approver's tap afterwards, and stays off until Shopify has granted the scope.

/** The write scopes each store action an approver grants (its id on the agent sheet) needs, all from the profile. Tags need both: an order's or a customer's. */
export const TOOL_SCOPES: Readonly<Record<string, readonly (typeof SHOPIFY_WRITE_SCOPES)[number][]>> = {
  [SHOPIFY_TAGS_GRANT]: ["write_orders", "write_customers"],
  [SHOPIFY_STOCK_GRANT]: ["write_inventory"],
  [SHOPIFY_COPY_GRANT]: ["write_products"],
  [SHOPIFY_SHIP_GRANT]: [SHIP_SCOPE],
  [SHOPIFY_DISCOUNT_GRANT]: [DISCOUNT_SCOPE],
  [SHOPIFY_REFUND_GRANT]: ["write_orders"],
};

/** The profile's write scopes in a grant (anything else was refused when it was kept). */
export const grantedWrites = (scopes: readonly string[]): string[] => SHOPIFY_WRITE_SCOPES.filter((s) => scopes.includes(s));

/** What a store connected through the app still lacks for this action; empty when it has it all or isn't a store action. */
export const missingWrites = (tool: string, writes: readonly string[]): string[] => (TOOL_SCOPES[tool] ?? []).filter((s) => !writes.includes(s));

/**
 * What the permission page asks for when an action needs more: the reads, the writes the store already granted (so
 * nothing is taken back) and the action's. Always inside the profile; throws for anything that isn't a store action.
 */
export function scopesToAsk(writes: readonly string[], tool: string): string[] {
  const need = TOOL_SCOPES[tool];
  if (!need) throw new Error("that isn't a store action");
  return [...new Set([...APP_READ_SCOPES, ...grantedWrites(writes), ...need])];
}

/**
 * The store actions a change turns on that Shopify hasn't granted yet: tools in `next` and not in `before`, each with the
 * scopes it lacks. `writes` is null when the store isn't connected through the app (a pasted key's scopes are its app's
 * own, checked on each call), and then nothing is held back here.
 */
export function scopeGaps(before: readonly string[], next: readonly string[], writes: readonly string[] | null): { tool: string; scopes: string[] }[] {
  if (!writes) return [];
  const had = new Set(before);
  return next.filter((t) => !had.has(t)).map((tool) => ({ tool, scopes: missingWrites(tool, writes) })).filter((g) => g.scopes.length > 0);
}

/** Where the owner goes back to after Shopify's page: a path in OPERATOR only, never another site. */
export const safeBack = (p: unknown): string | null => typeof p === "string" && /^\/(?![/\\])[A-Za-z0-9/_\-?=&%.]{0,300}$/.test(p) ? p : null;

/** OPERATOR's own link that sends the owner to Shopify's page for one action's scopes, then back. */
export const allowHref = (tool: string, back: string) => `/shopify/install?tool=${encodeURIComponent(tool)}&back=${encodeURIComponent(safeBack(back) ?? "/")}`;

/** Why a change is refused while Shopify hasn't allowed its store actions; null when nothing is held back. */
export function scopeGapWords(gaps: readonly { tool: string; scopes: readonly string[] }[], label: (tool: string) => string): string | null {
  if (!gaps.length) return null;
  const scopes = [...new Set(gaps.flatMap((g) => g.scopes))];
  return `${gaps.map((g) => label(g.tool)).join(", ")} ${gaps.length === 1 ? "needs" : "need"} Shopify to allow ${scopes.join(", ")} first. Tap ${gaps.length === 1 ? "its switch" : "each switch"} to open Shopify, then turn ${gaps.length === 1 ? "it" : "them"} on`;
}

// ---- Installs that start on Shopify (slice 4, docs/shopify-connect.md). Shopify's install opens our App URL first,
// often before anyone is signed in to OPERATOR. OAuth runs first (Shopify's rule); with nobody signed in, the callback
// keeps no token, only the store's name in a sealed cookie (a claim) for CLAIM_MINUTES. Once an owner is signed in, the
// claim page sends them through Shopify again, which skips its screen for an app already allowed, and the store is
// connected to the business they are signed in to. Opened inside Shopify admin, the App URL shows a small page.

/** How long a claim waits for its owner to sign in (a sign-in link by email can take a few minutes). */
export const CLAIM_MINUTES = 30;

/** What the claim page shows: nothing to claim, sign in first, an owner who can connect it, or someone who can't. */
export type ClaimView =
  | { kind: "expired" }
  | { kind: "signin"; shop: string }
  | { kind: "connect"; shop: string; business: string; replaces: string | null }
  | { kind: "not_owner"; shop: string; business: string };

export function claimView(shop: string | null, me: { role: string; business: string; store: string | null } | null): ClaimView {
  if (!shop || !validShop(shop)) return { kind: "expired" };
  if (!me) return { kind: "signin", shop };
  if (me.role !== "owner") return { kind: "not_owner", shop, business: me.business };
  return { kind: "connect", shop, business: me.business, replaces: me.store && me.store !== shop ? me.store : null };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Who may frame the page inside Shopify admin: that store's admin and Shopify's unified admin, nothing else. */
export const embeddedFrameAncestors = (shop: string) => {
  if (!validShop(shop)) throw new Error("not a .myshopify.com store");
  return `frame-ancestors https://${shop} https://admin.shopify.com`;
};

/**
 * The page inside Shopify admin: whether this store is connected, to which business by name, and a button that opens
 * OPERATOR in its own tab. No numbers or other business data (decided 2026-12-01). Every value is escaped.
 */
export function embeddedHtml(o: { shop: string; clientId: string; business: string | null; openUrl: string }): string {
  if (!validShop(o.shop)) throw new Error("not a .myshopify.com store");
  const on = !!o.business;
  const pill = on
    ? `<span class="pill on"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>Connected</span>`
    : `<span class="pill">Not connected</span>`;
  const ext = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/></svg>`;
  const body = on
    ? `<h2>This store is connected to ${esc(o.business!)}</h2>
<p>Your agents read orders, products and stock. Anything that changes the store waits for your OK on an approval card in OPERATOR.</p>
<div class="row"><a class="btn" href="${esc(o.openUrl)}" target="_blank" rel="noopener">Open OPERATOR ${ext}</a></div>`
    : `<h2>Finish connecting this store</h2>
<p>OPERATOR is installed, but no business has this store yet. Open OPERATOR, sign in or make your account, and pick the business it belongs to.</p>
<ol><li>Open OPERATOR (a new tab).</li><li>Sign in, or make your account.</li><li>Pick the business. Shopify won’t ask again.</li></ol>
<div class="row"><a class="btn" href="${esc(o.openUrl)}" target="_blank" rel="noopener">Open OPERATOR to finish ${ext}</a></div>`;
  const foot = on
    ? "OPERATOR opens in its own tab. To disconnect, uninstall OPERATOR from Settings, Apps; your business keeps its runs and cards."
    : "OPERATOR is free to install. Agents start with read access, and each store action asks Shopify the first time you turn it on.";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>OPERATOR</title>
<meta name="shopify-api-key" content="${esc(o.clientId)}">
<script src="https://cdn.shopify.com/shopifycloud/app-bridge.js"></script>
<style>
:root{color-scheme:light}
body{margin:0;background:#F2F2F4;color:#111114;font:15px/1.5 Inter,system-ui,-apple-system,"Segoe UI",sans-serif}
main{padding:32px 40px;display:flex;flex-direction:column;gap:20px;max-width:800px}
header{display:flex;align-items:center;gap:12px}
.logo{width:40px;height:40px;border-radius:11px;background:#111114;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700}
h1{margin:0;font-size:24px;letter-spacing:-.01em}
.pill{margin-left:auto;display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;color:#4A4A52;background:#E4E4E8;padding:6px 12px;border-radius:99px}
.pill.on{color:#2C8259;background:#E3F5EC}
.card{background:#fff;border:1px solid #EEEEF0;border-radius:20px;padding:28px;display:flex;flex-direction:column;gap:16px;max-width:720px}
h2{margin:0;font-size:20px}
p{margin:0;color:#4A4A52}
ol{margin:0;padding-left:20px;font-size:14px;line-height:1.7;color:#4A4A52}
.row{display:flex;gap:10px;flex-wrap:wrap}
.btn{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 18px;border-radius:12px;background:#111114;color:#fff;font-weight:600;font-size:14px;text-decoration:none}
.btn:hover{background:#2B2B30}
.foot{font-size:13px;color:#6B6B74;max-width:720px}
@media (max-width:600px){main{padding:20px 16px}}
</style></head>
<body><main>
<header><div class="logo" aria-hidden="true">O</div><h1>OPERATOR</h1>${pill}</header>
<section class="card">${body}</section>
<p class="foot">${foot}</p>
</main></body></html>`;
}
