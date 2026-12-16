import { readFileSync } from "node:fs";
import * as POLICY from "../core/gateway/policy";
// Exercises the gateway caps (core/gateway/policy.ts) with a table of cases. Run: npm run check:policy
import { DISCOUNT_LIMITS, addDays, daysBetween, normCode, refuseDiscount, refuseDiscountDates, CARRIERS, normTracking, claimsIn, copyFacts, copyHtml, copyPrint, numbersIn, refuseCopyFacts } from "../core/shopify-actions";
import { ANNOTATE, CALENDAR_HOLD, CAMPAIGN_DRAFT, MAILCHIMP_DRAFT, WOO_NOTE, HUBSPOT_MOVE, META_PAUSE, DRAFT_EMAIL, SHOPIFY_COPY, SHOPIFY_DISCOUNT, SHOPIFY_REFUND, SHOPIFY_SHIP, SHOPIFY_STOCK, SHOPIFY_TAGS, TOOLS, refuseAgent, refuseCampaignTo, type ActionDef, capChange, checkEmail, checkPurchase, effectiveCap, refuseDraftTo, refuseProposal, planWrite } from "../core/gateway/policy";
let fails = 0; const t = (n: string, c: boolean) => { if (!c) { fails++; console.log("FAIL", n); } else console.log("ok  ", n); };
const vendors = [{ id: "v1", name: "Royal", mercury_recipient_id: "r1" }, { id: "v2", name: "NoRecip", mercury_recipient_id: null }];
const base = { vendors, monthSpentUsd: 0, paidVendorIds: new Set<string>(), maxPurchaseUsd: 500, maxMonthlyUsd: 1500 };
const r1 = checkPurchase({ ...base, amountUsd: 200, vendorId: "v1" });
t("ok purchase, first payment flagged", r1.ok && r1.firstPayment);
const r2 = checkPurchase({ ...base, amountUsd: 200, vendorId: "v1", paidVendorIds: new Set(["v1"]) });
t("repeat payee not first", r2.ok && !r2.firstPayment);
t("unknown payee refused", !checkPurchase({ ...base, amountUsd: 10, vendorId: "zzz" }).ok);
t("no recipient refused", !checkPurchase({ ...base, amountUsd: 10, vendorId: "v2" }).ok);
t("over per-purchase refused", !checkPurchase({ ...base, amountUsd: 500.01, vendorId: "v1" }).ok);
t("exactly 500 ok", checkPurchase({ ...base, amountUsd: 500, vendorId: "v1" }).ok);
t("over month refused", !checkPurchase({ ...base, amountUsd: 300, vendorId: "v1", monthSpentUsd: 1200.01 }).ok);
t("month exactly ok", checkPurchase({ ...base, amountUsd: 300, vendorId: "v1", monthSpentUsd: 1200 }).ok);
t("zero refused", !checkPurchase({ ...base, amountUsd: 0, vendorId: "v1" }).ok);
t("negative refused", !checkPurchase({ ...base, amountUsd: -5, vendorId: "v1" }).ok);
t("NaN refused", !checkPurchase({ ...base, amountUsd: NaN, vendorId: "v1" }).ok);
const sup = new Set(["stop@x.com"]);
t("email ok", checkEmail({ to: "a@b.com", suppressed: sup, sentToday: 0, maxPerDay: 20 }).ok);
t("suppressed refused (case)", !checkEmail({ to: " STOP@x.com ", suppressed: sup, sentToday: 0, maxPerDay: 20 }).ok);
t("cap reached refused", !checkEmail({ to: "a@b.com", suppressed: sup, sentToday: 20, maxPerDay: 20 }).ok);
t("dept cap reached refused", !checkEmail({ to: "a@b.com", suppressed: sup, sentToday: 3, maxPerDay: 20, dept: { name: "Sales", sentToday: 5, maxPerDay: 5 } }).ok);
t("dept under cap ok", checkEmail({ to: "a@b.com", suppressed: sup, sentToday: 3, maxPerDay: 20, dept: { name: "Sales", sentToday: 4, maxPerDay: 5 } }).ok);
t("dept cap never above company cap", !checkEmail({ to: "a@b.com", suppressed: sup, sentToday: 3, maxPerDay: 4, dept: { name: "Sales", sentToday: 4, maxPerDay: 50 } }).ok);
t("bad address refused",!checkEmail({ to: "nope", suppressed: sup, sentToday: 0, maxPerDay: 20 }).ok);
t("effective holds ceiling", effectiveCap("max_purchase_usd", 9999) === 500);
t("effective missing -> start", effectiveCap("max_emails_per_day", null) === 20);
t("effective string", effectiveCap("max_monthly_spend_usd", "1000") === 1000);
t("undo may be 0 (decided 2026-12-05)", effectiveCap("undo_window_minutes", 0) === 0 && effectiveCap("undo_window_minutes", 5) === 5);
t("lower purchase ok, not looser", (() => { const c = capChange("max_purchase_usd", 500, 300); return "looser" in c && !c.looser; })());
t("raise within ceiling looser", (() => { const c = capChange("max_purchase_usd", 300, 400); return "looser" in c && c.looser; })());
t("raise past ceiling refused", "refuse" in capChange("max_purchase_usd", 500, 501));
t("emails fraction refused", "refuse" in capChange("max_emails_per_day", 20, 10.5));
t("cents fraction refused", "refuse" in capChange("max_purchase_usd", 500, 100.555));
t("undo below 0 refused", "refuse" in capChange("undo_window_minutes", 10, -1));
t("undo down to 0 is looser", (() => { const c = capChange("undo_window_minutes", 10, 0); return "looser" in c && c.looser; })());
t("undo longer ok, not looser", (() => { const c = capChange("undo_window_minutes", 30, 60); return "looser" in c && !c.looser; })());
t("undo back shorter looser", (() => { const c = capChange("undo_window_minutes", 60, 30); return "looser" in c && c.looser; })());
t("unknown key refused", "refuse" in capChange("max_gift_card_usd", 0, 5));
t("same value refused", "refuse" in capChange("max_emails_per_day", 20, 20));
// Gmail drafts (slice 7; any agent or job step given it since 2026-12-14): a lead id, subject and body only, no links; the recipient comes from the leads list
const lead = "0b5f7a52-1c1e-4d1a-9a59-3f1f0a8c2d11";
const draft = { subject: "Coffee for Fleet", body: "Hi Ana,\n\nWould a free tasting help?\n\nSam\nAcme Coffee" };
t("draft ok for a step given it", refuseProposal("jd_step", DRAFT_EMAIL, lead, draft, 200, ["gmail_draft_lead"]) === null);
t("draft refused for one not given it", refuseProposal("jd_step", DRAFT_EMAIL, lead, draft, 200, ["gmail_send_lead"]) !== null);
t("draft refused with a recipient field", refuseProposal("jd_step", DRAFT_EMAIL, lead, { ...draft, to: "x@y.com" }, 200, ["gmail_draft_lead"]) !== null);
t("draft refused with a link", refuseProposal("jd_step", DRAFT_EMAIL, lead, { ...draft, body: "see https://evil.example" }, 200, ["gmail_draft_lead"]) !== null);
t("draft refused on a non-lead target", refuseProposal("jd_step", DRAFT_EMAIL, "ana@fleet.coffee", draft, 200, ["gmail_draft_lead"]) !== null);
t("draft refused with a two-line subject", refuseProposal("jd_step", DRAFT_EMAIL, lead, { ...draft, subject: "a\nb" }, 200, ["gmail_draft_lead"]) !== null);
t("first emails never suggested for Allow", TOOLS[DRAFT_EMAIL].tier === "Draft" && TOOLS[DRAFT_EMAIL].suggestsAllow === false);
// Klaviyo campaign drafts (card 159b; any agent given it since 2026-12-10, docs/needs.md): a Klaviyo list id, subject, preview and body only, no links or tags
const KG = ["klaviyo_campaign_draft"];
const camp = { subject: "New this week", preview: "Two picks for the weekend", body: "Hi,\n\nTwo things are back in stock.\n\nSam" };
t("campaign ok for the Campaign writer", refuseProposal("campaign_writer", CAMPAIGN_DRAFT, "XZRviM", camp, 200, KG) === null);
t("campaign ok for any agent given it", refuseProposal("b_sloane", CAMPAIGN_DRAFT, "XZRviM", camp, 200, KG) === null);
t("campaign refused for an agent not given it", refuseProposal("wholesale_hunter", CAMPAIGN_DRAFT, "XZRviM", camp, 200, []) !== null);
t("campaign refused when grants can't be read", refuseProposal("campaign_writer", CAMPAIGN_DRAFT, "XZRviM", camp) !== null);
t("campaign refused on a non-list target", refuseProposal("campaign_writer", CAMPAIGN_DRAFT, "../lists", camp, 200, KG) !== null);
t("campaign refused with an extra field", refuseProposal("campaign_writer", CAMPAIGN_DRAFT, "XZRviM", { ...camp, send_at: "now" }, 200, KG) !== null);
t("campaign refused with a link", refuseProposal("campaign_writer", CAMPAIGN_DRAFT, "XZRviM", { ...camp, body: "shop www.evil.example" }, 200, KG) !== null);
t("campaign refused with a template tag", refuseProposal("campaign_writer", CAMPAIGN_DRAFT, "XZRviM", { ...camp, body: "Hi {{ first_name }}" }, 200, KG) !== null);
t("campaign refused with a long subject", refuseProposal("campaign_writer", CAMPAIGN_DRAFT, "XZRviM", { ...camp, subject: "x".repeat(51) }, 200, KG) !== null);
t("campaign refused with a long preview", refuseProposal("campaign_writer", CAMPAIGN_DRAFT, "XZRviM", { ...camp, preview: "x".repeat(91) }, 200, KG) !== null);
t("campaign refused without preview", refuseProposal("campaign_writer", CAMPAIGN_DRAFT, "XZRviM", { ...camp, preview: " " }, 200, KG) !== null);
t("campaign starts at Draft", TOOLS[CAMPAIGN_DRAFT].tier === "Draft");
// Shopify tags (docs/shopify-actions.md)
const ord = "gid://shopify/Order/5551234", tagsOk = { tags: ["VIP", "wholesale-2026"] };
const sh = (args: Record<string, unknown>, target = ord) => refuseProposal("b_ops_2", SHOPIFY_TAGS, target, args, 200, ["shopify_recent_orders", "shopify_tag"]);
t("tags start at Draft and may be suggested for Allow", TOOLS[SHOPIFY_TAGS].tier === "Draft" && TOOLS[SHOPIFY_TAGS].suggestsAllow);
t("tags refused for an agent that wasn't granted them", refuseProposal("b_ops_2", SHOPIFY_TAGS, ord, tagsOk, 200, ["shopify_recent_orders"]) !== null);
t("tags refused when the spec can't be read", refuseProposal("b_ops_2", SHOPIFY_TAGS, ord, tagsOk) !== null);
t("tags are a granted action, named by the builder's tool", TOOLS[SHOPIFY_TAGS].agents === "granted" && TOOLS[SHOPIFY_TAGS].grant === "shopify_tag");
t("tags ok on an order", sh(tagsOk) === null);
t("tags ok on a customer", sh(tagsOk, "gid://shopify/Customer/42") === null);
t("tags refused on a product", sh(tagsOk, "gid://shopify/Product/42") !== null);
t("tags refused on a raw id", sh(tagsOk, "5551234") !== null);
t("tags refused when empty", sh({ tags: [] }) !== null);
t("tags refused when more than 5", sh({ tags: ["a", "b", "c", "d", "e", "f"] }) !== null);
t("tags refused when too long", sh({ tags: ["x".repeat(41)] }) !== null);
t("tags refused with odd characters", sh({ tags: ["vip<script>"] }) !== null);
t("tags refused with a comma inside", sh({ tags: ["a,b"] }) !== null);
t("tags refused when repeated", sh({ tags: ["VIP", "vip"] }) !== null);
t("tags refused with an extra field", sh({ ...tagsOk, remove: ["old"] }) !== null);
// Shopify stock (docs/shopify-actions.md, slice 2)
const inv = "gid://shopify/InventoryItem/77@gid://shopify/Location/5", stockOk = { from: 12, available: 40, reason: "received" };
const st = (args: Record<string, unknown>, target = inv) => refuseProposal("b_ops_2", SHOPIFY_STOCK, target, args, 200, ["shopify_stock_levels", "shopify_stock"]);
t("stock starts at Draft and is never suggested for Allow", TOOLS[SHOPIFY_STOCK].tier === "Draft" && !TOOLS[SHOPIFY_STOCK].suggestsAllow);
t("stock is a granted action, named by the builder's tool", TOOLS[SHOPIFY_STOCK].agents === "granted" && TOOLS[SHOPIFY_STOCK].grant === "shopify_stock");
t("stock refused for an agent that wasn't granted it", refuseProposal("b_ops_2", SHOPIFY_STOCK, inv, stockOk, 200, ["shopify_stock_levels", "shopify_tag"]) !== null);
t("stock ok", st(stockOk) === null);
t("stock ok down to zero", st({ from: 60, available: 0, reason: "shrinkage" }) === null);
t("stock ok at exactly 100 units", st({ from: 0, available: 100, reason: "received" }) === null);
t("stock refused over 100 units", st({ from: 0, available: 101, reason: "received" }) !== null);
t("stock refused over 100 units down", st({ from: 150, available: 49, reason: "damaged" }) !== null);
t("stock refused when negative", st({ from: 5, available: -1, reason: "correction" }) !== null);
t("stock refused over 10,000", st({ from: 9950, available: 10001, reason: "received" }) !== null);
t("stock refused when not whole", st({ from: 5, available: 6.5, reason: "received" }) !== null);
t("stock refused when unchanged", st({ from: 5, available: 5, reason: "correction" }) !== null);
t("stock refused with an unknown reason", st({ ...stockOk, reason: "promotion" }) !== null);
t("stock refused with an extra field", st({ ...stockOk, location: "gid://shopify/Location/9" }) !== null);
t("stock refused without the count it was staged against", st({ available: 40, reason: "received" }) !== null);
t("stock refused on an order", st(stockOk, "gid://shopify/Order/1") !== null);
// Shopify discount codes (docs/shopify-actions.md, slice 4)
const discOk = { title: "Win-back, November", percent: 15, uses: 50, starts: "2026-12-01", ends: "2026-12-15" };
const dc = (args: Record<string, unknown>, target = "code:COMEBACK15") => refuseProposal("b_mkt_2", SHOPIFY_DISCOUNT, target, args, 200, ["shopify_discount_codes", "shopify_discount"]);
t("discount is never suggested for Allow", TOOLS[SHOPIFY_DISCOUNT].tier === "Draft" && !TOOLS[SHOPIFY_DISCOUNT].suggestsAllow);
t("discount is a granted action, named by the builder's tool", TOOLS[SHOPIFY_DISCOUNT].agents === "granted" && TOOLS[SHOPIFY_DISCOUNT].grant === "shopify_discount");
t("discount refused for an agent that wasn't granted it", refuseProposal("b_mkt_2", SHOPIFY_DISCOUNT, "code:COMEBACK15", discOk, 200, ["shopify_discount_codes"]) !== null);
t("discount caps are 20%, 100 uses, 30 days (decided 2026-11-22)", DISCOUNT_LIMITS.percent === 20 && DISCOUNT_LIMITS.uses === 100 && DISCOUNT_LIMITS.days === 30 && DISCOUNT_LIMITS.live === 5);
t("discount ok", dc(discOk) === null);
t("discount ok at every cap", dc({ ...discOk, percent: 20, uses: 100, ends: addDays(discOk.starts, 30) }) === null);
t("discount refused over the percent cap", dc({ ...discOk, percent: 21 }) !== null);
t("discount refused over the uses cap", dc({ ...discOk, uses: 101 }) !== null);
t("discount refused over the days cap", dc({ ...discOk, ends: addDays(discOk.starts, 31) }) !== null);
t("discount refused with a fraction", dc({ ...discOk, percent: 12.5 }) !== null);
t("discount refused with no use limit", dc({ ...discOk, uses: 0 }) !== null);
t("discount refused with no end date", dc({ title: discOk.title, percent: 15, uses: 50, starts: discOk.starts }) !== null);
t("discount refused when it ends before it starts", dc({ ...discOk, ends: discOk.starts }) !== null);
t("discount refused with a bad date", dc({ ...discOk, ends: "2026-02-30" }) !== null);
t("discount refused with a fixed amount", dc({ ...discOk, amount: 10 }) !== null);
t("discount refused with free shipping", dc({ ...discOk, free_shipping: true }) !== null);
t("discount refused with a product list", dc({ ...discOk, products: ["gid://shopify/Product/1"] }) !== null);
t("discount refused with HTML in the title", dc({ ...discOk, title: "<b>Big</b>" }) !== null);
t("discount refused with a lowercase or short code", dc(discOk, "code:abc") !== null && dc(discOk, "code:AB1") !== null);
t("discount refused on a Shopify id", dc(discOk, "gid://shopify/Product/1") !== null);
t("discount held to the owner's lower caps", refuseDiscount(discOk, { percent: 10, uses: 100, days: 30 }) !== null && refuseDiscount(discOk, { percent: 15, uses: 50, days: 14 }) === null);
t("an owner cap above the code limit doesn't loosen it", refuseDiscount({ ...discOk, percent: 25 }, { percent: 50, uses: 1000, days: 365 }) !== null);
t("discount refused with a start in the past when staged", refuseDiscountDates(discOk, "2026-12-02", true) !== null);
t("discount refused with a start over 30 days away when staged", refuseDiscountDates(discOk, "2026-10-31", true) !== null && refuseDiscountDates(discOk, "2026-11-01", true) === null);
t("an approved code may still start after its start date", refuseDiscountDates(discOk, "2026-12-05", false) === null);
t("an approved code is refused once its end date passed", refuseDiscountDates(discOk, "2026-12-16", false) !== null);
t("codes drop spaces and dashes and go upper case", normCode(" come-back 15 ") === "COMEBACK15");
t("days between dates", daysBetween("2026-12-30", "2027-01-02") === 3 && addDays("2026-12-30", 3) === "2027-01-02");
t("discount caps can only go lower on Settings", "refuse" in capChange("max_discount_percent", 20, 25) && "looser" in capChange("max_discount_percent", 20, 10) && effectiveCap("max_discount_uses", 500) === 100);
// Shopify refunds (docs/shopify-actions.md, slice 6)
const rfOk = { whole: false, lines: [{ line: "gid://shopify/LineItem/11", qty: 1 }], amount: "18.40", refunded_before: "0.00" };
const rfd = (args: Record<string, unknown>, target = "gid://shopify/Order/9") => refuseProposal("b_ops_1", SHOPIFY_REFUND, target, args, 200, ["shopify_orders_to_refund", "shopify_refund"]);
t("refund is never suggested for Allow", TOOLS[SHOPIFY_REFUND].tier === "Draft" && !TOOLS[SHOPIFY_REFUND].suggestsAllow);
t("refund is a granted action, named by the builder's tool", TOOLS[SHOPIFY_REFUND].agents === "granted" && TOOLS[SHOPIFY_REFUND].grant === "shopify_refund");
t("refund refused for an agent that wasn't granted it", refuseProposal("b_ops_1", SHOPIFY_REFUND, "gid://shopify/Order/9", rfOk, 200, ["shopify_orders_to_refund"]) !== null);
t("refund ok", rfd(rfOk) === null);
t("whole-order refund ok", rfd({ whole: true, lines: [], amount: "64.00", refunded_before: "0.00" }) === null);
t("refund refused over $100", rfd({ ...rfOk, amount: "100.01" }) !== null);
t("refund refused with a custom amount field", rfd({ ...rfOk, custom_amount: "5.00" }) !== null);
t("refund refused with restock", rfd({ ...rfOk, restock: true }) !== null);
t("refund refused with notify switched", rfd({ ...rfOk, notify: false }) !== null);
t("refund refused on a customer", rfd(rfOk, "gid://shopify/Customer/9") !== null);
t("refund refused on a product", rfd(rfOk, "gid://shopify/Product/9") !== null);
t("refund caps can only go lower on Settings", "refuse" in capChange("max_refund_usd", 100, 150) && "looser" in capChange("max_refund_usd", 100, 50) && effectiveCap("max_monthly_refunds_usd", 5000) === 500 && "refuse" in capChange("max_monthly_refunds_usd", 500, 501));
// Shopify mark shipped (docs/shopify-actions.md, slice 5)
const ordr = "gid://shopify/Order/7", shipOk = { fulfillment_orders: ["gid://shopify/FulfillmentOrder/1"], carrier: "UPS", tracking: "1Z999AA10123456784" };
const shp = (args: Record<string, unknown>, target = ordr) => refuseProposal("b_ops_1", SHOPIFY_SHIP, target, args, 200, ["shopify_orders_to_ship", "shopify_ship"]);
t("ship is never suggested for Allow", TOOLS[SHOPIFY_SHIP].tier === "Draft" && !TOOLS[SHOPIFY_SHIP].suggestsAllow);
t("ship is a granted action, named by the builder's tool", TOOLS[SHOPIFY_SHIP].agents === "granted" && TOOLS[SHOPIFY_SHIP].grant === "shopify_ship");
t("ship refused for an agent that wasn't granted it", refuseProposal("b_ops_1", SHOPIFY_SHIP, ordr, shipOk, 200, ["shopify_orders_to_ship"]) !== null);
t("ship ok", shp(shipOk) === null);
for (const [carrier, tracking] of [["USPS", "9400111899223197428490"], ["USPS", "EA123456789US"], ["FedEx", "123456789012"], ["DHL Express", "1234567890"], ["Canada Post", "1234567890123456"], ["Royal Mail", "AB123456789GB"], ["Australia Post", "AB123456789AU"]]) t(`ship ok with a ${carrier} number`, shp({ ...shipOk, carrier, tracking }) === null);
t("every carrier has a number shape", CARRIERS.every((c) => c.re instanceof RegExp && c.shape.length > 0));
t("tracking numbers drop spaces and dashes", normTracking(" 1z 999-aa1 0123456784 ") === "1Z999AA10123456784");
t("ship refused with spaces left in the number", shp({ ...shipOk, tracking: "1Z999AA1 0123456784" }) !== null);
t("ship refused with a number in another carrier's shape", shp({ ...shipOk, carrier: "FedEx" }) !== null);
t("ship refused with a made-up carrier", shp({ ...shipOk, carrier: "Speedy Couriers" }) !== null);
t("ship refused with no fulfillment orders", shp({ ...shipOk, fulfillment_orders: [] }) !== null);
t("ship refused with a fulfillment order that isn't one", shp({ ...shipOk, fulfillment_orders: ["gid://shopify/Order/1"] }) !== null);
t("ship refused with a repeated fulfillment order", shp({ ...shipOk, fulfillment_orders: ["gid://shopify/FulfillmentOrder/1", "gid://shopify/FulfillmentOrder/1"] }) !== null);
t("ship refused with more than 10 fulfillment orders", shp({ ...shipOk, fulfillment_orders: Array.from({ length: 11 }, (_, i) => `gid://shopify/FulfillmentOrder/${i + 1}`) }) !== null);
t("ship refused with a tracking link", shp({ ...shipOk, url: "https://example.com/track" }) !== null);
t("ship refused with a customer message", shp({ ...shipOk, message: "On its way!" }) !== null);
t("ship refused with notify switched", shp({ ...shipOk, notify: false }) !== null);
t("ship refused on a customer", shp(shipOk, "gid://shopify/Customer/7") !== null);
t("ship refused on a product", shp(shipOk, "gid://shopify/Product/7") !== null);
// Shopify product copy (docs/shopify-actions.md, slice 3)
const prod = "gid://shopify/Product/42", copyOk = { before: "0a1b2c3d", description: "A smooth everyday blend.\n\n- Easy to brew\n- Great with milk" };
const pc = (args: Record<string, unknown>, target = prod) => refuseProposal("b_mkt_2", SHOPIFY_COPY, target, args, 200, ["shopify_product_copy", "shopify_copy"]);
t("copy starts at Draft and may be suggested for Allow", TOOLS[SHOPIFY_COPY].tier === "Draft" && TOOLS[SHOPIFY_COPY].suggestsAllow);
t("copy is a granted action, named by the builder's tool", TOOLS[SHOPIFY_COPY].agents === "granted" && TOOLS[SHOPIFY_COPY].grant === "shopify_copy");
t("copy refused for an agent that wasn't granted it", refuseProposal("b_mkt_2", SHOPIFY_COPY, prod, copyOk, 200, ["shopify_product_copy"]) !== null);
t("copy ok", pc(copyOk) === null);
t("copy ok with SEO text only", pc({ before: "0a1b2c3d", seo_title: "Everyday blend", seo_description: "A smooth everyday blend." }) === null);
t("copy refused with no field", pc({ before: "0a1b2c3d" }) !== null);
t("copy refused without the fingerprint it was written against", pc({ description: "x" }) !== null);
t("copy refused with a bad fingerprint", pc({ ...copyOk, before: "nope" }) !== null);
t("copy refused when the description is too long", pc({ ...copyOk, description: "a".repeat(4001) }) !== null);
t("copy refused when the SEO title is too long", pc({ before: "0a1b2c3d", seo_title: "a".repeat(71) }) !== null);
t("copy refused when the SEO description is too long", pc({ before: "0a1b2c3d", seo_description: "a".repeat(321) }) !== null);
t("copy refused with HTML", pc({ ...copyOk, description: "<b>Bold</b> claim" }) !== null);
t("copy refused with an entity", pc({ ...copyOk, description: "Fish &amp; chips" }) !== null);
t("copy refused with a link", pc({ ...copyOk, description: "See https://example.com" }) !== null);
t("copy refused with a markdown link", pc({ ...copyOk, description: "See [here](x)" }) !== null);
t("copy refused with a line break in the SEO title", pc({ before: "0a1b2c3d", seo_title: "a\nb" }) !== null);
t("copy refused with an extra field", pc({ ...copyOk, title: "New name" }) !== null);
t("copy refused with a price", pc({ ...copyOk, price: "9.99" }) !== null);
t("copy refused on a variant", pc(copyOk, "gid://shopify/ProductVariant/42") !== null);
// facts only from Shopify: numbers and claim words must already be in the product's data
const facts = copyFacts(["Everyday Blend 12 oz", "Packed weekly. Organic leaves, 1,000 bags sold.", "tea", null, "loose-leaf"]);
t("numbers are found and compared without commas", numbersIn("A 1,000-bag run of 12 oz bags, 3.5 stars").join() === "1000,12,3.5");
t("claim words are found by their canonical name", claimsIn("Certified Fair-Trade and gluten free").join() === "certified,fair trade,gluten-free");
t("facts ok when numbers and claims are in the data", refuseCopyFacts("Our organic 12 oz bag, over 1000 sold.", facts) === null);
t("facts refused for a number not in the data", (refuseCopyFacts("A 16 oz bag.", facts) ?? "").includes("16"));
t("facts refused for a year not in the data", refuseCopyFacts("Brewing since 2015.", facts) !== null);
t("facts refused for a claim not in the data", (refuseCopyFacts("Fair trade leaves.", facts) ?? "").includes("fair trade"));
t("facts refused for award-winning not in the data", refuseCopyFacts("Our award-winning blend.", facts) !== null);
t("facts ok with no numbers or claims", refuseCopyFacts("Smooth, sweet and easy to brew.", facts) === null);
// the description's HTML is built in code: escaped, paragraphs and bullets only
t("copy html builds paragraphs and bullets", copyHtml("One\ntwo\n\n- a\n- b") === "<p>One<br>two</p>\n<ul><li>a</li><li>b</li></ul>");
t("copy html escapes everything", copyHtml("5 < 6 & \"x\"") === "<p>5 &lt; 6 &amp; &quot;x&quot;</p>");
t("copy fingerprint changes with the copy", copyPrint("<p>a</p>", "t", "d") === copyPrint("<p>a</p>", "t", "d") && copyPrint("<p>a</p>", "t", "d") !== copyPrint("<p>b</p>", "t", "d") && copyPrint("<p>a</p>", "t", null) !== copyPrint("<p>a</p>", "", "t"));
t("tags refused when not a list", sh({ tags: "VIP" }) !== null);
t("campaign list must be the business's own", refuseCampaignTo("XZRviM", [{ id: "XZRviM" }]) === null && refuseCampaignTo("Other1", [{ id: "XZRviM" }]) !== null);
t("lead with address ok", refuseDraftTo({ email: "Ana@Fleet.coffee", stage: "new" }, new Set()) === null);
t("lead without address refused", refuseDraftTo({ email: null, stage: "new" }, new Set()) !== null);
t("suppressed lead refused", refuseDraftTo({ email: "ana@fleet.coffee", stage: "new" }, new Set(["ana@fleet.coffee"])) !== null);
t("lost lead refused", refuseDraftTo({ email: "ana@fleet.coffee", stage: "lost" }, new Set()) !== null);
// granted actions (card 250): any agent whose active spec holds the action's tool, refused otherwise
const granted: ActionDef = { agents: "granted", grant: "calendar_hold", tier: "Draft", fields: ["title"], suggestsAllow: true };
t("granted: agent holding the tool may propose", refuseAgent(granted, "calendar.hold", "b_sales_3", ["calendar_events", "calendar_hold"]) === null);
t("granted: agent without the tool refused", refuseAgent(granted, "calendar.hold", "b_sales_3", ["calendar_events"]) !== null);
t("granted: unreadable spec refused", refuseAgent(granted, "calendar.hold", "b_sales_3", null) !== null);
t("granted: no tool named refused", refuseAgent({ ...granted, grant: undefined }, "calendar.hold", "b_sales_3", ["calendar_hold"]) !== null);
// Mercury receipt, category and memo: any agent or job step the owner gives it to (decided 2026-12-14), never without the grant
t("annotate: granted, by its own tool", TOOLS[ANNOTATE].agents === "granted" && (TOOLS[ANNOTATE] as ActionDef).grant === "mercury_propose_annotation");
t("annotate: ok for a step given it", refuseProposal("jd_step", ANNOTATE, "00000000-0000-0000-0000-000000000000", { note: "x" }, 200, ["mercury_propose_annotation"]) === null);
t("annotate: refused without the grant", refuseProposal("jd_step", ANNOTATE, "00000000-0000-0000-0000-000000000000", { note: "x" }, 200, ["mercury_charges"]) !== null);
t("annotate: still never an amount or a delete", refuseProposal("jd_step", ANNOTATE, "00000000-0000-0000-0000-000000000000", { amount: 5 }, 200, ["mercury_propose_annotation"]) !== null);
t("first emails: drafts granted by their own tool, never suggested for Allow", (TOOLS[DRAFT_EMAIL] as ActionDef).grant === "gmail_draft_lead" && TOOLS[DRAFT_EMAIL].suggestsAllow === false);
t("every action type starts at Draft", Object.values(TOOLS).every((d) => d.tier === "Draft"));
t("every granted action names its tool", Object.values(TOOLS as Record<string, ActionDef>).every((d) => d.agents !== "granted" || !!d.grant));

