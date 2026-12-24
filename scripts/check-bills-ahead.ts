// Bills ahead (every connector tool in jobs, slice 4): `npm run check:bills-ahead`. Pure: a bill's amount and due date are
// read in code (labelled amounts first, a lone amount next, else "amount not found"; dates in four shapes, a missing year
// rolled forward), a bill counts as paid only by money out to the same biller for the same amount on or after the email,
// monthly Mercury repeats become estimates and aren't counted twice, and every total and the cash left are added in cents.
// And the wiring: the tool is a calculate tool on Mercury and Gmail (read only), untrusted, and nothing it returns picks a
// payee. No database, no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BILL_LIMITS, BILL_QUERY, billAmount, billDue, billerOf, billsAhead, forwardedFrom, mainWord, notABill, paymentFor, readBill, repeats, sameBiller, type BillMail, type BillTxn } from "../core/bills-ahead-rules";
import { checkMailQuery } from "../core/gmail-reads-rules";

// ---- amounts
assert.equal(billAmount("Your statement is ready.\nTotal: $12.00\nAmount due: $1,234.56"), 1234.56, "the amount due beats a plain total");
assert.equal(billAmount("Balance due $89.10 by Jan 3"), 89.1);
assert.equal(billAmount("Please pay $45"), 45, "whole dollars");
assert.equal(billAmount("Thanks for your order of $19.99."), 19.99, "one amount alone counts");
assert.equal(billAmount("Plans from $10.00 to $20.00 a month"), null, "two amounts and no label: amount not found");
assert.equal(billAmount("Your bill is ready to view."), null);
assert.equal(billAmount("Amount due: $0.00"), null, "nothing owed is no amount");

assert.equal(billAmount("Your invoice is attached.\nInvoice number: 5762\nSubtotal in USD $27.00\nTotal in USD $29.04"), 29.04, "the total, not the subtotal above it");
assert.equal(billAmount("Sub-total: $10.00\nTotal: $11.00"), 11);

// ---- due dates
assert.equal(billDue("Payment due: January 15, 2027", "2026-12-20"), "2027-01-15");
assert.equal(billDue("Due date 01/05/2027", "2026-12-20"), "2027-01-05");
assert.equal(billDue("Due by Jan 5", "2026-12-20"), "2027-01-05", "a date with no year rolls to the next one");
assert.equal(billDue("Due on Dec 28", "2026-12-20"), "2026-12-28");
assert.equal(billDue("due 2027-02-01", "2026-12-20"), "2027-02-01");
assert.equal(billDue("Due 5 February 2027", "2026-12-20"), "2027-02-05");
assert.equal(billDue("Due date: 02/30/2027", "2026-12-20"), null, "no such day");
assert.equal(billDue("Your invoice is attached.", "2026-12-20"), null);

// ---- billers
assert.equal(mainWord("billing.example.co.uk"), "example");
assert.equal(mainWord("mail.power.com"), "power");
assert.equal(billerOf("", "billing.power.com"), "power");
assert.equal(billerOf("City Power", "x.com"), "City Power");
assert.ok(sameBiller("City Power", "billing.citypower.com", "CITYPOWER AUTOPAY"));
assert.ok(sameBiller("Acme Software", "acme.io", "ACME SOFTWARE INC"));
assert.ok(!sameBiller("Billing Team", "invoice.com", "Totally Else"), "generic words never match");

// ---- paid or not
const mail = (id: string, from: string, domain: string, subject: string, date: string, text: string): BillMail => ({ id, from, domain, subject, date, text });
const power = readBill(mail("m1", "City Power", "citypower.com", "Your bill", "2026-12-10", "Amount due: $120.40\nDue date: 12/30/2026"));
assert.deepEqual([power.amount, power.due, power.emailed], [120.4, "2026-12-30", "2026-12-10"]);
assert.ok(paymentFor(power, "citypower.com", [{ date: "2026-12-15", merchant: "CITYPOWER", amount: -120.4 }]), "paid: same biller, same amount, after the email");
assert.ok(!paymentFor(power, "citypower.com", [{ date: "2026-11-01", merchant: "CITYPOWER", amount: -120.4 }]), "a payment long before the email is last month's");
assert.ok(!paymentFor(power, "citypower.com", [{ date: "2026-12-15", merchant: "CITYPOWER", amount: -99 }]), "another amount isn't this bill");
assert.ok(!paymentFor(power, "citypower.com", [{ date: "2026-12-15", merchant: "GROCER", amount: -120.4 }]), "another payee isn't this bill");
assert.ok(!paymentFor(power, "citypower.com", [{ date: "2026-12-15", merchant: "CITYPOWER", amount: 120.4 }]), "money in never pays a bill");

