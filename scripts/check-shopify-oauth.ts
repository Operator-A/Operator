// Sign in with Shopify (one-click Shopify connect, slice 1, docs/shopify-connect.md): `npm run check:shopify-oauth`.
// No network, no database: the pure rules (Shopify's signature, the store, the permission page, the token
// replies, the grant held to the Shopify profile, the one-call key) plus static checks on the wiring.
// Slice 3: the write scopes each store action needs, what the permission page asks for, the change held back until
// Shopify allows it, the way back into OPERATOR only, and every place an action is turned on checking it.
// Slice 5b: Make my account opens the no-code sign-up from the claim (hosted edition), and connecting may go on to approve.
// Slice 4: the claim page's states, the page inside Shopify admin (escaped, framed only by that store's admin, no
// numbers), no token kept for an install with nobody signed in, and /shopify/ open to the signed-out.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  APP_READ_SCOPES, INSTALL_MAX_AGE_S, appKey, appNeedsRefresh, appTokensOf, authorizeUrl, checkShopifySigned, grantProblem, hmacOk, parseAppKey,
  refreshDueSoon, signedMessage, validShop,
  TOOL_SCOPES, allowHref, CLAIM_MINUTES, claimView, embeddedFrameAncestors, embeddedHtml, grantedWrites, missingWrites, safeBack, scopeGapWords, scopeGaps, scopesToAsk,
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

