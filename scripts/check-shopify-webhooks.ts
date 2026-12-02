// OPERATOR's Shopify app webhooks and the daily refresh (one-click Shopify connect, slice 2, docs/shopify-connect.md).
// Run: npm run check:shopify-webhooks. No network, no database: the webhook rules plus static checks on the wiring.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { MAX_ORDER_IDS, dataRequestText, privacyDedupe, readPrivacyPayload, readWebhook, redactPattern, shopifyId, webhookHmacOk } from "../core/shopify-webhook-rules";
import { dormantRefreshDue, type AppTokens } from "../core/shopify-oauth-rules";
import { JOB_KINDS } from "../core/job-rules";

const SECRET = "test_app_secret_0123456789";
const sign = (b: string, k = SECRET) => createHmac("sha256", k).update(b, "utf8").digest("base64");
const SHOP = "harbor-candles.myshopify.com";

// ---- Shopify's signature on the raw body
{
  const body = JSON.stringify({ shop_id: 1, shop_domain: SHOP });
  assert.ok(webhookHmacOk(body, sign(body), SECRET));
  assert.ok(!webhookHmacOk(body + " ", sign(body), SECRET), "a changed body fails");
  assert.ok(!webhookHmacOk(body, sign(body, "another_secret_0123456789"), SECRET), "another app's secret fails");
  assert.ok(!webhookHmacOk(body, sign(body), ""), "no secret, no pass");
  assert.ok(!webhookHmacOk(body, sign(body), undefined));
  assert.ok(!webhookHmacOk(body, null, SECRET) && !webhookHmacOk(body, "abc", SECRET) && !webhookHmacOk(body, "A".repeat(43) + "=", SECRET), "missing or malformed fails");
}

// ---- ids: Shopify numbers only
assert.equal(shopifyId(7_015_993_524_480), "7015993524480");
assert.equal(shopifyId("7015993524480"), "7015993524480");
for (const bad of [0, -1, 1.5, "12a", "", null, undefined, "0123", "1".repeat(21), {}]) assert.equal(shopifyId(bad), null, String(bad));

// ---- reading a webhook: the store from the header, ids only, never an email
assert.deepEqual(readWebhook("app/uninstalled", SHOP, { id: 1, name: "Harbor", email: "owner@example.com" }), { topic: "app/uninstalled", shop: SHOP });
assert.deepEqual(readWebhook("shop/redact", SHOP, { shop_id: 9, shop_domain: SHOP }), { topic: "shop/redact", shop: SHOP });
const redact = readWebhook("customers/redact", SHOP, { shop_domain: SHOP, customer: { id: 7015993524480, email: "jo@example.com", phone: "555" }, orders_to_redact: [5501, "5502", "x", 5501] });
assert.deepEqual(redact, { topic: "customers/redact", shop: SHOP, customer: "7015993524480", orders: ["5501", "5502"] }, "ids kept, duplicates and junk dropped, no email or phone");
assert.ok(!JSON.stringify(redact).includes("@"), "nothing personal is read");
const dr = readWebhook("customers/data_request", SHOP, { shop_domain: SHOP, customer: { id: 7015993524480 }, orders_requested: [5501], data_request: { id: 9999 } });
assert.deepEqual(dr, { topic: "customers/data_request", shop: SHOP, customer: "7015993524480", orders: ["5501"], request: "9999" });
assert.equal(readWebhook("orders/create", SHOP, {}), null, "a topic OPERATOR doesn't act on");
assert.equal(readWebhook("customers/redact", "evil.com", { customer: { id: 7015993524480 } }), null, "the header must name a store");
assert.equal(readWebhook("customers/redact", SHOP, { shop_domain: "other.myshopify.com", customer: { id: 7015993524480 } }), null, "a body naming another store is refused");
assert.equal(readWebhook("customers/redact", SHOP, { customer: { id: "jo@example.com" } }), null, "no customer id, nothing to do");
assert.equal(readWebhook("customers/redact", SHOP, null), null);
assert.equal((readWebhook("customers/redact", SHOP, { customer: { id: 7015993524480 }, orders_to_redact: Array.from({ length: 400 }, (_, i) => 1_000_000 + i) }) as { orders: string[] }).orders.length, MAX_ORDER_IDS, "orders are capped");