// ---- repeats
const monthly: BillTxn[] = [
  { date: "2026-09-03", merchant: "Cloud Host", amount: -49 }, { date: "2026-10-03", merchant: "Cloud Host", amount: -49 },
  { date: "2026-11-03", merchant: "Cloud Host", amount: -52 }, { date: "2026-12-03", merchant: "Cloud Host", amount: -49 },
];
const r = repeats(monthly, "2026-12-23");
assert.equal(r.length, 1);
assert.deepEqual([r[0].next, r[0].amount, r[0].every, r[0].seen], ["2027-01-02", 49, 30, 4], "next day from the usual gap, the usual amount");
assert.equal(repeats([{ date: "2026-12-01", merchant: "Once", amount: -10 }], "2026-12-23").length, 0, "once isn't a repeat");
assert.equal(repeats([{ date: "2026-12-01", merchant: "Weekly", amount: -10 }, { date: "2026-12-08", merchant: "Weekly", amount: -10 }], "2026-12-23").length, 0, "only monthly repeats");
assert.equal(repeats([{ date: "2026-10-01", merchant: "Wild", amount: -10 }, { date: "2026-11-01", merchant: "Wild", amount: -90 }], "2026-12-23").length, 0, "amounts too far apart");
assert.equal(repeats([{ date: "2026-06-01", merchant: "Gone", amount: -10 }, { date: "2026-07-01", merchant: "Gone", amount: -10 }], "2026-12-23").length, 0, "a repeat that stopped months ago");
assert.equal(repeats([{ date: "2026-10-01", merchant: "Pay in", amount: 10 }, { date: "2026-11-01", merchant: "Pay in", amount: 10 }], "2026-12-23").length, 0, "money in is never a bill");

