// What agents may say about the products (docs/product-facts.md), and the Handbook's Products and prices chapter
// where the owner picks them (handbook slice 2): `npm run check:product-facts`.
// Pure: no database, no network. The facts come from the business's own Shopify collections and
// fields and its own offer terms on Settings; the model picks nothing.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addField, collectionChoices, collectionFacts, fieldLabel, previewOf, priceWords, productsLine, toggleCollection, type ShopifyCollectionResult, type ShopifyProductNode } from "../core/product-facts-rules";
import { CHAPTERS, chapterLink, chapterState, handbookCard } from "../core/handbook-rules";
import { CORE_SHOPIFY, NO_FIELDS_KEY, assertReadOnly } from "../core/shopify-rules";
import { shopifyVariables } from "../core/shopify-queries";
import { NO_SETTINGS, checkSettingsEdit, collectionHandles, editOf, offerTerms, productFields, readSettings, type SettingsEdit } from "../core/settings-rules";

// ---- Settings: collections, fields and offer terms are checked in code
assert.deepEqual(collectionHandles("Our-Coffees, wholesale  wholesale, bad handle!, -x"), ["our-coffees", "wholesale", "bad"]);
assert.deepEqual(collectionHandles("a,b,c,d,e,f,g"), ["a", "b", "c", "d", "e"], "at most five collections");
assert.deepEqual(productFields("custom.origin, shop.roast_level, nope, a.b.c, custom.origin"), ["custom.origin", "shop.roast_level"]);
assert.equal(productFields(Array.from({ length: 30 }, (_, i) => `c.f${i}`)).length, 20, "at most twenty fields");
assert.equal(offerTerms("  Minimum 5 lb.\r\n\r\n\r\n\r\nSee https://example.com/wholesale  "), "Minimum 5 lb.\n\nSee https://example.com/wholesale");
assert.equal(offerTerms("Order at http://example.com"), null, "only https links");
assert.equal(offerTerms("click javascript:alert(1)"), null);
assert.equal(offerTerms("bell \u0007 here"), null, "no control characters");
assert.equal(offerTerms("x".repeat(1501)), null);
assert.equal(offerTerms(""), null);

const owners = ["owner@example.com"];
const edit = (p: Partial<SettingsEdit>): SettingsEdit => ({ ...editOf(NO_SETTINGS), ...p });
const saved = checkSettingsEdit(edit({ productCollections: "our-coffees, wholesale", productFields: "custom.origin", offerTerms: "Minimum 5 lb." }), owners);
assert.ok("settings" in saved);
assert.deepEqual([saved.settings.productCollections, saved.settings.productFields, saved.settings.offerTerms], [["our-coffees", "wholesale"], ["custom.origin"], "Minimum 5 lb."]);
assert.match((checkSettingsEdit(edit({ productCollections: "our coffees!" }), owners) as { problem: string }).problem, /collection handles/);
assert.match((checkSettingsEdit(edit({ productCollections: "a,b,c,d,e,f" }), owners) as { problem: string }).problem, /At most 5/);
assert.match((checkSettingsEdit(edit({ productFields: "origin" }), owners) as { problem: string }).problem, /namespace\.key/);
assert.match((checkSettingsEdit(edit({ offerTerms: "see http://x.com" }), owners) as { problem: string }).problem, /https/);
// one Settings card saving keeps the other card's fields: editOf turns stored settings back into the same settings
const full = readSettings({ ownerEmail: "owner@example.com", siteUrl: "https://example.com", productCollections: ["our-coffees"], productFields: ["custom.origin"], offerTerms: "Minimum 5 lb." });
const again = checkSettingsEdit(editOf(full), owners);
assert.ok("settings" in again && JSON.stringify(again.settings) === JSON.stringify(full), "editOf round-trips");

// ---- The Shopify tool: one fixed read query; the collection must be one the business chose, the fields are the business's
const q = CORE_SHOPIFY.find((x) => x.tool === "shopify_product_facts")!;
assert.ok(q, "shopify_product_facts is a core Shopify tool");
assert.doesNotThrow(() => assertReadOnly(q.doc));
assert.ok(!/\b(email|phone|address|firstName|lastName|displayName|customer|order|cost|unitCost|inventoryItem)\b/i.test(q.doc), "reads no customer, order or cost data");
const ctx = { productCollections: ["our-coffees", "wholesale"], productFields: ["custom.origin"], timeZone: "America/Chicago" };
const ok = shopifyVariables("shopify_product_facts", { collection: " Our-Coffees " }, ctx);
assert.ok(!("problem" in ok) && ok.variables.handle === "our-coffees" && JSON.stringify(ok.variables.keys) === '["custom.origin"]');
const other = shopifyVariables("shopify_product_facts", { collection: "secret-drops" }, ctx);
assert.ok("problem" in other && /chosen in Handbook/.test(other.problem), "a collection the business didn't choose is refused");
const none = shopifyVariables("shopify_product_facts", { collection: "our-coffees" }, { ...ctx, productCollections: [] });
assert.ok("problem" in none, "no collections chosen, nothing read");
const noFields = shopifyVariables("shopify_product_facts", { collection: "wholesale", keys: ["custom.cost"] }, { ...ctx, productFields: [] });
assert.ok(!("problem" in noFields) && JSON.stringify(noFields.variables.keys) === JSON.stringify([NO_FIELDS_KEY]), "no fields chosen sends a key no store has; a caller never picks keys");
assert.ok(!/^[A-Za-z0-9_-]{3,}\./.test(NO_FIELDS_KEY), "the no-fields key's namespace is shorter than Shopify allows");