// ---- a job's payload is read again by the worker
assert.deepEqual(readPrivacyPayload({ ...redact }), redact);
assert.deepEqual(readPrivacyPayload({ ...dr }), dr);
assert.deepEqual(readPrivacyPayload({ topic: "shop/redact", shop: SHOP }), { topic: "shop/redact", shop: SHOP });
assert.equal(readPrivacyPayload({ topic: "app/uninstalled", shop: SHOP }), null, "the uninstall isn't a job");
assert.equal(readPrivacyPayload({ topic: "customers/redact", shop: SHOP, customer: "x" }), null);
assert.equal(readPrivacyPayload(null), null);
assert.equal(privacyDedupe("b54557e4-bdd9-4b37-8a5f-bf7d70bcd043", redact as never), "shopify:customers/redact:b54557e4-bdd9-4b37-8a5f-bf7d70bcd043", "Shopify's retry of one delivery is one job");
assert.equal(privacyDedupe("bad id!", redact as never), `shopify:customers/redact:${SHOP}:7015993524480`);

// ---- the redact pattern: the customer's and orders' ids, as gid or bare number, whole numbers only
{
  const pat = redactPattern(["7015993524480", "5501001"]);
  assert.equal(pat, "(gid://shopify/(Customer|Order)/)?\\m(7015993524480|5501001)\\M");
  // the same pattern in JS (\m and \M are Postgres's word starts and ends)
  const js = new RegExp(pat.replace("\\m", "\\b").replace("\\M", "\\b"), "g");
  assert.equal("Tagged gid://shopify/Customer/7015993524480 vip".replace(js, "[redacted]"), "Tagged [redacted] vip");
  assert.equal("order 5501001, total 55010012".replace(js, "[redacted]"), "order [redacted], total 55010012", "a longer number isn't touched");
  assert.throws(() => redactPattern(["12", "x"]), /no Shopify ids/, "short or junk ids are never searched for");
}

// ---- the owner's email for a data request: counts only, no customer data
{
  const m = dataRequestText(dr as never, [{ tbl: "approvals", n: 2 }, { tbl: "run_steps", n: 0 }, { tbl: "agent_runs", n: 1 }]);
  assert.match(m.subject, /harbor-candles\.myshopify\.com/);
  assert.match(m.text, /approval cards: 2/);
  assert.match(m.text, /run summaries: 1/);
  assert.ok(!/steps inside runs/.test(m.text), "a table with nothing isn't listed");
  assert.match(m.text, /30 days/);
  assert.match(dataRequestText(dr as never, []).text, /holds no records/);
}

// ---- the daily refresh for a store nobody used
{
  const day = 86_400_000, t0 = 1_000_000_000_000;
  const t = (refreshIn: number | null, sinceRefresh = 0): AppTokens => ({ accessToken: "a".repeat(20), refreshToken: "b".repeat(20), expiresAt: t0 - sinceRefresh + 3_600_000, refreshExpiresAt: refreshIn == null ? null : t0 + refreshIn, scopes: [] });
  assert.ok(!dormantRefreshDue(t(45 * day), t0) && dormantRefreshDue(t(29 * day), t0), "under 30 days left on the refresh token");
  assert.ok(!dormantRefreshDue(t(null, 30 * day), t0) && dormantRefreshDue(t(null, 61 * day), t0), "no stated lifetime: 60 days after the last refresh");
}

