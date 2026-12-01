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
import { SHOPIFY_WRITE_SCOPES } from "@/core/shopify-actions";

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