// ---- Shaping: active, in-stock products only, and only the chosen fields, whatever Shopify sent
const node = (p: Partial<ShopifyProductNode>): ShopifyProductNode => ({
  handle: "h", title: "Coffee", description: "  Bright   and sweet. ", productType: "Coffee", vendor: "Us", tags: ["single"], status: "ACTIVE", tracksInventory: true, totalInventory: 4,
  priceRangeV2: { minVariantPrice: { amount: "14.5", currencyCode: "USD" }, maxVariantPrice: { amount: "52", currencyCode: "USD" } },
  metafields: { nodes: [{ namespace: "custom", key: "origin", value: "Brazil" }, { namespace: "custom", key: "cost", value: "3.10" }] }, ...p,
});
const r: ShopifyCollectionResult = { collectionByIdentifier: { handle: "our-coffees", title: "Our coffees", products: { nodes: [
  node({ handle: "a" }),
  node({ handle: "draft", status: "DRAFT" }),
  node({ handle: "sold-out", totalInventory: 0 }),
  node({ handle: "untracked", tracksInventory: false, totalInventory: 0, priceRangeV2: null, description: "x".repeat(900) }),
] } } };
const c = collectionFacts(r, ["custom.origin"])!;
assert.deepEqual(c.products.map((p) => p.handle), ["a", "untracked"], "drafts and sold-out tracked products are left out");
assert.deepEqual(c.products[0].fields, { "custom.origin": "Brazil" }, "a field the business didn't choose never comes through");
assert.deepEqual(c.products[0].price, { from: 14.5, to: 52, currency: "USD" });
assert.equal(c.products[0].about, "Bright and sweet.");
assert.equal(c.products[1].price, null);
assert.ok(c.products[1].about.length <= 600);
assert.equal(collectionFacts({ collectionByIdentifier: null }, []), null);

// ---- The tool is core's and takes no params; Settings has the card
const catalog = readFileSync("core/tools/catalog.ts", "utf8");
assert.match(catalog, /id: "product_facts", [^\n]*\n\s+kind: "read", group: "shopify", params: \[\], trusted: true/);