// ---- the list ahead
const out = billsAhead({
  today: "2026-12-23", days: 30, cash: 1000,
  mails: [
    mail("m1", "City Power", "citypower.com", "Your bill", "2026-12-10", "Amount due: $120.40\nDue date: 12/30/2026"),
    mail("m2", "Water Co", "water.com", "Statement", "2026-11-20", "Amount due: $30.10 Due by Dec 15"),
    mail("m3", "Acme Software", "acme.io", "Invoice 42", "2026-12-20", "Total due $200.00 due 2027-03-01"),
    mail("m4", "Phone Co", "phone.com", "Bill ready", "2026-12-18", "Your bill is ready to view."),
    mail("m5", "Insure", "insure.com", "Renewal", "2026-12-01", "Amount due: $75.00 Due 01/10/2027"),
    mail("m6", "Insure", "insure.com", "Renewal", "2026-12-01", "Amount due: $75.00 Due 01/10/2027"),
  ],
  txns: [{ date: "2026-12-12", merchant: "INSURE PAYMENT", amount: -75 }, ...monthly, { date: "2026-10-20", merchant: "Phone Co", amount: -40 }, { date: "2026-11-20", merchant: "Phone Co", amount: -40 }],
});
assert.deepEqual(out.data.paid.map((p) => p.biller), ["Insure"], "the paid bill is shown as paid, once");
assert.deepEqual(out.data.owed.map((b) => [b.biller, b.amountUsd, b.due, "overdue" in b]), [["Water Co", 30.1, "2026-12-15", true], ["City Power", 120.4, "2026-12-30", false]], "owed, by due date, overdue marked");
assert.deepEqual(out.data.estimates.map((e) => e.merchant), ["Cloud Host"], "a repeat with an emailed bill from the same biller isn't counted twice");
assert.deepEqual(out.data.notCounted.map((n) => n.why), ["amount not found", "due after 2027-01-22"]);
assert.equal(out.numbers.bills_found, 5, "the same email twice is one bill");
assert.equal(out.numbers.bills_owed_usd, 150.5);
assert.equal(out.numbers.bills_overdue_usd, 30.1);
assert.equal(out.numbers.repeats_ahead_usd, 49);
assert.equal(out.numbers.total_ahead_usd, 199.5, "totals added in cents");
assert.equal(out.numbers.cash_after_usd, 800.5);
assert.equal(out.numbers.amounts_not_found, 1);
const noCash = billsAhead({ today: "2026-12-23", days: 999, cash: null, mails: [], txns: [] });
assert.equal(noCash.numbers.days, BILL_LIMITS.horizonMax, "the horizon is capped");
assert.ok(!("cash_after_usd" in noCash.numbers) && /Cash isn't set up/.test(String(noCash.data.note)));
assert.equal(billsAhead({ today: "2026-12-23", days: 30, cash: 0, mails: Array.from({ length: 30 }, (_, i) => mail(`id${i}`, `S${i}`, `s${i}.com`, "Bill", "2026-12-20", `Amount due: $${i + 1}.00`)), txns: [] }).numbers.bills_found, BILL_LIMITS.emails, "at most 20 emails a run");
assert.ok(!JSON.stringify(out).includes("@"), "no address in what it returns");

// ---- emails that aren't money owed (fix 2026-12-23: these were added up as owed on a first real run)
for (const [s, t, why] of [
  ["We received your subscription payment!", "Total: $40.51", /receipt/],
  ["Payment received", "Amount: $9.00", /receipt/],
  ["Your receipt from Acme", "Total $12.00", /receipt/],
  ["Your credit note is available", "Total: $34.18", /credit/],
  ["Your refund is on its way", "$20.00", /credit or refund/],
  ["Payment processing has resumed", "We sent a $1 test.", /doesn't say/],
  ["Fwd: Your store bill", "Subtotal $129.37\nTotal due $0.00 USD", /nothing is due/],
] as const) assert.match(notABill(s, `${s}\n${t}`, null) ?? "", why, s);
for (const [s, t] of [
  ["Your bill is ready", "See it online."], ["Invoice 42", "Total $12.00"], ["Monthly update", "Amount due: $5.00"],
  ["We haven't received your payment", "Amount due: $80.00"], ["Payment not received: invoice 9", "Total $80.00"],
  ["Payment failed", "Balance due $15.00"], ["Your bill", "Previous balance due $0.00\nAmount due: $44.00"],
] as const) assert.equal(notABill(s, `${s}\n${t}`, null), null, `${s} is still a bill`);
assert.equal(notABill("Account notice", "Please pay by then.", "2027-01-05"), null, "a due date makes it a bill");
const real = billsAhead({
  today: "2026-12-23", days: 30, cash: 100, txns: monthly,
  mails: [
    mail("n1", "Bank", "bank.com", "Payment processing has resumed", "2026-12-11", "We sent a $1 test."),
    mail("n2", "Books Co", "books.com", "Your credit note is available", "2026-12-02", "Total: $34.18"),
    mail("n3", "Cloud Host", "cloudhost.com", "We received your subscription payment!", "2026-11-28", "Total: $40.51"),
    mail("n4", "City Power", "citypower.com", "Your bill", "2026-12-10", "Amount due: $20.00"),
  ],
});
assert.equal(real.numbers.bills_owed_usd, 20, "only the bill is owed");
assert.equal(real.numbers.total_ahead_usd, 69, "the receipt doesn't hide the same biller's repeat");
assert.deepEqual([real.numbers.bills_found, real.numbers.emails_not_bills, real.numbers.amounts_not_found], [1, 3, 0]);
assert.equal(real.data.notCounted.length, 3, "each is still listed, with why");

// ---- a PDF read out in columns, a forwarded bill, and a bill charged automatically (fix 2026-12-24, from a real run)
const COLUMNS = "Invoice\n$28.14\nHost Suite\nTotal in USD\n$26.40\n$1.32\n$0.42\n$28.14\nSummary for Nov 1, 2026 - Nov 30, 2026\nSubtotal in USD\nState sales tax (6.25%)\nLocal sales tax (2%)\nTotal in USD\nYou will be automatically charged for any amount due.\nPage 2 of 2\n$26.40\n$1.32\n$0.42\n$28.14\nSubtotal in USD\nState sales tax (6.25%)\nLocal sales tax (2%)\nTotal in USD\nSubscription Description Interval Quantity Amount($)\nHost Suite Plus Usage Nov 1 - Nov 30 1 26.40";
assert.equal(billAmount(COLUMNS), 28.14, "amounts and labels in columns pair up");
assert.equal(billAmount("$5.00\n$6.00\nSubtotal\nTotal\n$7.00\n$8.00\nSubtotal\nTotal"), null, "two tables that disagree: not found");
assert.equal(billAmount("$10.00\n$20.00\nBasic plan\nPlus plan"), null, "a price list is no total");
const FWD = "---------- Forwarded message ---------\r\nFrom: Shop Host Billing <[email address]>\r\nDate: Tue, Nov 17, 2026\r\n\r\nYour store has been charged *$129.37 USD*.\r\nTotal due\r\n\r\n$0.00 USD\r\nTOTAL DUE\n$129.37 USD\nTotal $129.37 USD";
assert.equal(forwardedFrom("Fwd: Nov bill", FWD), "Shop Host Billing");
assert.equal(forwardedFrom("Nov bill", FWD), null, "only a forward is read this way");
const fwd = (text: string) => mail("f1", "A Person", "mailbox.com", "Fwd: Nov bill", "2026-11-18", text);
const auto = mail("g1", "Host Payments", "host.com", "Your invoice is available", "2026-12-01", COLUMNS);
const run = (mails: BillMail[], txns: BillTxn[]) => billsAhead({ today: "2026-12-23", days: 30, cash: 50, mails, txns });
let o = run([fwd(FWD), auto], [{ date: "2026-11-18", merchant: "Shop Host", amount: -129.37 }, { date: "2026-12-02", merchant: "Host Suite", amount: -29.04 }]);
assert.deepEqual(o.data.paid.map((p) => [p.biller, p.amount, p.charged]), [["Host Payments", 28.14, 29.04], ["Shop Host Billing", 129.37, undefined]], "both paid; a differing charge is shown");
assert.equal(o.numbers.total_ahead_usd, 0);
assert.equal(run([auto], [{ date: "2026-12-02", merchant: "Host Suite", amount: -35 }]).numbers.bills_owed_usd, 28.14, "too far off: still owed");
assert.equal(run([auto], [{ date: "2026-12-20", merchant: "Host Suite", amount: -29.04 }]).numbers.bills_owed_usd, 28.14, "too late: still owed");
assert.equal(run([{ ...auto, text: COLUMNS.replace("automatically charged", "billed") }], [{ date: "2026-12-02", merchant: "Host Suite", amount: -29.04 }]).numbers.bills_owed_usd, 28.14, "a bill the owner pays needs the same amount");
o = run([fwd(FWD)], []);
assert.equal(o.numbers.bills_owed_usd, 129.37, "a charge in passing isn't proof it was paid");
o = run([fwd(`${FWD}\nBill paid Nov 18, 2026`)], []);
assert.deepEqual([o.numbers.bills_owed_usd, o.data.notCounted[0].why], [0, "says it was already paid"], "paid on another card");
assert.equal(notABill("Your bill", "Last bill paid Nov 3, 2026\nAmount due: $44.00", "2027-01-05"), null, "an older payment doesn't pay this one");
assert.equal(notABill("Your bill", "Your last bill paid Nov 3, 2026\nAmount due: $44.00", null), null);

// ---- the wiring
assert.ok(!("problem" in checkMailQuery(BILL_QUERY)), "the usual search is a valid Gmail search");
const cat = readFileSync("core/tools/catalog.ts", "utf8");
const def = cat.slice(cat.indexOf('id: "calc_bills_ahead"'), cat.indexOf('id: "gmail_draft_lead"'));
assert.match(def, /kind: "calculate", group: "calculate", trusted: false, needs: \[\.\.\.MERCURY, \.\.\.GMAIL_READ\]/, "a calculate tool on Mercury and Gmail read only, untrusted");
assert.match(def, /return billsAhead\(\{ mails, txns: money, today, days: Number\(p\.days\), cash \}\)/, "every number from the rules");
assert.match(def, /scrubMail\(/, "mail is scrubbed before it is read");
assert.ok(!/propose\(|callWriteTool|stage:/.test(def), "it proposes nothing");
assert.match(readFileSync("core/connection-tools-rules.ts", "utf8"), /listTransactions: \{[^}]*calc_bills_ahead/, "Mercury's page lists it");

console.log("check:bills-ahead ok");
