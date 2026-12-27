# Bills ahead

A calculate tool any job step may be given (every connector tool in jobs, slice 4, decided 2026-12-23):
`calc_bills_ahead` in `core/tools/catalog.ts`, its rules in `core/bills-ahead-rules.ts`. It needs Mercury and
Gmail (read only) connected, and sits in Mercury's box in the job editor.

## What it does

1. Searches the business's Gmail with the usual bills search (`BILL_QUERY`: the last 60 days, invoice, bill,
   statement, amount due, payment due or balance due, no promotions) or a search the step writes, at most 20 emails.
2. Reads each email and the text of its first PDF in code, with links, email addresses and phone numbers taken out
   (`scrubMail`), and finds the amount (`billAmount`: a labelled amount first, then a lone amount, else "amount not
   found"; a PDF whose text comes out as a column of amounts and then its labels is paired up) and the due date (`billDue`: four date shapes, a missing year rolled to the next one).
   An email that isn't money owed is set aside with why (`notABill`, fix 2026-12-23): a receipt or a credit by its
   subject, one that says $0.00 is due or that this bill was already paid, or one that never says it's a bill (no bill word in the subject, no amount
   beside "due" words, no due date).
3. Reads 120 days of Mercury transactions. A bill is paid when money out to the same biller (a key word of its sender
   name or domain in the merchant's name) for the same amount (to the cent, or 1%) landed three days before the email or later.
   A forwarded bill is matched as its first sender's. A bill that says it is charged automatically is also paid by a charge
   within 5% of it up to 10 days after the email, and the row shows both amounts (fix 2026-12-24).
4. Finds monthly repeats in Mercury (twice or more, 25 to 35 days apart, amounts within 25%) and adds the next one as
   an estimate, unless an emailed bill from the same biller is already on the list.
5. Adds up, in cents: bills owed in the window, what's overdue, estimates, the total and the cash left after it.

## Rules

- No model reads an amount, a date or a match: all of it is code. A step may quote the rows, and the totals come from here.
- Bill and merchant names come from outside, so the tool is untrusted: they label rows and never pick a payee,
  recipient, URL or category. It proposes nothing and pays nothing.
- Only the `gmail.readonly` sign-in and Mercury's read sign-in are used.

## Not counted

Bills with no amount found, bills due after the window, and emails that aren't bills are listed under `notCounted` with
why, never in a total. An email that isn't a bill doesn't hide a repeat from the same biller either. Paid bills are
listed under `paid`. QuickBooks unpaid bills are not read yet.

Tests: `npm run check:bills-ahead`.