// ---- Handbook › Products and prices (handbook slice 2): the picker moved here from Settings
const settingsPage = readFileSync("app/(room)/settings/business/page.tsx", "utf8");
assert.ok(!/ProductFactsForm|saveProductFacts|id="products"/.test(settingsPage), "the Settings card is gone");
assert.ok(!/ProductFactsForm/.test(readFileSync("dashboard/components/settingsForms.tsx", "utf8")), "and its form");
const chapterPage = readFileSync("app/(room)/handbook/chapter/[chapter]/page.tsx", "utf8");
assert.match(chapterPage, /chapter === "products"[\s\S]*ProductsChapterView/);
const view = readFileSync("dashboard/components/handbookProducts.tsx", "utf8"), forms = readFileSync("dashboard/components/handbookProductsForms.tsx", "utf8");
assert.match(view, /save=\{saveProductFacts\}/, "the chapter saves through the one owner-only, audited action");
assert.match(readFileSync("dashboard/orgActions.ts", "utf8"), /export async function saveProductFacts[\s\S]{0,200}asRole\("owner"\)[\s\S]{0,400}audit\(me, "save_product_facts"/);
assert.match(view, /<Suspense[\s\S]*<Collections[\s\S]*<Suspense[\s\S]*<Preview/, "the store is read behind Suspense, so the page shows at once");
assert.match(view, /cache\(/, "one store read shared by the picker and the preview");
assert.ok(!/router\.refresh\(\)\s*;|useRouter\(/.test(forms), "no router.refresh() after a save");
assert.ok(!/saveDraft|keepBrand|handbook_sections|draft_handbook|brand_draft|handbook_draft/.test(view + forms + readFileSync("core/product-facts.ts", "utf8")), "the chapter takes no drafts");
// nothing typed here is a product fact: the only inputs are a field's name and the offer terms
assert.equal((forms.match(/<input /g) ?? []).length, 1, "one input: a field's namespace.key");
assert.equal((forms.match(/<textarea /g) ?? []).length, 1, "one textarea: the offer terms");

// the handbook card never holds product facts: no products chapter sections, and card building reads no Shopify
const prod = CHAPTERS.find((c) => c.id === "products")!;
assert.deepEqual(prod.ids, [], "Products and prices has no sections to keep");
assert.ok(!prod.soon, "and it is live now");
assert.equal(chapterLink("products"), "/handbook/chapter/products");
assert.equal(chapterState(prod, {}, {}, 0).chip.word, "Not started");
assert.equal(chapterState(prod, {}, {}, 2).chip.cls, "live");
const hbRules = readFileSync("core/handbook-rules.ts", "utf8");
assert.ok(!/product-facts|product_facts|callMcpTool/.test(hbRules), "handbook rules never read product facts");
assert.equal(handbookCard({}), "", "the card is built only from kept sections: nothing kept, no card");
assert.match(hbRules, /export function handbookCard\(kept: Kept, department: readonly string\[\] = \[\]\): string/, "the card takes kept sections only (and kept department page lines), never settings or Shopify");

// the collections query: one fixed read, names and counts only
const cq = CORE_SHOPIFY.find((x) => x.tool === "shopify_collections")!;
assert.ok(cq, "shopify_collections is a core Shopify tool");
assert.doesNotThrow(() => assertReadOnly(cq.doc));
assert.ok(!/\b(products\s*\(|metafields|price|email|customer|order|cost)\b/i.test(cq.doc), "names and counts only: no product, price, customer, order or cost data");
const cv = shopifyVariables("shopify_collections", { anything: "x" }, ctx);
assert.ok(!("problem" in cv) && JSON.stringify(cv.variables) === "{}", "takes no input");

// the picker's rules
const store = { collections: { nodes: [{ handle: "gift-sets", title: "Gift sets", productsCount: { count: 6 } }, { handle: "candles", title: "Candles", productsCount: { count: 30 } }, { handle: "sprays", title: "Room sprays", productsCount: null }] } };
assert.deepEqual(collectionChoices(store, ["sprays", "old"]).map((c) => [c.handle, c.on, c.gone]), [["sprays", true, false], ["old", true, true], ["gift-sets", false, false], ["candles", false, false]], "chosen first, then a chosen handle the store lost, then the rest");
assert.deepEqual(collectionChoices(null, ["a"]).map((c) => [c.handle, c.on, c.gone]), [["a", true, false]], "store unread: chosen ones still show, not marked gone");
assert.deepEqual(toggleCollection(["a"], "a"), { list: [] });
assert.deepEqual(toggleCollection(["a"], "b"), { list: ["a", "b"] });
assert.match((toggleCollection(["a", "b", "c", "d", "e"], "f") as { problem: string }).problem, /Up to 5/);
assert.deepEqual(toggleCollection(["a", "b", "c", "d", "e"], "e"), { list: ["a", "b", "c", "d"] }, "taking one off works at the limit");
assert.equal(fieldLabel("custom.scent_notes"), "Scent notes");
assert.equal(fieldLabel("shop.burn-time"), "Burn time");
assert.deepEqual(addField(["custom.wax"], " custom.made_in "), { list: ["custom.wax", "custom.made_in"] });
assert.match((addField([], "origin") as { problem: string }).problem, /namespace\.key/);
assert.match((addField([], "ab.key") as { problem: string }).problem, /namespace\.key/, "namespaces are at least 3 characters");
assert.match((addField(["custom.wax"], "custom.wax") as { problem: string }).problem, /already/);
assert.match((addField(Array.from({ length: 20 }, (_, i) => `c00.f${i}`), "c00.new") as { problem: string }).problem, /Up to 20/);
const pf = (handle: string) => ({ name: handle, handle, about: "", type: null, vendor: null, tags: [], price: null, fields: {} });
assert.deepEqual(previewOf([{ collection: "a", title: "A", products: [pf("x"), pf("y")] }, { collection: "b", title: "B", products: [pf("y"), pf("z")] }]).readable, 3, "a product in two collections counts once");
assert.equal(previewOf([]).sample, null);
assert.equal(priceWords({ from: 34, to: 34, currency: "USD" }), "$34.00");
assert.equal(priceWords({ from: 14.5, to: 52, currency: "USD" }), "$14.50 to $52.00");
assert.equal(priceWords({ from: 10, to: 10, currency: "EUR" }), "10.00 EUR");
assert.equal(priceWords(null), null);
assert.equal(productsLine({ productCollections: ["a", "b"], productFields: ["c.d", "c.e", "c.f", "c.g"], offerTerms: "x" }), "Agents may talk about 2 collections and 4 product fields, plus your offer terms.");
assert.equal(productsLine({ productCollections: ["a"], productFields: [], offerTerms: null }), "Agents may talk about 1 collection.");
assert.match(productsLine({ productCollections: [], productFields: [], offerTerms: null }), /can’t say anything|can't say anything/);

console.log("check:product-facts ok");