// ---- slice 3: write scopes when an action is turned on
// every store action an approver may grant has its scopes, all inside the profile, and nothing else is listed
const catalogSrc = read("core/tools/catalog.ts"), actionsSrc = read("core/shopify-actions.ts");
const grantNames = [...catalogSrc.matchAll(/id: (SHOPIFY_[A-Z]+_GRANT), label/g)].map((m) => m[1]);
assert.equal(grantNames.length, 6, "the catalog's six Shopify actions an approver grants");
const storeActions = grantNames.map((n) => new RegExp(`export const ${n} = "([a-z_]+)"`).exec(actionsSrc)![1]).sort();
assert.deepEqual(Object.keys(TOOL_SCOPES).sort(), storeActions, "TOOL_SCOPES names exactly the Shopify actions an approver grants");
for (const [tool, need] of Object.entries(TOOL_SCOPES)) {
  assert.ok(need.length > 0, tool);
  for (const s of need) assert.ok((SHOPIFY_WRITE_SCOPES as readonly string[]).includes(s), `${tool}: ${s} is a profile write scope`);
}
assert.deepEqual(grantedWrites(["read_orders", "write_orders", "write_themes", "write_discounts"]), ["write_orders", "write_discounts"], "only the profile's writes count");
assert.deepEqual(missingWrites("shopify_tag", ["write_orders"]), ["write_customers"], "tags need both an order's and a customer's scope");
assert.deepEqual(missingWrites("shopify_tag", ["write_orders", "write_customers"]), []);
assert.deepEqual(missingWrites("shopify_refund", []), ["write_orders"]);
assert.deepEqual(missingWrites("shopify_open_orders", []), [], "a read needs no write scope");
// the permission page: the reads, what was granted (nothing taken back) and the action's, never beyond the profile
for (const tool of Object.keys(TOOL_SCOPES)) for (const had of [[], ["write_orders"], [...SHOPIFY_WRITE_SCOPES]]) {
  const ask = scopesToAsk([...had, "write_themes"], tool);
  for (const r of APP_READ_SCOPES) assert.ok(ask.includes(r), `${tool}: asks ${r}`);
  for (const h of had) assert.ok(ask.includes(h), `${tool}: keeps ${h}`);
  for (const n of TOOL_SCOPES[tool]) assert.ok(ask.includes(n), `${tool}: asks ${n}`);
  assert.equal(new Set(ask).size, ask.length, "no scope twice");
  assert.equal(grantProblem(ask, ask), null, `${tool}: what is asked is always inside the profile`);
  assert.ok(!ask.includes("write_themes"), "a scope outside the profile is never asked for");
}
assert.throws(() => scopesToAsk([], "shopify_open_orders"), /isn't a store action/);
assert.throws(() => scopesToAsk([], "mercury_attach"), /isn't a store action/);
// Shopify must grant what the action asked for, or nothing is kept
assert.match(grantProblem([...APP_READ_SCOPES, "write_orders"], scopesToAsk([], "shopify_tag")) ?? "", /didn't grant write_customers/);
// the change held back: only actions newly turned on, only for a store connected through the app
assert.deepEqual(scopeGaps([], ["shopify_tag", "shopify_open_orders"], ["write_orders"]), [{ tool: "shopify_tag", scopes: ["write_customers"] }]);
assert.deepEqual(scopeGaps(["shopify_tag"], ["shopify_tag"], []), [], "an action already on isn't held back by an unrelated save");
assert.deepEqual(scopeGaps([], ["shopify_tag", "shopify_stock"], null), [], "a pasted key's scopes are checked on each call instead");
assert.deepEqual(scopeGaps([], ["shopify_stock"], ["write_inventory"]), []);
assert.equal(scopeGapWords([], (t) => t), null);
assert.match(scopeGapWords([{ tool: "shopify_stock", scopes: ["write_inventory"] }], () => "Set a stock count") ?? "", /^Set a stock count needs Shopify to allow write_inventory first\. Tap its switch/);
// the way back: a path in OPERATOR only
for (const ok of ["/dept/ops?tab=agents&agent=morgan&edit=1", "/connections?c=shopify", "/"]) assert.equal(safeBack(ok), ok, ok);
for (const bad of ["https://evil.com", "//evil.com", "/\\evil.com", "javascript:alert(1)", "dept/x", "/a b", "/x\nSet-Cookie:", 3, null, `/${"a".repeat(400)}`]) assert.equal(safeBack(bad), null, String(bad));
assert.equal(allowHref("shopify_tag", "//evil.com"), "/shopify/install?tool=shopify_tag&back=%2F");
assert.equal(allowHref("shopify_tag", "/dept/ops?tab=agents&agent=a"), "/shopify/install?tool=shopify_tag&back=%2Fdept%2Fops%3Ftab%3Dagents%26agent%3Da");

// ---- slice 3 wiring
assert.match(install, /startShopifyScopes\(tool, redirectUri, backPath\)/, "a store action's page goes through startShopifyScopes");
assert.match(install, /const backPath = tool \? safeBack\(q\.get\("back"\)\) : null/, "the way back is checked before it is used");
assert.match(callback, /if \(done\.back\) back = new URL\(done\.back, req\.url\)/);
assert.match(mcp, /back: safeBack\(o\.back\)/, "the sealed cookie carries a checked path");
assert.match(mcp, /return \{ shop: p\.shop, name: who\.name, back: safeBack\(p\.back\) \}/, "and it is checked again on the way back");
assert.match(mcp, /grantProblem\(tokens\.scopes, p\.scopes \?\? APP_READ_SCOPES\)/, "Shopify must grant what was asked, read scopes by default");
assert.match(mcp, /writes: writes\.join\(","\)/, "the granted writes ride on the connection row");
assert.match(mcp, /if \(!r\?\.secret \|\| r\.paused_at \|\| st\.via !== "app"/, "only a live app sign-in counts as granting anything");
const actions = read("dashboard/actions.ts"), proposalActions = read("dashboard/proposalActions.ts");
assert.match(actions, /export async function saveSpec[\s\S]*?shopifyScopeProblem\(base\?\.spec\.tools \?\? \[\], got\.spec\.tools, toolLabel\)[\s\S]*?saveSpecVersion\(/, "a draft that turns on a store action Shopify hasn't allowed isn't saved");
assert.match(actions, /export async function goLive[\s\S]*?shopifyScopeProblem\(now\?\.spec\.tools \?\? \[\], target\.spec\.tools, toolLabel\)[\s\S]*?activateSpecVersion\(/, "nor put live");
assert.match(actions, /export async function createAgentByHand[\s\S]*?shopifyScopeProblem\(\[\], f\.tools, toolLabel\)[\s\S]*?createBuiltAgent\(/, "nor given to a new agent");
assert.match(proposalActions, /export async function hireInChat[\s\S]*?shopifyScopeProblem\(\[\], asked,[\s\S]*?acceptProposal\(/, "nor to a hire");
for (const f of ["dashboard/agentPage.ts", "dashboard/hireCards.ts"]) assert.match(read(f), /missingWrites\(/, `${f}: shows which actions Shopify hasn't allowed`);
const server = read("integrations/shopify-server.ts");
assert.match(server, /shopifyKeyKind\(key\) === "app"\n  \? `Shopify hasn't allowed \$\{need\} for OPERATOR yet/, "an app-connected store is told to allow it from the switch, not the Dev Dashboard");

// ---- slice 4: installs that start on Shopify
assert.equal(CLAIM_MINUTES, 30);
assert.deepEqual(claimView(null, null), { kind: "expired" });
assert.deepEqual(claimView("evil.com", null), { kind: "expired" }, "a claim names a .myshopify.com store or nothing");
assert.deepEqual(claimView("harbor.myshopify.com", null), { kind: "signin", shop: "harbor.myshopify.com" });
assert.deepEqual(claimView("harbor.myshopify.com", { role: "approver", business: "B", store: null }), { kind: "not_owner", shop: "harbor.myshopify.com", business: "B" }, "only an owner connects");
assert.deepEqual(claimView("harbor.myshopify.com", { role: "owner", business: "B", store: null }), { kind: "connect", shop: "harbor.myshopify.com", business: "B", replaces: null });
assert.deepEqual(claimView("harbor.myshopify.com", { role: "owner", business: "B", store: "harbor.myshopify.com" }), { kind: "connect", shop: "harbor.myshopify.com", business: "B", replaces: null });
assert.equal((claimView("harbor.myshopify.com", { role: "owner", business: "B", store: "other.myshopify.com" }) as { replaces: string | null }).replaces, "other.myshopify.com", "another store on the business is named, not replaced");
assert.equal(embeddedFrameAncestors("harbor.myshopify.com"), "frame-ancestors https://harbor.myshopify.com https://admin.shopify.com");
assert.throws(() => embeddedFrameAncestors("evil.com"));
const page = embeddedHtml({ shop: "harbor.myshopify.com", clientId: "abc123", business: `<script>alert("x")</script> & Co`, openUrl: "https://example.test/" });
assert.ok(!page.includes("<script>alert"), "the business's name is escaped");
assert.match(page, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt; &amp; Co/);
assert.match(page, /<meta name="shopify-api-key" content="abc123">/);
assert.match(page, /<script src="https:\/\/cdn\.shopify\.com\/shopifycloud\/app-bridge\.js"><\/script>/, "App Bridge from Shopify's CDN");
assert.match(page, /Connected/);
assert.match(page, /target="_blank" rel="noopener"/, "OPERATOR opens in its own tab");
const notYet = embeddedHtml({ shop: "harbor.myshopify.com", clientId: "abc123", business: null, openUrl: "https://example.test/shopify/install?shop=harbor.myshopify.com" });
assert.match(notYet, /Not connected/);
assert.match(notYet, /Open OPERATOR to finish/);
assert.match(notYet, /href="https:\/\/example\.test\/shopify\/install\?shop=harbor\.myshopify\.com"/);
for (const p of [page, notYet]) assert.ok(!/\$\d|\d+\s+(cards?|orders?|of \d)|revenue|min ago/i.test(p), "no numbers or business data inside Shopify (decided 2026-12-01)");
assert.throws(() => embeddedHtml({ shop: "evil.com", clientId: "x", business: null, openUrl: "/" }));

// ---- slice 4 wiring
assert.match(install, /if \(q\.get\("embedded"\) === "1" && q\.has\("hmac"\) && !tool\) return embedded\(req, q\)/, "the page inside Shopify admin answers only a signed request");
assert.match(install, /const signed = shopifySignedShop\(q\);\n  if \("problem" in signed\) return new NextResponse\("Open OPERATOR from Shopify admin, Apps\.", \{ status: 401/);
assert.match(install, /"content-security-policy": embeddedFrameAncestors\(shop\)/, "framed only by that store's admin");
assert.match(install, /startShopifyApp\(shop, redirectUri, \{ claim: true \}\)/, "with nobody signed in, OAuth still runs first");
// slice 5b: Make my account from a claim opens the no-code sign-up under /shopify (where the claim cookie is sent), only in
// the hosted edition; the cookie stays on /shopify; a store connected to a business billed through Shopify goes on to approve
{
  const claimPage = read("app/shopify/claim/page.tsx");
  assert.match(claimPage, /const signup = !!\(extensions\.SignupPage && extensions\.shopifyBilling\)/);
  assert.match(claimPage, /\{signup && <a className="claim-btn" href="\/shopify\/signup">Make my account<\/a>\}/);
  assert.ok(!/\/signup\?next/.test(claimPage), "no longer the code sign-up");
  assert.match(callback, /path: "\/shopify"/, "the claim cookie is sent only under /shopify");
  assert.match(callback, /if \(next\) back = new URL\(next, req\.url\)/);
}
assert.match(callback, /if \(shopifyPendingIsClaim\(pending\)\) return claim\(req, pending\)/);
assert.match(mcp, /export function finishShopifyClaim[\s\S]*?shopifySignedShop\(q\)[\s\S]*?q\.get\("state"\) !== p\.state[\s\S]*?return \{ shop: p\.shop, claim: seal\(/, "a claim is checked like a sign-in");
const claimFn = mcp.slice(mcp.indexOf("export function finishShopifyClaim"), mcp.indexOf("export function readShopifyClaim"));
assert.ok(!/appTradeCode|store\(|tokens/.test(claimFn), "a claim trades no code and keeps no token");
assert.match(mcp, /if \(p\.claim\) throw new Error/, "a claim's state can't finish a sign-in that keeps tokens");
const proxy = read("proxy.ts");
assert.match(proxy, /auth\/\|shopify\/\|/, "/shopify/ is open to the signed-out; each route checks for itself");
const claimPage = read("app/shopify/claim/page.tsx"), claimActions = read("app/shopify/claim/actions.ts");
assert.match(claimPage, /readShopifyClaim\(jar\.get\(SHOPIFY_CLAIM_COOKIE\)\?\.value\)/);
assert.match(claimPage, /\/shopify\/install\?shop=\$\{encodeURIComponent\(v\.shop\)\}/, "Connect goes back through Shopify as the owner");
assert.ok(!/membershipsOf/.test(claimPage + claimActions), "the claim page reads no other business: the sign-in's own picker chooses");
assert.match(claimActions, /await asRole\("viewer"\)/);

console.log("check:shopify-oauth ok");
