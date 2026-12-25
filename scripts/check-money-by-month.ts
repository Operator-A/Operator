// Money in and out by month: `npm run check:money-by-month`. Pure: calendar months in the business's zone, this month
// "so far", transfers between the business's own accounts left out, totals added in cents. And the wiring: a trusted
// calculate tool on Mercury's read sign-in, listed on Mercury's page. No database, no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { firstMonthStart, moneyByMonth, monthNumbers } from "../core/money-month-rules";

assert.equal(firstMonthStart("2026-12-25", 2), "2026-11-01");
assert.equal(firstMonthStart("2026-12-25", 1), "2026-12-01");
assert.equal(firstMonthStart("2026-02-10", 3), "2025-12-01", "rolls back over a year");

const txns = [
  { date: "2026-10-31", amount: -500, kind: "debitCardTransaction", category: "Old" },
  { date: "2026-11-02", amount: -13.62, kind: "debitCardTransaction", category: "Software & Subscriptions" },
  { date: "2026-11-15", amount: -0.1, kind: "debitCardTransaction", category: null },
  { date: "2026-11-15", amount: -0.2, kind: "debitCardTransaction", category: null },
  { date: "2026-11-20", amount: 50, kind: "externalTransfer", category: null },
  { date: "2026-11-21", amount: -200, kind: "internalTransfer", category: null },
  { date: "2026-12-01", amount: -10, kind: "internalTransfer", category: null },
  { date: "2026-12-01", amount: -25.5, kind: "treasuryTransfer", category: null },
  { date: "2026-12-03", amount: -40, kind: "debitCardTransaction", category: "Software & Subscriptions" },
  { date: "2026-12-04", amount: -60, kind: "outgoingPayment", category: "Rent" },
  { date: "2026-12-26", amount: -999, kind: "debitCardTransaction", category: "Future" },
];
const [nov, dec] = moneyByMonth(txns, "2026-12-25", 2);
assert.equal(nov.month, "2026-11");
assert.equal(nov.label, "Nov 1–30, 2026");
assert.equal(nov.soFar, false);
assert.equal(nov.moneyOutUsd, 13.92, "added in cents (0.1 + 0.2 is exactly 0.30)");
assert.equal(nov.moneyInUsd, 50);
assert.equal(nov.netUsd, 36.08);
assert.equal(nov.transactions, 4, "the internal transfer is left out");
assert.deepEqual(nov.outByCategory, [{ category: "Software & Subscriptions", usd: 13.62 }, { category: "Uncategorized", usd: 0.3 }]);
assert.equal(dec.label, "Dec 1–25, 2026 (so far)");
assert.equal(dec.soFar, true);
assert.equal(dec.moneyOutUsd, 100, "transfers to the business's own accounts and days after today are left out");
assert.deepEqual(dec.outByCategory.map((c) => c.category), ["Rent", "Software & Subscriptions"], "largest first");
assert.deepEqual(monthNumbers([nov, dec]), { money_out_this_month_usd: 100, money_in_this_month_usd: 0, money_out_last_month_usd: 13.92, money_in_last_month_usd: 50 });
assert.equal(moneyByMonth([], "2026-12-25", 99).length, 12, "at most 12 months");
assert.equal(moneyByMonth([], "2026-12-25", 0).length, 1, "at least one");
assert.equal(moneyByMonth([], "2027-03-05", 2)[0].label, "Feb 1–28, 2027");

// wiring
const cat = readFileSync("core/tools/catalog.ts", "utf8");
const def = cat.slice(cat.indexOf('id: "calc_money_by_month"'), cat.indexOf("// ---- Mercury (read-only token"));
assert.match(def, /kind: "calculate"/);
assert.match(def, /trusted: true/, "returns only numbers and Mercury's own category names");
assert.match(def, /needs: MERCURY/);
assert.doesNotMatch(def, /picks/, "it picks nothing an action could use");
assert.match(cat, /No totals: for money out or in per month, use Money in and out by month/, "Charges points to it");
assert.match(readFileSync("core/connection-tools-rules.ts", "utf8"), /listTransactions: \{[^}]*calc_money_by_month/, "Mercury's page lists it");
console.log("money by month: ok");
