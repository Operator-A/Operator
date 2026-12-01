// Days of stock left (core/stock-rules.ts, docs/stock.md, task-first onboarding slice 4): units sold per item over the
// window, the "running low" line, and the items that run out within it, lowest first, all worked out in code. Plus the
// wiring: one fixed read-only query on our Shopify server, named on the profile, read by the catalog tool, and the
// sell-out warning's pack reads it. Pure: reads files, no database, no network. Run: npm run check:stock
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { daysOfStock, lowDays, soldByVariant, LOW_DAYS, MAX_STOCK_ROWS, STOCK_WINDOW_DAYS, type VariantStock } from "../core/stock-rules";
import { CORE_SHOPIFY, assertReadOnly, type ShopifyCtx } from "../core/shopify-rules";
import { SHOPIFY_TOOLS } from "../core/shopify-queries";

const read = (f: string) => readFileSync(f, "utf8");

// ---- units sold per item
{
  const m = soldByVariant([
    { variant: "a", quantity: 2 }, { variant: "a", quantity: 3 }, { variant: "b", quantity: 1 },
    { variant: null, quantity: 9 }, { variant: "c", quantity: 0 }, { variant: "c", quantity: -2 }, { variant: "d", quantity: Number.NaN }, { variant: "e", quantity: 1.6 },
  ]);
  assert.deepEqual([...m], [["a", 5], ["b", 1], ["e", 2]], "summed per item; no item, zero, negative or not a number is skipped; whole units");
  assert.equal(soldByVariant([]).size, 0);
}

// ---- the "running low" line
assert.equal(lowDays(undefined), LOW_DAYS.start);
assert.equal(lowDays("nope"), LOW_DAYS.start);
assert.equal(lowDays(7), 7);
assert.equal(lowDays("21"), 21, "a number typed as text");
assert.equal(lowDays(6.6), 7, "whole days");
assert.equal(lowDays(0), LOW_DAYS.min);
assert.equal(lowDays(999), LOW_DAYS.max);
assert.equal(STOCK_WINDOW_DAYS, 30);

// ---- days of stock left
const item = (id: string, available: number, name = id): VariantStock => ({ id, name, sku: null, available });
{
  // 30 sold in 30 days = 1 a day
  const r = daysOfStock([item("a", 5), item("b", 20), item("c", 100), item("quiet", 0)], new Map([["a", 30], ["b", 30], ["c", 30]]));
  assert.deepEqual(r.rows.map((x) => [x.name, x.days_left]), [["a", 5]], "5 days at 1 a day; 20 and 100 days aren't under 14; an item that didn't sell isn't listed");
  assert.deepEqual([r.counted, r.selling], [4, 3]);
  assert.deepEqual(r.rows[0], { name: "a", sku: null, available: 5, sold: 30, per_day: 1, days_left: 5 });
}
{
  const r = daysOfStock([item("over", -4), item("out", 0), item("slow", 1)], new Map([["over", 3], ["out", 9], ["slow", 1]]));
  assert.deepEqual(r.rows.map((x) => [x.name, x.available, x.days_left]), [["out", 0, 0], ["over", 0, 0]], "oversold counts as none left; ties go to the most sold; 1 left at 1 a month is 30 days");
}
assert.equal(daysOfStock([item("a", 1)], new Map([["a", 7]])).rows[0].per_day, 0.23, "units a day to two places");
{
  // 10 left, 7 sold in 30 days: 42.86 days, floored to 42; listed only when the line is above it
  assert.equal(daysOfStock([item("a", 10)], new Map([["a", 7]])).rows.length, 0);
  assert.equal(daysOfStock([item("a", 10)], new Map([["a", 7]]), { low: 43 }).rows[0].days_left, 42, "whole days, rounded down");
  assert.equal(daysOfStock([item("a", 10)], new Map([["a", 7]]), { low: 42 }).rows.length, 0, "exactly at the line isn't under it");
  assert.equal(daysOfStock([item("a", 10)], new Map([["a", 10]]), { windowDays: 7, low: 14 }).rows[0].days_left, 7, "another window");
}
{
  const r = daysOfStock([item("b", 2, "Bravo"), item("a", 2, "Alpha"), item("c", 1, "Charlie")], new Map([["a", 30], ["b", 30], ["c", 30]]));
  assert.deepEqual(r.rows.map((x) => x.name), ["Charlie", "Alpha", "Bravo"], "lowest first, then by name");
}
{
  const many = Array.from({ length: MAX_STOCK_ROWS + 20 }, (_, i) => item(`v${i}`, i % 5));
  const r = daysOfStock(many, new Map(many.map((v) => [v.id, 30])));
  assert.equal(r.rows.length, MAX_STOCK_ROWS, "at most MAX_STOCK_ROWS go back to an agent");
  assert.equal(r.selling, MAX_STOCK_ROWS + 20, "the counts still cover every item");
}
assert.deepEqual(daysOfStock([], new Map()), { rows: [], counted: 0, selling: 0 });

// ---- one fixed read-only query on our Shopify server, named on the profile
{
  const q = CORE_SHOPIFY.find((x) => x.tool === "shopify_variant_stock");
  const ctx = { productCollections: [], productFields: [] } as unknown as ShopifyCtx;
  assert.ok(q, "the query is one of our server's fixed queries");
  assert.doesNotThrow(() => assertReadOnly(q!.doc), "a single named query");
  assert.ok(SHOPIFY_TOOLS.includes("shopify_variant_stock"), "named on the Shopify profile's read tools");
  assert.doesNotMatch(q!.doc, /customer|email|address|phone/i, "no customer data");
  assert.deepEqual(q!.variables({}, ctx), { variables: { after: null } });
  assert.ok("problem" in q!.variables({ after: "not a cursor; drop" }, ctx), "a cursor must look like a cursor");
}

// ---- the tool works it out in code; the sell-out warning reads it
{
  const cat = read("core/tools/catalog.ts");
  const fn = cat.slice(cat.indexOf('id: "calc_days_of_stock"'), cat.indexOf('id: "calc_sales_gap"'));
  assert.match(fn, /kind: "calculate"/);
  assert.match(fn, /variantStock\(\)/);
  assert.match(fn, /ordersBetween\(await orgDate\(STOCK_WINDOW_DAYS\), await orgDate\(0\)\)/, "the last 30 whole days");
  assert.match(fn, /daysOfStock\(stock, sold, \{ low \}\)/, "the numbers come from stock-rules");
  assert.match(read("integrations/shopify/stock.ts"), /callMcpTool\("shopify", "shopify_variant_stock"/, "read through the one tool path");
  const pack = JSON.parse(read("packs/stock-watcher.json"));
  assert.deepEqual(pack.playbook, [{ tool: "calc_days_of_stock", input: {} }]);
  assert.deepEqual(pack.spec.tools, ["calc_days_of_stock", "propose"], "reads only; no store action");
  assert.equal(pack.starts.days, "mondays", "each Monday, as the task says");
  assert.match(read("core/packs.ts"), /stockWatcher\]/, "a built-in pack");
  const task = JSON.parse(read("tasks/catalog.json")).tasks.find((t: { id: string }) => t.id === "sell-out-warning");
  assert.equal(task.pack, "stock-watcher", "the sell-out warning is live");
}

console.log("check:stock ok");
