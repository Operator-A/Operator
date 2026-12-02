import "server-only";
// Shopify's Admin GraphQL API for our own Shopify MCP server (docs/mcp-everywhere.md, slice 7).
// Every call takes the pasted key as an argument: integrations/mcp.ts opens it from the token vault
// for each call. Only the documents listed in core/shopify-queries.ts run here, each checked to be a single
// query first, plus the fixed store actions in core/shopify-actions.ts, each checked to be one of them.
// Only integrations/shopify-server.ts imports this (lint enforces it).
import { createHash } from "node:crypto";
import { env } from "@/core/env";
import { settings } from "@/core/settings";
import { WHO, assertReadOnly, shopifyKeyKind } from "@/core/shopify-queries";
import { assertFixedMutation } from "@/core/shopify-actions";
import { assertBillingDoc } from "@/core/shopify-billing";
import { appTokensOf, parseAppKey, validShop, type AppTokens } from "@/core/shopify-oauth-rules";

const TIMEOUT_MS = 25_000;
// the store and the app's client id are the business's own (Settings), not the app's
const savedDomain = async () => {
  const d = (await settings()).shopifyDomain ?? "";
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(d)) throw new Error("set the Shopify store (its .myshopify.com address) on Settings > Where things go");
  return d;
};
// an app sign-in names its store (checked when it was granted); a pasted key uses the store on Settings
const domain = async (key: string) => parseAppKey(key)?.shop ?? savedDomain();

// a client secret is traded for a short-lived token (client credentials grant), kept per instance by the secret's hash
const cache = new Map<string, { token: string; exp: number }>();
async function tokenFor(key: string, fresh = false): Promise<string> {
  const kind = shopifyKeyKind(key);
  if (kind === "token") return key;
  if (kind === "app") return parseAppKey(key)!.token;
  if (kind !== "secret") throw new Error("Shopify key isn't an Admin API access token or a client secret");
  const clientId = (await settings()).shopifyClientId;
  if (!clientId) throw new Error("paste the app's Client ID with its Secret on Connections > Shopify");
  const h = createHash("sha256").update(key).digest("base64url");
  const c = cache.get(h);
  if (!fresh && c && c.exp > Date.now() + 60_000) return c.token;
  const res = await fetch(`https://${await savedDomain()}/admin/oauth/access_token`, {
    method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: clientId, client_secret: key }),
  });
  if (!res.ok) throw new Error(`Shopify ${res.status === 400 || res.status === 401 ? 401 : res.status}: the key wasn't accepted for a token`);
  const j = await res.json() as { access_token?: string; expires_in?: number };
  if (!j.access_token) throw new Error("Shopify 401: no token came back");
  cache.set(h, { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 });
  return j.access_token;
}

async function post<T>(shop: string, token: string, query: string, variables: Record<string, unknown>): Promise<T> {
  const res = await fetch(`https://${shop}/admin/api/${env.shopifyApiVersion}/graphql.json`, {
    method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "Content-Type": "application/json", Accept: "application/json", "X-Shopify-Access-Token": token },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`Shopify ${res.status}: ${(await res.text().catch(() => "")).slice(0, 160)}`);
  const json = await res.json() as { data?: T; errors?: unknown };
  if (json.errors) {
    const msg = Array.isArray(json.errors) ? json.errors.map((e: { message?: string }) => e.message).filter(Boolean).join("; ") : "";
    throw new Error(`Shopify GraphQL error${msg ? `: ${msg.slice(0, 200)}` : ""}`);
  }
  return json.data as T;
}

/** Runs one read query with the pasted key. A token issued earlier is renewed once if Shopify refuses it. */
export async function shopifyQuery<T>(key: string, doc: string, variables: Record<string, unknown>): Promise<T> {
  assertReadOnly(doc);
  return withRenewal(key, (shop, token) => post<T>(shop, token, doc, variables));
}

