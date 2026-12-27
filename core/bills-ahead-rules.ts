// Bills ahead (every connector tool in jobs, slice 4, decided 2026-12-23): the bills coming up, worked out in code with no
// model. Bills come from emails a Gmail search found (their amount and due date read here, in code), each checked against
// Mercury's money out to see whether it was already paid; repeating Mercury charges add an estimate for what comes next.
// Totals and the cash left after them are added up in cents here. Pure, so `npm run check:bills-ahead` tests it.
// Mail and merchant names are untrusted: they only label a row, and never pick a payee, recipient, URL or category.

export const BILL_LIMITS = {
  /** Emails one run reads. */
  emails: 20,
  /** The furthest ahead a run looks, in days. */
  horizonMax: 90,
  /** Days of Mercury history read for payments and repeats. */
  history: 120,
  /** A payment counts for a bill when it lands this many days before the email or later. */
  paidSlackDays: 3,
  /** A bill charged automatically is paid by a charge from its biller this many days after the email or sooner… */
  autoDays: 10,
  /** …even when the charge differs from the invoice by up to this share (tax or usage settled later). */
  autoSpread: 0.05,
  /** A repeat is monthly when the days between charges sit in this range. */
  monthly: [25, 35] as const,
  /** A repeat's amounts may differ by this much (largest over smallest). */
  spread: 1.25,
  /** Rows shown of each kind. */
  rows: 40,
} as const;

/** The Gmail search the tool runs unless the step writes its own: bills and invoices from the last two months. */
export const BILL_QUERY = 'newer_than:60d (invoice OR bill OR statement OR "amount due" OR "payment due" OR "balance due") -category:promotions -category:social';

/** One email as the tool hands it in: already scrubbed of links, addresses and phone numbers. */
export interface BillMail { id: string; from: string; domain: string; subject: string; date: string; text: string }
/** One Mercury transaction as the tool hands it in (negative = money out). */
export interface BillTxn { date: string; merchant: string; amount: number }

export interface Bill {
  id: string;
  biller: string;
  subject: string;
  emailed: string;
  /** In dollars, read from the email in code; null when code can't find one. */
  amount: number | null;
  /** YYYY-MM-DD, read from the email in code; null when code can't find one. */
  due: string | null;
  /** Why it isn't money owed (a receipt, a credit, a notice); null for a bill. */
  not: string | null;
  /** The bill says it will be charged automatically. */
  auto: boolean;
}

const cents = (n: number) => Math.round(n * 100);
const dollars = (c: number) => c / 100;
const DAY = 864e5;
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);
const dayOf = (s: string): number | null => { const t = Date.parse(s.length === 10 ? `${s}T00:00:00Z` : s); return Number.isFinite(t) ? Date.UTC(new Date(t).getUTCFullYear(), new Date(t).getUTCMonth(), new Date(t).getUTCDate()) : null; };

// ---- reading a bill's amount and due date

const MONEY = String.raw`\$\s?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{2})?)`;
// labels that name what is owed, strongest first; "total" alone is last, since receipts carry one too
const AMOUNT_LABELS = [
  String.raw`(?:amount|balance|total|payment)\s+(?:now\s+)?due`,
  String.raw`amount\s+owed|please\s+pay|pay\s+this\s+amount`,
  String.raw`new\s+balance|statement\s+balance|current\s+balance|minimum\s+payment\s+due`,
  String.raw`invoice\s+total|total\s+amount|amount`,
  String.raw`total`,
];

/** The amount a bill asks for, in dollars: the first one beside the strongest label, else the only amount in it; else null. */
export function billAmount(text: string): number | null {
  const t = String(text ?? "");
  // a subtotal (before tax) is never the total
  for (const label of AMOUNT_LABELS) {
    const m = new RegExp(String.raw`(?<!sub[ -]?)\b(?:${label})[^$\n]{0,40}?${MONEY}`, "i").exec(t);
    if (m) { const n = Number(m[1].replace(/,/g, "")); if (Number.isFinite(n) && n > 0) return n; }
  }
  const column = columnTotal(t);
  if (column != null) return column;
  const all = [...new Set([...t.matchAll(new RegExp(MONEY, "g"))].map((m) => Number(m[1].replace(/,/g, ""))).filter((n) => n > 0))];
  return all.length === 1 ? all[0] : null;
}

