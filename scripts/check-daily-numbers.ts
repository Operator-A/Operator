// The daily numbers (core/daily-numbers-rules.ts, docs/daily-numbers.md): `npm run check:daily-numbers`.
// Pure: no database, no network. Every number is code's; a missing cost is left out, never guessed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { channelOf, daySnapshot, daysToSave, saveRound, shopifyCost, SAVE_DAYS, type SnapOrder } from "../core/daily-numbers-rules";

// ---- sales channels, in words
assert.equal(channelOf("web"), "online store");
assert.equal(channelOf("pos"), "point of sale");
assert.equal(channelOf("shopify_draft_order"), "draft orders");
assert.equal(channelOf(" Web "), "online store");
assert.equal(channelOf(""), "other");
assert.equal(channelOf(null), "other");
assert.equal(channelOf("<script>"), "script");
assert.equal(channelOf("!!!"), "other");
assert.equal(channelOf("x".repeat(80)).length, 40);

// ---- Shopify's unit cost: quantity × cost, uncosted lines counted
assert.deepEqual(shopifyCost([{ quantity: 2, unitCost: 4.5 }, { quantity: 1, unitCost: 3.333 }]), { usd: 12.33, uncosted: 0 });
assert.deepEqual(shopifyCost([{ quantity: 3, unitCost: null }, { quantity: 1, unitCost: -1 }, { quantity: 1, unitCost: NaN }, { quantity: 2, unitCost: 1 }]), { usd: 2, uncosted: 5 });
assert.deepEqual(shopifyCost([]), { usd: 0, uncosted: 0 });

// ---- one day
const o = (total: number, goods: number, repeat = false, channel = "online store"): SnapOrder => ({ total, goods, repeat, channel });
const day = [o(50, 40), o(30, 25, true), o(20.005, 18, false, "point of sale")];
const r = daySnapshot("2026-11-18", day, { source: "own", usd: 33 }, 1234.5);
assert.equal(r.revenue, 100.01);
assert.equal(r.goods, 83);
assert.equal(r.orders, 3);
assert.equal(r.aov, 33.34);
assert.equal(r.repeat_rate, 0.3333);
assert.equal(r.cost_of_goods, 33);
assert.equal(r.margin, 0.6024, "margin is (goods − cost) / goods");
assert.equal(r.cost_source, "own");
assert.equal(r.cash_usd, 1234.5);
assert.deepEqual(r.detail.byChannel, { "online store": { orders: 2, revenue: 80 }, "point of sale": { orders: 1, revenue: 20.01 } });
assert.equal(r.detail.costNote, undefined);
assert.deepEqual(r.detail.failed, []);

// each cost source
const none = daySnapshot("2026-11-18", day, { source: "none", usd: null }, null);
assert.equal(none.cost_of_goods, null); assert.equal(none.margin, null); assert.equal(none.cost_source, "none");
const shop = daySnapshot("2026-11-18", day, { source: "shopify", usd: 41.5, note: "2 items have no cost in Shopify" }, null);
assert.equal(shop.cost_of_goods, 41.5); assert.equal(shop.margin, 0.5); assert.equal(shop.detail.costNote, "2 items have no cost in Shopify");
const failed = daySnapshot("2026-11-18", day, { source: "own", usd: null, note: "The tool didn't answer." }, null, ["mercury"]);
assert.equal(failed.cost_of_goods, null); assert.equal(failed.margin, null); assert.equal(failed.cost_source, "own");
assert.equal(failed.detail.costNote, "The tool didn't answer."); assert.deepEqual(failed.detail.failed, ["mercury"]);
// a bad cost is left out, never a margin from it
for (const usd of [-5, NaN, Infinity]) assert.equal(daySnapshot("d", day, { source: "own", usd }, null).margin, null, String(usd));

// no orders, no goods: nothing divides by zero
const empty = daySnapshot("2026-11-18", [], { source: "shopify", usd: 0 }, 10);
assert.deepEqual([empty.revenue, empty.goods, empty.orders, empty.aov, empty.repeat_rate, empty.margin], [0, 0, 0, null, null, null]);
assert.equal(empty.cost_of_goods, 0);

// ---- the store reads only, and no coffee words in core
const src = readFileSync("core/daily-numbers.ts", "utf8") + readFileSync("core/daily-numbers-rules.ts", "utf8");
assert.doesNotMatch(src, /\bgreen|roast|coffee|\blots?\b/i, "core's daily numbers know nothing of coffee");
assert.match(readFileSync("core/daily-numbers.ts", "utf8"), /orgDate\(1\)/, "an own cost number is read for yesterday only");

// ---- the scheduler saves the days itself (the agents that did were removed in jobs slice 2)
// nothing saved: yesterday first, then the oldest missing days, at most perRound
const fresh = daysToSave([], "2026-12-16");
assert.equal(fresh[0], "2026-12-16");
assert.deepEqual(fresh.slice(1), ["2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08"]);
assert.equal(fresh.length, SAVE_DAYS.perRound);
// the case that was found: only Dec 8 and 9 saved; yesterday saved means only the gaps, never a saved day again
assert.ok(!daysToSave(["2026-12-08", "2026-12-09"], "2026-12-16").includes("2026-12-08"));
assert.deepEqual(daysToSave(["2026-12-16"], "2026-12-16")[0], "2026-12-03");
// every day of the two weeks saved: nothing to do; a day before the window is never asked for
const full = Array.from({ length: 14 }, (_, i) => `2026-12-${String(3 + i).padStart(2, "0")}`);
assert.deepEqual(daysToSave(full, "2026-12-16"), []);
assert.ok(daysToSave([], "2026-12-16").every((d) => d >= "2026-12-03" && d <= "2026-12-16"));
// across a month end
assert.ok(daysToSave(["2026-12-01"], "2026-12-01").includes("2026-11-18"));
// once an hour: only the first 15-minute round of the hour
assert.equal(saveRound(Date.parse("2026-12-17T14:05:00Z")), true);
assert.equal(saveRound(Date.parse("2026-12-17T14:20:00Z")), false);
// wired into the scheduler, in code with no model, only while the store is connected, and never today's cash on an earlier day
const dispatch = readFileSync("app/api/dispatch/route.ts", "utf8");
assert.match(dispatch, /saveDailyNumbers\(now\)\.catch/, "the scheduler saves the daily numbers and a failure never stops it");
const live = readFileSync("core/daily-numbers.ts", "utf8");
assert.match(live, /localReady\("shopify"\)/, "only while Shopify is connected");
assert.match(live, /noCash: d !== yesterday/, "an earlier day gets no cash: Mercury gives today's balance only");
assert.doesNotMatch(live, /llm|callModel|anthropic/i, "no model touches the daily numbers");

console.log("check:daily-numbers ok");