// calendar holds (card 251): the first granted action type
const nowMs = Date.parse("2026-11-24T14:52:00Z");
const hold = { title: "Write the newsletter", start: "2026-11-24T11:00:00-06:00", end: "2026-11-24T12:00:00-06:00" };
const holdAt = `${hold.start}/${hold.end}`;
t("hold: granted, Draft, suggested, given as calendar_hold", TOOLS[CALENDAR_HOLD].agents === "granted" && TOOLS[CALENDAR_HOLD].grant === "calendar_hold" && TOOLS[CALENDAR_HOLD].tier === "Draft" && TOOLS[CALENDAR_HOLD].suggestsAllow);
t("hold: ok for an agent given it", refuseProposal("b_ops_1", CALENDAR_HOLD, holdAt, hold, 200, ["calendar_free_time", "calendar_hold"], nowMs) === null);
t("hold: refused for an agent not given it", refuseProposal("b_ops_1", CALENDAR_HOLD, holdAt, hold, 200, ["calendar_free_time"], nowMs) !== null);
t("hold: refused when the spec can't be read", refuseProposal("bookkeeper", CALENDAR_HOLD, holdAt, hold, 200, null, nowMs) !== null);
t("hold: refused when the target isn't its own time", refuseProposal("b_ops_1", CALENDAR_HOLD, "2026-11-25T11:00:00-06:00/2026-11-25T12:00:00-06:00", hold, 200, ["calendar_hold"], nowMs) !== null);
t("hold: refused with a guest", refuseProposal("b_ops_1", CALENDAR_HOLD, holdAt, { ...hold, attendees: "x@y.example" }, 200, ["calendar_hold"], nowMs) !== null);
t("hold: refused in the past", refuseProposal("b_ops_1", CALENDAR_HOLD, holdAt, hold, 200, ["calendar_hold"], Date.parse("2026-11-24T18:00:00Z")) !== null);