/** Runs one of the fixed store actions (core/shopify-actions.ts) with the pasted key. Nothing else can change the store. */
export async function shopifyMutate<T>(key: string, doc: string, variables: Record<string, unknown>): Promise<T> {
  assertFixedMutation(doc);
  return withRenewal(key, (shop, token) => post<T>(shop, token, doc, variables));
}

/**
 * OPERATOR's own billing (slice 5a, core/shopify-billing.ts): one of its four fixed documents, only with an app sign-in
 * (the charge is on OPERATOR's app, so a pasted key of the business's own app never reaches it). Never an agent action.
 */
export async function shopifyBillingCall<T>(key: string, doc: string, variables: Record<string, unknown>): Promise<T> {
  assertBillingDoc(doc);
  const app = parseAppKey(key);
  if (!app) throw new Error("OPERATOR's billing runs only on a store connected through OPERATOR's Shopify app");
  return post<T>(app.shop, app.token, doc, variables);
}

async function withRenewal<T>(key: string, run: (shop: string, token: string) => Promise<T>): Promise<T> {
  const shop = await domain(key);
  try {
    return await run(shop, await tokenFor(key));
  } catch (e) {
    if (shopifyKeyKind(key) !== "secret" || !/^Shopify 401\b|access denied/i.test(e instanceof Error ? e.message : "")) throw e;
    return run(shop, await tokenFor(key, true));
  }
}

/** Which shop a key opens and every scope its app was granted. */
export async function whoIs(key: string): Promise<{ name: string; domain: string; scopes: string[] }> {
  const r = await shopifyQuery<{ shop: { name: string; myshopifyDomain: string }; currentAppInstallation: { accessScopes: { handle: string }[] } }>(key, WHO, {});
  return { name: r.shop.name, domain: r.shop.myshopifyDomain, scopes: r.currentAppInstallation.accessScopes.map((s) => s.handle) };
}

// ---- Sign in with Shopify (one-click Shopify connect, slice 1): OPERATOR's own app's token requests.
// The app's client id and secret come from Vercel (env), never the vault or a cookie; the store was checked
// (core/shopify-oauth-rules.ts validShop) before anything is sent; nothing here follows a redirect.

async function appTokenRequest(shop: string, form: Record<string, string>): Promise<{ status: number; tokens: AppTokens | null }> {
  if (!env.shopifyAppClientId || !env.shopifyAppSecret) throw new Error("set SHOPIFY_APP_CLIENT_ID and SHOPIFY_APP_SECRET in Vercel (OPERATOR's Shopify app) first");
  if (!validShop(shop)) throw new Error("not a .myshopify.com store");
  const res = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ client_id: env.shopifyAppClientId, client_secret: env.shopifyAppSecret, ...form }),
  });
  const j = res.ok ? await res.json().catch(() => null) : null;
  return { status: res.status, tokens: j ? appTokensOf(j, Date.now()) : null };
}

/** Trades the code from Shopify's permission page for an expiring offline token pair. */
export async function appTradeCode(shop: string, code: string): Promise<AppTokens> {
  if (!/^[A-Za-z0-9_-]{8,200}$/.test(code)) throw new Error("Shopify's code isn't one");
  const r = await appTokenRequest(shop, { code, expiring: "1" });
  if (!r.tokens) throw new Error(`Shopify didn't hand over an expiring token (${r.status})`);
  return r.tokens;
}

/** A new token pair for an old one. Shopify 401 means the refresh token is dead: the owner signs in again. */
export async function appRefresh(shop: string, refreshToken: string, scopesBefore: readonly string[]): Promise<AppTokens> {
  const r = await appTokenRequest(shop, { grant_type: "refresh_token", refresh_token: refreshToken });
  if (!r.tokens) throw new Error(`Shopify ${r.status === 400 || r.status === 401 ? 401 : r.status}: the sign-in couldn't be renewed`);
  return r.tokens.scopes.length ? r.tokens : { ...r.tokens, scopes: [...scopesBefore] };
}
