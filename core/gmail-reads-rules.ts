// Gmail reads for job steps (every connector tool in jobs, slice 1, decided 2026-12-23): Search mail and Read an email
// (core/tools/catalog.ts) on the "Gmail (read only)" sign-in, gmail.readonly alone. Pure, so `npm run check:gmail-reads`
// tests it. Mail is untrusted data written by people outside the business: before a model sees it, code takes out
// links, email addresses and phone numbers, so nothing in an email can hand a step a recipient, URL or number to call.
// The step writes its own Gmail search (the owner's pick on the spec: any mail, like the other connectors).
import type { Mail, MailAttachment } from "@/core/gmail-rules";

export const MAIL_LIMITS = {
  /** Most emails one search returns. */
  results: 20,
  /** A search's length, in characters. */
  queryMax: 300,
  /** An email's text, after links and addresses are out. */
  textMax: 6000,
  /** The opening lines a search shows per email. */
  opening: 280,
  /** PDFs read per email, each at most pdfBytes, each cut to pdfText characters. */
  pdfs: 2,
  pdfBytes: 5 * 1024 * 1024,
  pdfText: 4000,
  /** Emails read at once while a search fills in its rows. */
  parallel: 5,
} as const;

/** Gmail's own message ids: letters, digits, _ and -. */
const MAIL_ID = /^[A-Za-z0-9_-]{6,200}$/;
export const isMailId = (s: unknown): s is string => typeof s === "string" && MAIL_ID.test(s);

/** A step's Gmail search, checked: one line, no control characters, not too long. Gmail's own words (from:, newer_than:) pass. */
export function checkMailQuery(raw: unknown): { q: string } | { problem: string } {
  if (typeof raw !== "string") return { problem: "query must be a Gmail search" };
  const q = raw.replace(/\s+/g, " ").trim();
  if (!q) return { problem: "query must be a Gmail search" };
  if (q.length > MAIL_LIMITS.queryMax) return { problem: `query is longer than ${MAIL_LIMITS.queryMax} characters` };
  if (/[\u0000-\u001f\u007f]/.test(q)) return { problem: "query may not hold control characters" };
  return { q };
}

const URLS = /\b(?:https?:\/\/|www\.)\S+/gi;
// a bare domain with a path (pay.example.com/abc), which a link checker would still follow
const PATHED = /\b[a-z0-9-]+(?:\.[a-z0-9-]+)+\/\S*/gi;
const EMAILS = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// a phone number needs separators or a +, so amounts (1,234.56), dates (12/23/2026) and order numbers stay
const PHONES = /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{3}\)\s?|\b\d{3}[\s.-])\d{3}[\s.-]\d{4}\b/g;

/** Mail text with links, email addresses and phone numbers taken out, and runs of blank space closed up. */
export function scrubMail(text: string): string {
  return String(text ?? "")
    .replace(URLS, "[link]")
    .replace(EMAILS, "[email address]")
    .replace(PATHED, "[link]")
    .replace(PHONES, "[phone]")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}

/** Cut to `max` characters, saying so. */
export function cutMail(text: string, max: number): { text: string; cut: boolean } {
  return text.length <= max ? { text, cut: false } : { text: `${text.slice(0, max).trimEnd()} …`, cut: true };
}

/** Who sent it: the display name (scrubbed) and the domain of the address, never the address itself. */
export function senderOf(from: string): { name: string; domain: string } {
  const f = String(from ?? "");
  const addr = f.match(/<([^>]+)>/)?.[1] ?? (f.includes("@") ? f.trim() : "");
  const domain = (addr.split("@")[1] ?? "").replace(/[>\s].*$/, "").toLowerCase().slice(0, 100);
  const name = scrubMail(f.replace(/<[^>]*>/, "").replace(/^"|"$/g, "").replace(/"/g, "").trim()).slice(0, 100);
  return { name: name && name !== "[email address]" ? name : "", domain };
}

/** Whether an attachment is a PDF small enough to read. */
export const isReadablePdf = (a: MailAttachment) =>
  (a.mimeType === "application/pdf" || /\.pdf$/i.test(a.filename)) && a.size > 0 && a.size <= MAIL_LIMITS.pdfBytes;

/** The PDFs code reads from one email, in the email's order. */
export const pdfsToRead = (atts: readonly MailAttachment[]) => atts.filter(isReadablePdf).slice(0, MAIL_LIMITS.pdfs);

/** One attachment as the step sees it: name and kind, no ids. */
export const attachmentRow = (a: MailAttachment) => ({ name: scrubMail(a.filename).slice(0, 120), kind: a.mimeType.slice(0, 60), kb: Math.max(1, Math.round(a.size / 1024)) });

/** One row of a search: who, what, when and its opening lines, with the id Read an email takes. */
export function searchRow(m: Mail) {
  const from = senderOf(m.from);
  return {
    id: m.id, from: from.name, from_domain: from.domain, subject: scrubMail(m.subject).slice(0, 200), date: m.date.slice(0, 60),
    opening: cutMail(scrubMail(m.text).replace(/\s+/g, " "), MAIL_LIMITS.opening).text,
    attachments: m.attachments.map((a) => attachmentRow(a).name),
  };
}

/** A PDF's text as the step sees it, or why there is none: Gmail didn't hand it over (`"fetch"`), or it couldn't be opened (null). */
export function pdfText(name: string, raw: string | null, failed?: "fetch"): { name: string; text: string; cut?: boolean } {
  const n = scrubMail(name).slice(0, 120);
  if (raw === null && failed === "fetch") return { name: n, text: "This PDF couldn't be downloaded from Gmail." };
  if (raw === null) return { name: n, text: "This PDF couldn't be read." };
  const t = scrubMail(raw);
  if (!t) return { name: n, text: "This PDF has no text (it may be a scan)." };
  const c = cutMail(t, MAIL_LIMITS.pdfText);
  return c.cut ? { name: n, text: c.text, cut: true } : { name: n, text: c.text };
}

/** One email as Read an email returns it: scrubbed text cut in code, its attachments, and the text of its first PDFs. */
export function mailView(m: Mail, pdfs: { name: string; text: string; cut?: boolean }[]) {
  const from = senderOf(m.from);
  const body = cutMail(scrubMail(m.text), MAIL_LIMITS.textMax);
  return {
    id: m.id, from: from.name, from_domain: from.domain, subject: scrubMail(m.subject).slice(0, 200), date: m.date.slice(0, 60),
    text: body.text, ...(body.cut ? { text_cut: true } : {}),
    attachments: m.attachments.map(attachmentRow),
    ...(pdfs.length ? { pdfs } : {}),
  };
}