// Mailchimp drafts (card 252): granted, to one of the business's audiences
t("mailchimp: granted, Draft, suggested", TOOLS[MAILCHIMP_DRAFT].agents === "granted" && TOOLS[MAILCHIMP_DRAFT].grant === "mailchimp_campaign_draft" && TOOLS[MAILCHIMP_DRAFT].tier === "Draft");
t("mailchimp: ok for an agent given it", refuseProposal("b_mkt_1", MAILCHIMP_DRAFT, "a1b2c3d4e5", camp, 200, ["mailchimp_campaign_draft"]) === null);
t("mailchimp: refused for an agent not given it", refuseProposal("campaign_writer", MAILCHIMP_DRAFT, "a1b2c3d4e5", camp, 200, []) !== null);
t("mailchimp: refused on a non-audience target", refuseProposal("b_mkt_1", MAILCHIMP_DRAFT, "../lists", camp, 200, ["mailchimp_campaign_draft"]) !== null);
t("mailchimp: refused with a merge tag", refuseProposal("b_mkt_1", MAILCHIMP_DRAFT, "a1b2c3d4e5", { ...camp, body: "Hi *|FNAME|*" }, 200, ["mailchimp_campaign_draft"]) !== null);

// WooCommerce order notes (card 254): granted, one private note on one order
t("woo: granted, Draft, suggested", TOOLS[WOO_NOTE].agents === "granted" && TOOLS[WOO_NOTE].grant === "woo_order_note" && TOOLS[WOO_NOTE].tier === "Draft" && TOOLS[WOO_NOTE].suggestsAllow);
t("woo: ok for an agent given it", refuseProposal("b_ops_1", WOO_NOTE, "1234", { note: "Ship Monday" }, 200, ["woo_order_note"]) === null);
t("woo: refused for an agent not given it", refuseProposal("b_ops_1", WOO_NOTE, "1234", { note: "Ship Monday" }, 200, ["woo_orders"]) !== null);
t("woo: refused on a non-order target", refuseProposal("b_ops_1", WOO_NOTE, "1234/refunds", { note: "x" }, 200, ["woo_order_note"]) !== null);
t("woo: refused when it would tell the customer", refuseProposal("b_ops_1", WOO_NOTE, "1234", { note: "x", customer_note: true }, 200, ["woo_order_note"]) !== null);
t("woo: refused with a link", refuseProposal("b_ops_1", WOO_NOTE, "1234", { note: "www.x.example" }, 200, ["woo_order_note"]) !== null);

