// Connect Shopify with a Dev Dashboard app's keys (one-click Shopify connect, slice A, docs/shopify-connect.md).
// Run: npm run check:shopify-connect. No network, no database: the form's rules plus static checks on the wiring.
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { shopifyConnectInput } from "../core/shopify-rules";
import { TOOL_TILES } from "../core/tools-step-rules";

const SECRET = "shpss_" + "a1B2".repeat(8);
const ID = "7f3a9c21e4b84d0e9a1c55b2d6e0f913";
const TOKEN = "shpat_" + "c3".repeat(16);

// ---- the form: store, client id and secret together
assert.deepEqual(shopifyConnectInput("harbor-candles.myshopify.com", ID, SECRET), { shop: "harbor-candles.myshopify.com", clientId: ID, key: SECRET });
assert.deepEqual(shopifyConnectInput(" https://Harbor-Candles.myshopify.com/admin ", ` ${ID} `, ` ${SECRET} `), { shop: "harbor-candles.myshopify.com", clientId: ID, key: SECRET }, "a pasted admin link and spaces are cleaned");
assert.deepEqual(shopifyConnectInput("harbor-candles.myshopify.com", "", TOKEN), { shop: "harbor-candles.myshopify.com", clientId: null, key: TOKEN }, "an older app's shpat_ token needs no client id");
assert.deepEqual(shopifyConnectInput("harbor-candles.myshopify.com", ID, TOKEN), { shop: "harbor-candles.myshopify.com", clientId: null, key: TOKEN }, "a token ignores a client id: nothing extra is saved");
const refused = (store: unknown, id: unknown, secret: unknown, why: RegExp, msg: string) => {
  const r = shopifyConnectInput(store, id, secret);
  assert.ok("problem" in r, msg);
  assert.match((r as { problem: string }).problem, why, msg);
};
refused("harbor-candles.com", ID, SECRET, /myshopify\.com/, "a custom domain isn't the store's Shopify address");
refused("evil.com/x.myshopify.com", ID, SECRET, /myshopify\.com/, "only a .myshopify.com host");
refused("", ID, SECRET, /myshopify\.com/, "no store");
refused("harbor-candles.myshopify.com", "", SECRET, /Client ID/, "a secret needs its client id");
refused("harbor-candles.myshopify.com", "a b", SECRET, /Client ID/, "a client id with spaces");
refused("harbor-candles.myshopify.com", SECRET, SECRET, /two different/, "the same value pasted twice");
refused("harbor-candles.myshopify.com", ID, "", /Secret/, "no secret");
refused("harbor-candles.myshopify.com", ID, "short", /Secret/, "not a secret");
refused("harbor-candles.myshopify.com", ID, `app:harbor-candles.myshopify.com:${"x".repeat(20)}`, /Secret/, "an app sign-in's one-call key can't be pasted");
refused("harbor-candles.myshopify.com", ID, "a".repeat(301), /Secret/, "too long");
refused(null, null, null, /myshopify\.com/, "nothing");

// ---- the four steps on the approved mockup, Dev Dashboard, no legacy custom app
const steps = TOOL_TILES.find((t) => t.id === "shopify")!.steps;
assert.equal(steps.length, 4, "four steps");
assert.match(steps[1], /Build apps in Dev Dashboard/);
assert.match(steps[3], /Client ID\*\* and \*\*Secret/);
assert.ok(!steps.join(" ").match(/Allow custom app development|Reveal token/), "the legacy custom app route is gone");
for (const s of ["read_orders", "read_products", "read_inventory"]) assert.ok(steps[2].includes(s), s);
assert.ok(!/write_/.test(steps.join(" ")), "the steps tick no write scope");

// ---- wiring
const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const actions = read("dashboard/setupActions.ts");
const fn = actions.slice(actions.indexOf("export async function setupShopifyConnect"));
const body = fn.slice(0, fn.indexOf("\n}\n"));
assert.match(body, /asRole\("owner"\)/, "owners only");
assert.match(body, /shopifyConnectInput\(store, clientId, secret\)/, "the form is read by the pure rule");
assert.ok(body.indexOf("saveSettingsFields") < body.indexOf("saveMcpKey"), "the store and client id are saved before the key is checked (the token is traded with them)");
assert.match(body, /catch \(e\) \{\n\s+await saveSettingsFields\(\{ shopifyDomain: before\.shopifyDomain/, "a refused key puts the store and client id back");
assert.ok(!/setupShopifyStore/.test(actions), "the store-only save is gone");
const form = read("dashboard/components/ShopifyConnect.tsx");
assert.match(form, /^"use client";/);
assert.match(form, /type="password"/, "the secret is a password field");
assert.match(form, /href="\/shopify\/install"/, "the one-click button goes to the app install");
assert.match(form, /oneClick && !replace/, "the one-click button shows only when asked for");
assert.ok(!/router\.refresh\(\)/.test(form), "no refresh after the action");
const start = read("dashboard/components/welcomeShopify.tsx"), conns = read("dashboard/components/connectionSignIns.tsx");
assert.match(start, /<ShopifyConnectForm [^>]*save=\{setupShopifyConnect\}/, "Welcome uses the form");
assert.match(conns, /<ShopifyConnectForm [^>]*save=\{setupShopifyConnect\}/, "Connections uses the form");
assert.match(read("dashboard/toolsStep.ts"), /oneClick: shopifyAppShown\(\)/, "the one-click button follows SHOPIFY_APP_PUBLIC");
assert.match(read("app/start/page.tsx"), /<WelcomeShopify t=\{shop\} shopify=\{shopify\} \/>/, "Welcome gets the form's starting values from toolsStep");
assert.ok(!/StoreForm/.test(start) && !/export function StoreForm/.test(read("dashboard/components/setup.tsx")), "the store-only form is gone");
assert.ok(!/shopifyClientId/.test(read("dashboard/components/settingsForms.tsx")) && !/"shopifyClientId"/.test(read("dashboard/orgActions.ts")), "the client id is pasted with the secret, not on Settings");
assert.ok(existsSync(new URL("../docs/shopify-connect.md", import.meta.url)) && /slice A/.test(read("docs/shopify-connect.md")));

console.log("check:shopify-connect ok");
