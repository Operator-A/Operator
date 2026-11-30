// Sign in with Shopify (one-click Shopify connect, slice 1, docs/shopify-connect.md): `npm run check:shopify-oauth`.
// No network, no database: the pure rules (Shopify's signature, the store, the permission page, the token
// replies, the grant held to the Shopify profile, the one-call key) plus static checks on the wiring.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  APP_READ_SCOPES, INSTALL_MAX_AGE_S, appKey, appNeedsRefresh, appTokensOf, authorizeUrl, checkShopifySigned, grantProblem, hmacOk, parseAppKey,
  refreshDueSoon, signedMessage, validShop,
} from "../core/shopify-oauth-rules";
import { shopifyKeyKind } from "../core/shopify-rules";
import { SHOPIFY_WRITE_SCOPES } from "../core/shopify-actions";

const SECRET = "test_app_secret_0123456789";
const sign = (q: URLSearchParams) => createHmac("sha256", SECRET).update(signedMessage(q.entries())).digest("hex");
const now = 1_796_000_000;

// ---- the store: only a .myshopify.com host
for (const ok of ["harbor-candles.myshopify.com", "a.myshopify.com", "store1.myshopify.com"]) assert.ok(validShop(ok), ok);
for (const bad of ["evil.com", "harbor.myshopify.com.evil.com", "https://harbor.myshopify.com", "-x.myshopify.com", "Harbor.myshopify.com", "harbor.myshopify.com/admin", "", null, 3, "a b.myshopify.com", `${"a".repeat(70)}.myshopify.com`])
  assert.ok(!validShop(bad), String(bad));

// ---- Shopify's signature: sorted query without hmac, HMAC-SHA256 hex, constant-time compare
{
  const q = new URLSearchParams({ shop: "harbor-candles.myshopify.com", timestamp: String(now), host: "YWRtaW4uc2hvcGlmeS5jb20", code: "abc" });
  assert.equal(signedMessage(q.entries()), `code=abc&host=YWRtaW4uc2hvcGlmeS5jb20&shop=harbor-candles.myshopify.com&timestamp=${now}`, "sorted, k=v joined by &");
  q.set("hmac", sign(q));
  assert.equal(signedMessage(q.entries()).includes("hmac"), false, "hmac is never part of what is signed");
  assert.ok(hmacOk(q.entries(), q.get("hmac"), SECRET));
  assert.ok(hmacOk(q.entries(), q.get("hmac")!.toUpperCase(), SECRET), "hex case doesn't matter");
  assert.ok(!hmacOk(q.entries(), q.get("hmac"), "another_secret_0123456789"), "another app's secret fails");
  assert.ok(!hmacOk(q.entries(), q.get("hmac"), ""), "no secret, no pass");
  assert.ok(!hmacOk(q.entries(), null, SECRET) && !hmacOk(q.entries(), "zz", SECRET) && !hmacOk(q.entries(), "ab".repeat(31), SECRET), "missing or malformed fails");
  const tampered = new URLSearchParams(q); tampered.set("shop", "other.myshopify.com");
  assert.ok(!hmacOk(tampered.entries(), q.get("hmac"), SECRET), "a changed store fails");

  // a signed install request: store, signature and age
  assert.deepEqual(checkShopifySigned(q, SECRET, now + 10), { shop: "harbor-candles.myshopify.com" });
  assert.ok("problem" in checkShopifySigned(q, SECRET, now + INSTALL_MAX_AGE_S + 1), "too old");
  assert.ok("problem" in checkShopifySigned(q, SECRET, now - 400), "from the future");
  assert.ok("problem" in checkShopifySigned(tampered, SECRET, now), "unsigned store");
  const badShop = new URLSearchParams({ shop: "evil.com", timestamp: String(now) }); badShop.set("hmac", sign(badShop));
  assert.ok("problem" in checkShopifySigned(badShop, SECRET, now), "signed but not a store host");
  const noTs = new URLSearchParams({ shop: "harbor-candles.myshopify.com" }); noTs.set("hmac", sign(noTs));
  assert.ok("problem" in checkShopifySigned(noTs, SECRET, now), "no timestamp");
}

// ---- the permission page: the store's own host, read scopes only
{
  const u = new URL(authorizeUrl("harbor-candles.myshopify.com", { clientId: "cid", scopes: APP_READ_SCOPES, redirectUri: "https://www.example.com/shopify/callback", state: "st8" }));
  assert.equal(u.origin + u.pathname, "https://harbor-candles.myshopify.com/admin/oauth/authorize");
  assert.equal(u.searchParams.get("client_id"), "cid");
  assert.equal(u.searchParams.get("state"), "st8");
  assert.equal(u.searchParams.get("redirect_uri"), "https://www.example.com/shopify/callback");
  assert.deepEqual(u.searchParams.get("scope")!.split(","), [...APP_READ_SCOPES]);
  assert.equal(u.searchParams.has("grant_options[]"), false, "offline token: no per-user grant");
  assert.throws(() => authorizeUrl("evil.com", { clientId: "c", scopes: [], redirectUri: "x", state: "s" }));
}
for (const s of APP_READ_SCOPES) assert.ok(s.startsWith("read_"), `the install asks for reads only (${s})`);