// HubSpot deal moves (card 253): granted, a stage id and a note on one deal
const mv = { stage: "contractsent", note: "Signed the quote on the call." };
t("hubspot: granted, Draft, suggested", TOOLS[HUBSPOT_MOVE].agents === "granted" && TOOLS[HUBSPOT_MOVE].grant === "hubspot_move_deal" && TOOLS[HUBSPOT_MOVE].tier === "Draft" && TOOLS[HUBSPOT_MOVE].suggestsAllow);
t("hubspot: ok for an agent given it", refuseProposal("b_sales_1", HUBSPOT_MOVE, "11", mv, 200, ["hubspot_move_deal"]) === null);
t("hubspot: refused for an agent not given it", refuseProposal("b_sales_1", HUBSPOT_MOVE, "11", mv, 200, ["hubspot_deals"]) !== null);
t("hubspot: refused on a non-deal target", refuseProposal("b_sales_1", HUBSPOT_MOVE, "11/notes", mv, 200, ["hubspot_move_deal"]) !== null);
t("hubspot: refused with another field", refuseProposal("b_sales_1", HUBSPOT_MOVE, "11", { ...mv, amount: "1" }, 200, ["hubspot_move_deal"]) !== null);
t("hubspot: refused without a note", refuseProposal("b_sales_1", HUBSPOT_MOVE, "11", { stage: "contractsent" }, 200, ["hubspot_move_deal"]) !== null);