// ---- wiring
const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const route = read("app/api/shopify/webhooks/route.ts");
const at = (s: string) => { const i = route.indexOf(s); assert.ok(i >= 0, s); return i; };
assert.ok(at("shopifyWebhookSigned(raw") < at("JSON.parse(raw)"), "the signature is checked before the body is read");
assert.match(route, /status: 401/, "a bad signature is a 401");
assert.ok(at("shopifyWebhookSigned(raw") < at("orgForShop("), "nothing is looked up for an unsigned request");
assert.match(route, /if \(!org\) return NextResponse\.json\(\{ received: true, ignored: "no business has this store connected" \}\)/, "a store no business has is a 200 that does nothing");
assert.match(route, /return withOrg\(org, async/, "the work runs as the store's business");
assert.match(route, /enqueue\("shopify_privacy"/, "privacy requests become jobs");
assert.ok(JOB_KINDS.includes("shopify_privacy"));
const worker = read("app/api/jobs/[id]/route.ts");
assert.match(worker, /job\.kind === "shopify_privacy"[\s\S]*readPrivacyPayload\(job\.payload\)[\s\S]*runPrivacy\(p\)/, "the worker reads the payload again");
// org_for_shop and shopify_redact: one caller each
const files = (d: string): string[] => readdirSync(new URL(`../${d}`, import.meta.url), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (e.name === "node_modules" || e.name.startsWith(".") ? [] : files(`${d}/${e.name}`)) : /\.tsx?$/.test(e.name) ? [`${d}/${e.name}`] : []);
const all = ["app", "core", "dashboard", "integrations", "agents", "ee"].flatMap((d) => { try { return files(d); } catch { return []; } });
const users = (re: RegExp) => all.filter((f) => f !== "core/db.ts" && re.test(read(f)));
assert.deepEqual(users(/\borgForShop\(/), ["app/api/shopify/webhooks/route.ts", "app/shopify/install/route.ts"], "only the webhook route and the page inside Shopify admin (slice 4) look a store up, each after Shopify's signature");
assert.deepEqual(users(/\bshopifyRedact\(/), ["core/shopify-privacy.ts"], "only the privacy job redacts");
const db = read("core/db.ts");
assert.match(db, /rpc\("shopify_redact", \{ p_org: await orgId\(\)/, "the redact is always the org the job runs as");
const mig = read("supabase/migrations/20270119090000_shopify_privacy.sql");
for (const fn of ["org_for_shop(text)", "shopify_redact_json(jsonb, text)", "shopify_redact(uuid, text[], boolean)"]) {
  assert.ok(mig.includes(`revoke all on function ${fn} from anon, authenticated;`) && mig.includes(`grant execute on function ${fn} to service_role;`), `${fn}: service role only`);
}
assert.match(mig, /array_length\(found, 1\) <> 1 then return null/, "a store two businesses claim names neither");
assert.match(mig, /returns uuid/, "org_for_shop returns only an org id");
assert.equal((mig.match(/where org_id = p_org/g) ?? []).length >= 12, true, "every count and update is held to the one org");
assert.match(mig, /x !~ '\^\[1-9\]\[0-9\]\{5,19\}\$'/, "only Shopify numeric ids are searched for");
assert.match(mig, /'chain_step', 'report', 'goal_reading', 'shopify_privacy'/);
const mcp = read("integrations/mcp.ts");
const gone = mcp.slice(mcp.indexOf("export async function shopifyAppUninstalled"), mcp.indexOf("export async function shopifyAppForget"));
assert.match(gone, /update\(\{ secret: null, paused_at: now/, "an uninstall forgets the tokens and pauses");
assert.ok(!/\.delete\(\)/.test(gone), "and keeps the row, so shop/redact still finds the business");
assert.match(mcp, /settings\?\.via === "app" && r\.settings\?\.shop === shop/, "only the app sign-in for that store");
assert.match(read("app/api/dispatch/route.ts"), /refreshDormantShopify\(now\)\.catch/, "the scheduler renews dormant stores and never stops on it");
assert.match(read("docs/tenancy.md"), /org_for_shop/, "the cross-org lookup is in the tenancy doc");

console.log("check:shopify-webhooks ok");
