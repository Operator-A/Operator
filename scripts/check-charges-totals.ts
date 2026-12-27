// Charges' totals by month: `npm run check:charges-totals`. Pure: calendar months, a part month says which days it covers,
// moves between the business's own accounts left out, added in cents. And the wiring: they come with Charges itself, over
// every transaction, so no step needs another tool for them. No database, no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { moneyByMonth, txnDay } from "../core/money-month-rules";
import { pageResult } from "../core/result-pages";

assert.equal(txnDay("2026-12-01", "America/Chicago"), "2026-12-01", "a bare day never shifts");
assert.equal(txnDay("2026-12-01T03:00:00Z", "America/Chicago"), "2026-11-30", "a time counts on the business's own day");
assert.equal(txnDay(null, "America/Chicago"), "");

const card = "debitCardTransaction";
const txns = [
  { date: "2026-10-31", amount: -500, kind: card },
  { date: "2026-11-02", amount: -13.62, kind: card, category: "Software" },
  { date: "2026-11-15", amount: -0.1, kind: card },
  { date: "2026-11-15", amount: -0.2, kind: card },
  { date: "2026-11-20", amount: 50, kind: "externalTransfer" },
  { date: "2026-11-30", amount: -200, kind: "internalTransfer" },
  { date: "2026-12-01", amount: 10, kind: "internalTransfer" },
  { date: "2026-12-02", amount: -25.5, kind: "treasuryTransfer" },
  { date: "2026-12-03", amount: -40, kind: card, category: "Software" },
  { date: "2026-12-25", amount: -60, kind: "outgoingPayment", category: "Rent" },
];
const [nov, dec, ...more] = moneyByMonth(txns, "2026-11-01", "2026-12-25");
assert.equal(more.length, 0);
assert.deepEqual(nov, { month: "2026-11", from: "2026-11-01", to: "2026-11-30", wholeMonth: true, moneyOutUsd: 13.92, moneyInUsd: 50, netUsd: 36.08, transactions: 4, outByCategory: [{ category: "Software", usd: 13.62 }, { category: "No category", usd: 0.3 }] });
assert.equal(dec.to, "2026-12-25");
assert.equal(dec.wholeMonth, false, "this month isn't over");
assert.equal(dec.moneyOutUsd, 100, "today counts, own-account moves don't");
assert.equal(dec.moneyInUsd, 0);
const part = moneyByMonth(txns, "2026-11-10", "2026-12-25")[0];
assert.deepEqual([part.from, part.wholeMonth, part.moneyOutUsd], ["2026-11-10", false, 0.3], "a part month says so");
assert.deepEqual(moneyByMonth([], "2026-12-20", "2027-01-05").map((m) => m.month), ["2026-12", "2027-01"], "over a new year");
assert.equal(moneyByMonth([], "2027-02-01", "2027-03-01")[0].to, "2027-02-28");

// a long list still pages by its charges, with the totals on every page
const data = { byMonth: [nov, dec], charges: Array.from({ length: 200 }, (_, i) => ({ pick: `c${i + 1}`, date: "2026-12-03", merchant: "A shop with a long name", amountUsd: -1, kind: card, category: "Software", memo: null })) };
const paged = pageResult(data, JSON.stringify(data));
assert.equal(paged.list, "charges");
assert.ok(paged.pages.length > 1 && paged.pages.every((p) => p.includes('"moneyOutUsd":13.92')));

const cat = readFileSync("core/tools/catalog.ts", "utf8");
const def = cat.slice(cat.indexOf('id: "mercury_charges"'), cat.indexOf('id: "mercury_categories"'));
assert.match(def, /moneyByMonth\(txns\.map/, "added up over every transaction, not only the 200 shown");
assert.match(def, /byMonth, note:/);
console.log("charges totals: ok");