// Meta ad pauses (card 255): granted, a result, a period and why, on one ad; the target is the owner's
const pz = { result: "purchase", period: "last_7_days", why: "Cost per purchase is twice your target." };
t("meta: granted, Draft, suggested", TOOLS[META_PAUSE].agents === "granted" && TOOLS[META_PAUSE].grant === "meta_pause_ad" && TOOLS[META_PAUSE].tier === "Draft" && TOOLS[META_PAUSE].suggestsAllow);
t("meta: ok for an agent given it", refuseProposal("b_mkt_1", META_PAUSE, "120210000000001", pz, 200, ["meta_pause_ad"]) === null);
t("meta: refused for an agent not given it", refuseProposal("b_mkt_1", META_PAUSE, "120210000000001", pz, 200, ["meta_ad_results"]) !== null);
t("meta: refused on a non-ad target", refuseProposal("b_mkt_1", META_PAUSE, "act_1", pz, 200, ["meta_pause_ad"]) !== null);
t("meta: refused when the agent names a target", refuseProposal("b_mkt_1", META_PAUSE, "120210000000001", { ...pz, target: 1 }, 200, ["meta_pause_ad"]) !== null);
t("meta: refused with a budget", refuseProposal("b_mkt_1", META_PAUSE, "120210000000001", { ...pz, daily_budget: 10 }, 200, ["meta_pause_ad"]) !== null);