const MONEY_LINE = new RegExp(String.raw`^${MONEY}(?:\s*USD)?$`);
/**
 * The total of a PDF whose text comes out in columns: a run of amounts, then just as many labels, the last one a total
 * (fix 2026-12-24). Null when there is none, or when two such tables disagree.
 */
function columnTotal(text: string): number | null {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const found = new Set<number>();
  for (let i = 0; i < lines.length; i++) {
    let end = i;
    while (end < lines.length && MONEY_LINE.test(lines[end])) end++;
    const n = end - i;
    if (n < 2) { i = Math.max(i, end - 1); continue; }
    const labels = lines.slice(end, end + n);
    if (labels.length === n && !labels.some((l) => l.includes("$")) && /^(?:total|amount\s+due|balance\s+due)\b/i.test(labels[n - 1])) {
      const v = Number(MONEY_LINE.exec(lines[end - 1])![1].replace(/,/g, ""));
      if (v > 0) found.add(v);
    }
    i = end - 1;
  }
  return found.size === 1 ? [...found][0] : null;
}

/** Labels that only stand beside money owed: the ones that say an email asks to be paid. */
const OWED_LABEL = AMOUNT_LABELS.slice(0, 3).join("|");
const BILL_SUBJECT = /\b(?:e-?bills?|bills?|invoices?|statements?|past\s+due|overdue|due|renewals?|renews)\b/i;
const UNPAID_SUBJECT = /\b(?:not|never|unpaid|overdue|past\s+due|failed|declined|unsuccessful|missed)\b|n['’]t\b|\bunable\b/i;
const RECEIPT_SUBJECT = /\b(?:receipts?|payment\s+(?:was\s+|has\s+been\s+)?(?:received|confirmed|confirmation|successful|complete|completed|processed)|received\s+(?:your|a|the)\b[^\n]{0,60}\bpayment|(?:thanks|thank\s+you)\s+for\s+(?:your|the)\s+payment)\b/i;
const CREDIT_SUBJECT = /\b(?:credit\s+(?:note|memo)s?|refund(?:s|ed)?)\b/i;

/**
 * Why an email the search found isn't money owed, or null when it reads as a bill (fix 2026-12-23: a receipt, a credit note
 * and a service notice were added up as owed). The subject says a receipt or a credit; the body says nothing is due; and an
 * email counts as a bill only when its subject names one, it has an amount beside "due" words, or it names a due date.
 */
export function notABill(subject: string, text: string, due: string | null): string | null {
  const s = String(subject ?? ""), t = String(text ?? "");
  if (CREDIT_SUBJECT.test(s)) return "looks like a credit or refund, not a bill";
  if (RECEIPT_SUBJECT.test(s) && !UNPAID_SUBJECT.test(s)) return "looks like a receipt, not a bill";
  const asked = [...t.matchAll(new RegExp(String.raw`(?:${OWED_LABEL})[^$\n]{0,40}?${MONEY}`, "gi"))].map((m) => Number(m[1].replace(/,/g, "")));
  if (asked.length && asked.every((n) => n === 0)) return "says nothing is due";
  if (!due && !UNPAID_SUBJECT.test(s) && ALREADY_PAID.test(t)) return "says it was already paid";
  return BILL_SUBJECT.test(s) || asked.length || due ? null : "doesn't say it's a bill";
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_RE = String.raw`(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?`;

/** A date written in a bill, as YYYY-MM-DD; a date with no year is the next one on or after the email's day. */
function readDate(s: string, after: number): string | null {
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return valid(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/.exec(s);
  if (m) return withYear(+m[1], +m[2], m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : null, after);
  m = new RegExp(String.raw`^${MONTH_RE}\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?`, "i").exec(s);
  if (m) return withYear(MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, +m[2], m[3] ? +m[3] : null, after);
  m = new RegExp(String.raw`^(\d{1,2})\s+${MONTH_RE}(?:,?\s+(\d{4}))?`, "i").exec(s);
  if (m) return withYear(MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, +m[1], m[3] ? +m[3] : null, after);
  return null;
}
function valid(y: number, mo: number, d: number): string | null {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const t = Date.UTC(y, mo - 1, d);
  return new Date(t).getUTCDate() === d ? isoDay(t) : null;
}
function withYear(mo: number, d: number, y: number | null, after: number): string | null {
  if (y != null) return valid(y, mo, d);
  const y0 = new Date(after).getUTCFullYear();
  const a = valid(y0, mo, d);
  if (!a) return null;
  return Date.parse(a) >= after ? a : valid(y0 + 1, mo, d);
}

/** Words that say this very bill was paid: "charged for your bill", "Bill paid Nov 18", or a line "Paid on Nov 18". */
const ALREADY_PAID = new RegExp(String.raw`\bbeen\s+charged\s+for\s+(?:your|this)\s+(?:bill|invoice)\b|^\s*(?:(?:bill|invoice)\s+paid|paid\s+on)\s*:?\s+(?:${MONTH_RE}\s+\d|\d{1,4}[/-]\d)`, "im");
const AUTO_CHARGED = /\b(?:will\s+be|is|are)\s+(?:automatically\s+charged|charged\s+automatically)\b/i;

const DUE_LABEL = /(?:payment\s+)?due(?:\s+date)?(?:\s+(?:on|by))?\s*[:\-]?\s*/gi;

/** The due date a bill names (the first "due …" followed by a date), as YYYY-MM-DD; null when none. */
export function billDue(text: string, emailed: string): string | null {
  const t = String(text ?? "");
  const after = dayOf(emailed) ?? 0;
  for (const m of t.matchAll(DUE_LABEL)) {
    const rest = t.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 40).replace(/^[^\w]*/, "");
    const d = readDate(rest, after);
    if (d) return d;
  }
  return null;
}

/** The biller's short name: the email's sender name, else its domain's main word. */
export function billerOf(from: string, domain: string): string {
  const name = String(from ?? "").replace(/\s+/g, " ").trim();
  if (name) return name.slice(0, 60);
  return mainWord(domain) || "Unknown sender";
}

/** A domain's main word: billing.example.co.uk → example. */
export function mainWord(domain: string): string {
  const parts = String(domain ?? "").toLowerCase().split(".").filter(Boolean);
  if (parts.length < 2) return parts[0] ?? "";
  const tld2 = parts.length >= 3 && parts[parts.length - 2].length <= 3 && parts[parts.length - 1].length === 2;
  return parts[parts.length - (tld2 ? 3 : 2)] ?? "";
}

/** Who first sent a forwarded email, from the "From:" line under its forward mark; null when it isn't a forward. */
export function forwardedFrom(subject: string, text: string): string | null {
  if (!/^\s*(?:fwd?|fw)\s*:/i.test(subject)) return null;
  const m = /(?:forwarded message[^\n]*|original message[^\n]*)\s*\n\s*(?:\*?from:\*?)\s*([^<\n]+)/i.exec(text);
  const name = m?.[1].replace(/\[email address\]/g, "").replace(/["*]/g, "").trim();
  return name || null;
}

/** A forwarded bill is its first sender's, not the person's who forwarded it (fix 2026-12-24). */
const unforward = (m: BillMail): BillMail => {
  const from = forwardedFrom(m.subject, m.text);
  return from ? { ...m, from, domain: "" } : m;
};

/** One email read as a bill: its amount and due date found in code, never by a model. */
export function readBill(mail: BillMail): Bill {
  const m = unforward(mail);
  const text = `${m.subject}\n${m.text}`;
  const emailed = (dayOf(m.date) != null ? isoDay(dayOf(m.date)!) : m.date.slice(0, 10));
  const due = billDue(text, emailed);
  return { id: m.id, biller: billerOf(m.from, m.domain), subject: m.subject.slice(0, 120), emailed, amount: billAmount(text), due, not: notABill(m.subject, text, due), auto: AUTO_CHARGED.test(text) };
}

// ---- matching payments and finding repeats

const squash = (s: string) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
/** Words of a name worth matching on: four letters or more, not generic ones. */
const GENERIC = new Set(["billing", "bill", "bills", "invoice", "invoices", "payment", "payments", "noreply", "reply", "team", "account", "accounts", "service", "services", "support", "notifications", "inc", "llc", "company", "the"]);
const keyWords = (s: string) => String(s ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !GENERIC.has(w));

/** Whether a Mercury merchant looks like this biller: a key word of the biller's name or domain is in the merchant's name. */
export function sameBiller(biller: string, domain: string, merchant: string): boolean {
  const m = squash(merchant);
  if (!m) return false;
  return [...keyWords(biller), ...keyWords(mainWord(domain))].some((w) => m.includes(w));
}

/**
 * The payment that paid a bill: money out to the same biller, the same amount to the cent (or 1%), on or after the email.
 * A bill charged automatically also counts a charge soon after the email that is within `autoSpread` of it.
 */
export function paymentFor(bill: Bill, domain: string, txns: readonly BillTxn[]): BillTxn | null {
  if (bill.amount == null) return null;
  const from = (dayOf(bill.emailed) ?? 0) - BILL_LIMITS.paidSlackDays * DAY;
  const want = cents(bill.amount);
  const near = (t: BillTxn, off: number) => t.amount < 0 && (dayOf(t.date) ?? 0) >= from
    && Math.abs(cents(-t.amount) - want) <= Math.max(1, Math.round(want * off))
    && sameBiller(bill.biller, domain, t.merchant);
  const until = (dayOf(bill.emailed) ?? 0) + BILL_LIMITS.autoDays * DAY;
  return txns.find((t) => near(t, 0.01))
    ?? (bill.auto ? txns.find((t) => near(t, BILL_LIMITS.autoSpread) && (dayOf(t.date) ?? 0) <= until) : null) ?? null;
}

export interface Repeat { merchant: string; amount: number; next: string; every: number; seen: number }

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };

/** Monthly charges in Mercury's history (twice or more, a month apart, much the same amount), each with its next day. */
export function repeats(txns: readonly BillTxn[], today: string): Repeat[] {
  const now = dayOf(today) ?? 0;
  const by = new Map<string, { merchant: string; days: number[]; amounts: number[] }>();
  for (const t of txns) {
    if (!(t.amount < 0)) continue;
    const day = dayOf(t.date);
    const k = squash(t.merchant);
    if (day == null || !k) continue;
    const g = by.get(k) ?? { merchant: t.merchant.slice(0, 60), days: [], amounts: [] };
    g.days.push(day); g.amounts.push(cents(-t.amount)); by.set(k, g);
  }
  const out: Repeat[] = [];
  for (const g of by.values()) {
    if (g.days.length < 2) continue;
    const days = [...g.days].sort((a, b) => a - b);
    const gaps = days.slice(1).map((d, i) => Math.round((d - days[i]) / DAY));
    const every = median(gaps);
    if (every < BILL_LIMITS.monthly[0] || every > BILL_LIMITS.monthly[1]) continue;
    if (gaps.some((x) => x < BILL_LIMITS.monthly[0] - 5 || x > BILL_LIMITS.monthly[1] + 5)) continue;
    if (Math.max(...g.amounts) > Math.min(...g.amounts) * BILL_LIMITS.spread) continue;
    let next = days[days.length - 1] + Math.round(every) * DAY;
    // a repeat that missed more than one turn has likely stopped
    if (next < now - Math.round(every) * DAY) continue;
    while (next < now) next += Math.round(every) * DAY;
    out.push({ merchant: g.merchant, amount: dollars(Math.round(median(g.amounts))), next: isoDay(next), every: Math.round(every), seen: days.length });
  }
  return out.sort((a, b) => a.next.localeCompare(b.next) || a.merchant.localeCompare(b.merchant));
}

// ---- the list ahead

export interface BillsAheadIn {
  mails: readonly BillMail[];
  txns: readonly BillTxn[];
  today: string;
  days: number;
  cash: number | null;
}

/** Bills ahead for the next `days`: emailed bills not paid yet, then repeating charges as estimates; every total in code. */
export function billsAhead(x: BillsAheadIn) {
  const days = Math.min(Math.max(Math.round(x.days) || 30, 1), BILL_LIMITS.horizonMax);
  const now = dayOf(x.today) ?? 0;
  const end = isoDay(now + days * DAY);
  const domains = new Map(x.mails.map((m) => [m.id, unforward(m).domain]));
  // one bill per email, newest email first, and only the newest email per biller and amount
  const seen = new Set<string>();
  const bills = x.mails.slice(0, BILL_LIMITS.emails).map(readBill)
    .sort((a, b) => b.emailed.localeCompare(a.emailed))
    .filter((b) => { const k = `${squash(b.biller)}|${b.amount ?? "?"}|${b.due ?? "?"}`; if (seen.has(k)) return false; seen.add(k); return true; });

  const paid: { biller: string; amount: number; paidOn: string; merchant: string; charged?: number; note?: string }[] = [];
  const owed: (Bill & { overdue: boolean })[] = [];
  const later: Bill[] = [];
  const noAmount: Bill[] = [];
  const notBills: Bill[] = [];
  for (const b of bills) {
    const p = paymentFor(b, domains.get(b.id) ?? "", x.txns);
    if (p) {
      const off = cents(-p.amount) !== cents(b.amount!);
      paid.push({ biller: b.biller, amount: b.amount!, paidOn: p.date.slice(0, 10), merchant: p.merchant.slice(0, 60), ...(off ? { charged: -p.amount, note: "the charge differs from the bill" } : {}) });
      continue;
    }
    if (b.not) { notBills.push(b); continue; }
    if (b.amount == null) { noAmount.push(b); continue; }
    if (b.due && b.due > end) { later.push(b); continue; }
    owed.push({ ...b, overdue: !!b.due && b.due < x.today });
  }
  owed.sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"));

  // a repeating charge already covered by an emailed bill from the same biller isn't counted twice
  const billed = [...owed, ...later, ...noAmount];
  const estimates = repeats(x.txns, x.today).filter((r) => r.next <= end
    && !billed.some((b) => sameBiller(b.biller, domains.get(b.id) ?? "", r.merchant)));

  const owedC = owed.reduce((a, b) => a + cents(b.amount!), 0);
  const overdueC = owed.filter((b) => b.overdue).reduce((a, b) => a + cents(b.amount!), 0);
  const estC = estimates.reduce((a, r) => a + cents(r.amount), 0);
  const totalC = owedC + estC;
  const numbers: Record<string, number> = {
    days,
    bills_found: bills.length - notBills.length,
    bills_paid: paid.length,
    bills_owed: owed.length,
    bills_owed_usd: dollars(owedC),
    bills_overdue_usd: dollars(overdueC),
    amounts_not_found: noAmount.length,
    emails_not_bills: notBills.length,
    repeats_ahead: estimates.length,
    repeats_ahead_usd: dollars(estC),
    total_ahead_usd: dollars(totalC),
  };
  if (x.cash != null) { numbers.cash_usd = dollars(cents(x.cash)); numbers.cash_after_usd = dollars(cents(x.cash) - totalC); }
  return {
    data: {
      through: end,
      owed: owed.slice(0, BILL_LIMITS.rows).map((b) => ({ biller: b.biller, subject: b.subject, emailed: b.emailed, amountUsd: b.amount, due: b.due ?? "due date not found", ...(b.overdue ? { overdue: true } : {}) })),
      estimates: estimates.slice(0, BILL_LIMITS.rows).map((r) => ({ merchant: r.merchant, amountUsd: r.amount, expected: r.next, everyDays: r.every, seenTimes: r.seen, estimate: true })),
      paid: paid.slice(0, BILL_LIMITS.rows),
      notCounted: [
        ...noAmount.slice(0, BILL_LIMITS.rows).map((b) => ({ biller: b.biller, subject: b.subject, emailed: b.emailed, why: "amount not found" })),
        ...later.slice(0, BILL_LIMITS.rows).map((b) => ({ biller: b.biller, subject: b.subject, due: b.due, amountUsd: b.amount, why: `due after ${end}` })),
        ...notBills.slice(0, BILL_LIMITS.rows).map((b) => ({ biller: b.biller, subject: b.subject, emailed: b.emailed, ...(b.amount != null ? { amountUsd: b.amount } : {}), why: b.not! })),
      ],
      cut_lists: Object.entries({ owed: [owed], estimates: [estimates], paid: [paid], notCounted: [noAmount, later, notBills] }).filter(([, l]) => l.some((a) => a.length > BILL_LIMITS.rows)).map(([k]) => k),
      ...(x.cash == null ? { note: "Cash isn't set up (Mercury accounts on Settings), so there's no cash left after." } : {}),
    },
    numbers,
  };
}