// ---- token replies: an expiring offline pair, or nothing
{
  const t0 = 1_000_000;
  const t = appTokensOf({ access_token: "shpat_" + "a".repeat(32), refresh_token: "shprt_" + "b".repeat(32), expires_in: 3600, refresh_token_expires_in: 7_776_000, scope: "read_orders,read_products" }, t0)!;
  assert.equal(t.expiresAt, t0 + 3_600_000);
  assert.equal(t.refreshExpiresAt, t0 + 7_776_000_000);
  assert.deepEqual(t.scopes, ["read_orders", "read_products"]);
  assert.equal(appTokensOf({ access_token: "shpat_" + "a".repeat(32), scope: "read_orders" }, t0), null, "a non-expiring token is refused: public apps must use expiring ones");
  assert.equal(appTokensOf({ access_token: "shpat_" + "a".repeat(32), refresh_token: "shprt_" + "b".repeat(32) }, t0), null, "no expiry, not kept");
  assert.equal(appTokensOf({ access_token: "x y", refresh_token: "shprt_" + "b".repeat(32), expires_in: 3600 }, t0), null);
  assert.equal(appTokensOf(null, t0), null);
  assert.ok(!appNeedsRefresh(t, t0 + 3_500_000) && appNeedsRefresh(t, t0 + 3_550_000), "renewed a minute before the hour");
  assert.ok(!refreshDueSoon(t, t0 + 59 * 86_400_000) && refreshDueSoon(t, t0 + 61 * 86_400_000), "a dormant store is renewed before 90 days run out");
}

// ---- the grant, held to the Shopify profile
assert.equal(grantProblem([...APP_READ_SCOPES], APP_READ_SCOPES), null);
assert.equal(grantProblem([...APP_READ_SCOPES, ...SHOPIFY_WRITE_SCOPES], APP_READ_SCOPES), null, "profile write scopes may be there");
assert.equal(grantProblem(["write_orders", ...APP_READ_SCOPES.filter((s) => s !== "read_orders")], APP_READ_SCOPES), null, "write_orders covers read_orders");
assert.match(grantProblem([...APP_READ_SCOPES, "write_themes"], APP_READ_SCOPES) ?? "", /more than OPERATOR asks for \(write_themes\)/);
assert.match(grantProblem([...APP_READ_SCOPES, "write_gift_cards", "write_price_rules"], APP_READ_SCOPES) ?? "", /write_gift_cards/);
assert.match(grantProblem(["read_orders"], APP_READ_SCOPES) ?? "", /didn't grant read_products/);

// ---- the one-call key: made from the vault's tokens, never pasted
{
  const k = appKey("harbor-candles.myshopify.com", "shpat_" + "c".repeat(32));
  assert.equal(shopifyKeyKind(k), "app");
  assert.deepEqual(parseAppKey(k), { shop: "harbor-candles.myshopify.com", token: "shpat_" + "c".repeat(32) });
  assert.equal(parseAppKey("app:evil.com:" + "c".repeat(32)), null);
  assert.equal(shopifyKeyKind("app:evil.com:" + "c".repeat(32)), null);
  assert.equal(shopifyKeyKind("shpat_" + "a1".repeat(16)), "token", "pasted tokens still work");
}

// ---- wiring
const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const mcp = read("integrations/mcp.ts");
assert.match(mcp, /shopify: \{ server: shopifyServer, looksRight: \(k\) => \{ const kind = shopifyKeyKind\(k\); return kind === "token" \|\| kind === "secret"; \}/, "an app key can't be pasted");
assert.match(mcp, /grantProblem\(tokens\.scopes, APP_READ_SCOPES\)/, "the grant is checked before it is kept");
assert.match(mcp, /checkShopifyApp\(appKey\(p\.shop, tokens\.accessToken\), p\.shop\)/, "the store and scopes are read back from Shopify before it is kept");
assert.match(mcp, /signed\.shop !== p\.shop \|\| q\.get\("state"\) !== p\.state/, "state and store match the sign-in started here");
assert.ok(!/shopifyAppSecret[^\n]*seal\(/.test(mcp) && !/kind: "shopify_app"[^\n]*(accessToken|refreshToken|shopifyAppSecret)/.test(mcp), "the pending cookie holds no token or secret");
const api = read("integrations/shopify-api.ts");
assert.match(api, /expiring: "1"/, "the code is traded for an expiring token");
assert.match(api, /if \(!validShop\(shop\)\) throw new Error\("not a \.myshopify\.com store"\);\n  const res = await fetch\(`https:\/\/\$\{shop\}\/admin\/oauth\/access_token`/, "a token request goes only to a checked store host");
assert.equal((api.match(/redirect: "error"/g) ?? []).length >= 3, true, "token requests never follow a redirect");
assert.ok(!/from "\.\/shopify-api"/.test(mcp), "only integrations/shopify-server.ts imports the Shopify API file");
const install = read("app/shopify/install/route.ts"), callback = read("app/shopify/callback/route.ts");
for (const [n, f] of [["install", install], ["callback", callback]] as const) {
  assert.match(f, /memberFromCookie/, `${n}: signed in`);
  assert.match(f, /atLeast\(me\.role, "owner"\)/, `${n}: owners only`);
}
assert.match(install, /shopifySignedShop\(q\)/, "a request naming a store must be signed by Shopify");
assert.match(callback, /finishShopifyApp\(/);
const env = read("core/env.ts");
assert.match(env, /shopifyAppPublic: v\("SHOPIFY_APP_PUBLIC"\) === "1"/, "the button stays hidden until the app is approved");

console.log("check:shopify-oauth ok");