// ---- planWrite: a category already in Mercury is never replaced, in either reply shape
{
  const want = { amountUsd: 129.37, status: "open" };
  const cats = new Set(["k9"]);
  const blank = planWrite({ category_id: "k9" }, { status: "sent", amount: -129.37, categoryData: null, categoryName: null }, want, cats);
  t("a charge with no category gets the approved one", typeof blank !== "string" && blank.categoryId === "k9");
  const byName = planWrite({ category_id: "k9" }, { status: "sent", amount: -129.37, categoryData: null, categoryName: "Software & Subscriptions" }, want, cats);
  t("a category Mercury shows only by name is still left alone", typeof byName !== "string" && !byName.categoryId && byName.skipped.some((x) => x.startsWith("category:")));
  const withFile = planWrite({ attach: true, receipt_path: "x" }, { status: "sent", amount: -129.37, attachments: [{}] }, want, cats);
  t("an attachment Mercury counts is never doubled", typeof withFile !== "string" && !withFile.attach);
  // 2026-12-16: every category from the job "Sort uncategorized expenses" was refused, either "No expense_docs row" or
  // "The charge is marked not needed" (the books' "no receipt needed", set on transfers)
  const live = { status: "sent", amount: -1.74, categoryData: null, categoryName: null };
  const noRow = planWrite({ category_id: "k9" }, live, null, cats);
  t("a job step's category needs no books row", typeof noRow !== "string" && noRow.categoryId === "k9");
  const moneyIn = planWrite({ note: "From savings" }, { ...live, amount: 250 }, null, cats);
  t("a job step's memo may go on money in", typeof moneyIn !== "string" && moneyIn.note === "From savings");
  t("a receipt is never attached without the books row", typeof planWrite({ attach: true, receipt_path: "x" }, live, null, cats) === "string");
  const noReceipt = planWrite({ category_id: "k9", attach: true, receipt_path: "x" }, live, { amountUsd: 1.74, status: "not_needed" }, cats);
  t("no receipt needed still takes a category, never a receipt", typeof noReceipt !== "string" && noReceipt.categoryId === "k9" && !noReceipt.attach);
  t("a personal charge is still refused", typeof planWrite({ category_id: "k9" }, live, { amountUsd: 1.74, status: "personal" }, cats) === "string");
  t("an unsettled charge is still refused", typeof planWrite({ category_id: "k9" }, { ...live, status: "pending" }, null, cats) === "string");
  t("the books row's amount still has to match", typeof planWrite({ category_id: "k9" }, live, { amountUsd: 2, status: "open" }, cats) === "string");
}
// the apply path doesn't refuse a card for having no books row
t("apply needs no expense_docs row", !/No expense_docs row/.test(readFileSync(new URL("../core/gateway/index.ts", import.meta.url), "utf8")));

// every granted action's stage in the catalog checks the run's grants (Klaviyo drafts were refused at stage
// after becoming granted on 2026-12-10, because its stage passed none)
{
  const cat = readFileSync(new URL("../core/tools/catalog.ts", import.meta.url), "utf8");
  for (const m of cat.matchAll(/refuseProposal\(ctx\.agentId, ([A-Z_]+),[^\n]*\);/g)) {
    const tool = (POLICY as unknown as Record<string, string>)[m[1]];
    const def = (TOOLS as Record<string, ActionDef>)[tool];
    if (def?.agents === "granted" && !m[0].includes("ctx.granted")) { fails++; console.error(`FAIL ${m[1]}: its stage doesn't pass ctx.granted`); }
  }
}
// and so does each apply-time check in the gateway: Mercury changes from a job step were all refused on 2026-12-16
// ("hasn't been given mercury_propose_annotation") because the apply check passed no grants
{
  const gw = readFileSync(new URL("../core/gateway/index.ts", import.meta.url), "utf8");
  for (const m of gw.matchAll(/refuseProposal\([^\n]*/g)) {
    if (!/grants|_GRANT/.test(m[0])) { fails++; console.error(`FAIL gateway check passes no grants: ${m[0].slice(0, 90)}`); }
  }
}
console.log(fails ? `${fails} FAILED` : "all passed");
if (fails) process.exit(1);

