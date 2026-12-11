// Editing a draft on its approval card (docs/trust.md, approval cards slice 1, decided 2026-12-11). Pure: no I/O.
//
// An approver may change a draft's WORDS before approving it, and only its words: each action kind lists here the
// text fields a person may edit. Who it goes to, which list, the target, amounts, stock, refunds, discounts, shipping,
// ad pauses, categories and web forms are never on the list, so they can't be changed from a card. The gateway applies
// an edit with `applyEdits`, then runs the kind's own propose-time checks again on the edited words
// (`refuseProposal`) and every fresh check right before the write, exactly as for a draft approved as it was.
import { ANNOTATE, CALENDAR_HOLD, CAMPAIGN_DRAFT, DRAFT_EMAIL, HUBSPOT_MOVE, INVOICE_DRAFT, MAILCHIMP_DRAFT, SEND_EMAIL, SHOPIFY_COPY, SHOPIFY_TAGS, SQUARE_INVOICE, WOO_NOTE } from "@/core/gateway/policy";

/** line: one line of text. text: several lines. tags: a comma-separated list, stored as a list of words. */
export type EditKind = "line" | "text" | "tags";
/**
 * One field a person may edit. `key` is the field in the action's args; `preview` is where the card shows it
 * (`copy:<label>` for a product copy row). Only a field the draft already holds can be edited: an edit never adds one.
 */
export interface EditField { key: string; label: string; kind: EditKind; preview: string }
export interface EditDef { fields: readonly EditField[]; /** What stays as it was, in one line under the boxes. */ locked: string }

const SUBJECT: EditField = { key: "subject", label: "Subject", kind: "line", preview: "subject" };
const BODY: EditField = { key: "body", label: "Email", kind: "text", preview: "body" };
const PREVIEW_TEXT: EditField = { key: "preview", label: "Preview text", kind: "line", preview: "preview_text" };
const NOTE: EditField = { key: "note", label: "Note", kind: "text", preview: "note" };
const MEMO: EditField = { key: "memo", label: "Memo", kind: "text", preview: "memo" };

/** Every kind a person may edit on its card, and how. A kind not listed has no Edit (Send back and Talk come later). */
export const EDITABLE: Record<string, EditDef> = {
  [DRAFT_EMAIL]: { fields: [SUBJECT, BODY], locked: "Who it goes to can’t be edited: it comes from the leads list." },
  [SEND_EMAIL]: { fields: [SUBJECT, BODY], locked: "Who it goes to can’t be edited. Code still adds the stop line and checks it again before it sends." },
  [CAMPAIGN_DRAFT]: { fields: [SUBJECT, PREVIEW_TEXT, BODY], locked: "The list can’t be edited. Code still adds the unsubscribe line." },
  [MAILCHIMP_DRAFT]: { fields: [SUBJECT, PREVIEW_TEXT, BODY], locked: "The audience can’t be edited. Code still adds the unsubscribe line." },
  [WOO_NOTE]: { fields: [NOTE], locked: "The order can’t be edited." },
  [HUBSPOT_MOVE]: { fields: [NOTE], locked: "The deal and its new stage can’t be edited." },
  [CALENDAR_HOLD]: { fields: [{ key: "title", label: "Title", kind: "line", preview: "title" }], locked: "The time can’t be edited. It stays a private hold with no guests." },
  [SHOPIFY_TAGS]: { fields: [{ key: "tags", label: "Tags (separate with commas)", kind: "tags", preview: "tags" }], locked: "The order or customer can’t be edited. Tags are only added." },
  [SHOPIFY_COPY]: {
    fields: [
      { key: "description", label: "Description", kind: "text", preview: "copy:Description" },
      { key: "seo_title", label: "SEO title", kind: "line", preview: "copy:SEO title" },
      { key: "seo_description", label: "SEO description", kind: "text", preview: "copy:SEO description" },
    ],
    locked: "The product can’t be edited. Facts in the words are checked against its Shopify data before it is saved.",
  },
  [INVOICE_DRAFT]: { fields: [MEMO], locked: "The customer, lines and amounts can’t be edited." },
  [SQUARE_INVOICE]: { fields: [MEMO], locked: "The customer, location, lines and amounts can’t be edited." },
  [ANNOTATE]: { fields: [{ ...NOTE, label: "Memo" }], locked: "The receipt and category can’t be edited." },
};

/** Longest text one edited field may hold before the kind's own limit is checked (a bound on what is read). */
export const MAX_EDIT_CHARS = 6000;
/** Arg keys no edit may ever name, whatever a kind lists (checked by check:edits against EDITABLE). */
export const NEVER_EDITABLE = /^(to|from|target|list|list_id|audience|customer|customer_id|location|lines|amount|currency|percent|uses|available|whole|refund_items|tracking|carrier|fulfillment_orders|category|category_id|attach|receipt_path|start|end|stage|before|url|site|fields|button|result|period|days_until_due|starts|ends)$/;

/** The fields a card offers to edit: the kind's list, only those the draft holds. Empty when the kind has no Edit. */
export function editableFields(tool: string, args: Record<string, unknown> | null | undefined): EditField[] {
  const def = EDITABLE[tool];
  if (!def || !args) return [];
  return def.fields.filter((f) => (f.kind === "tags" ? Array.isArray(args[f.key]) : typeof args[f.key] === "string"));
}

/** What a field shows on the card now, as text in its box. */
export function previewValue(f: EditField, preview: Record<string, unknown>): string {
  if (f.preview.startsWith("copy:")) {
    const label = f.preview.slice(5);
    const row = (Array.isArray(preview.copy) ? preview.copy : []).find((c) => (c as { field?: unknown }).field === label) as { after?: unknown } | undefined;
    return typeof row?.after === "string" ? row.after : "";
  }
  const v = preview[f.preview];
  if (f.kind === "tags") return Array.isArray(v) ? v.filter((t) => typeof t === "string").join(", ") : "";
  return typeof v === "string" ? v : "";
}

const argText = (f: EditField, args: Record<string, unknown>) => (f.kind === "tags" ? (Array.isArray(args[f.key]) ? (args[f.key] as unknown[]).map(String).join(", ") : "") : typeof args[f.key] === "string" ? (args[f.key] as string) : "");

/** One field's words as a person typed them, tidied: Windows line ends, trailing spaces, a one-line field trimmed. */
export function tidy(kind: EditKind, s: string): string {
  const t = s.replace(/\r\n?/g, "\n");
  return kind === "text" ? t.replace(/[ \t]+\n/g, "\n").trim() : t.replace(/\s+/g, " ").trim();
}
const tagsOf = (s: string) => s.split(",").map((t) => t.trim()).filter(Boolean);

export interface FieldChange { key: string; label: string; before: string; after: string }
export type Edited =
  | { ok: true; args: Record<string, unknown>; preview: Record<string, unknown>; changes: FieldChange[] }
  | { ok: false; reason: string };

/**
 * Applies a person's edits to a draft. Refuses a kind with no Edit, a field not on its list or not in the draft,
 * text that isn't text or is too long, and an edit that changes nothing. Returns the new args and the card's new
 * preview; the gateway then checks the new args exactly as a fresh proposal.
 */
export function applyEdits(tool: string, args: Record<string, unknown>, preview: Record<string, unknown>, edits: Record<string, unknown>): Edited {
  const fields = editableFields(tool, args);
  if (!fields.length) return { ok: false, reason: "This kind of card can’t be edited. Approve it, or say Not this." };
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const keys = Object.keys(edits ?? {});
  if (!keys.length) return { ok: false, reason: "Nothing was changed." };
  const nextArgs: Record<string, unknown> = { ...args };
  const nextPreview: Record<string, unknown> = { ...preview };
  const changes: FieldChange[] = [];
  for (const k of keys) {
    const f = byKey.get(k);
    if (!f || NEVER_EDITABLE.test(k)) return { ok: false, reason: `“${k.slice(0, 40)}” can’t be edited on this card.` };
    const raw = edits[k];
    if (typeof raw !== "string") return { ok: false, reason: `${f.label} must be text.` };
    if (raw.length > MAX_EDIT_CHARS) return { ok: false, reason: `${f.label} is too long.` };
    const after = tidy(f.kind, raw);
    const before = argText(f, args);
    if (after === tidy(f.kind, before)) continue;
    if (f.kind === "tags") {
      const tags = tagsOf(after);
      nextArgs[k] = tags;
      nextPreview[f.preview] = tags;
    } else {
      nextArgs[k] = after;
      if (f.preview.startsWith("copy:")) {
        const label = f.preview.slice(5);
        nextPreview.copy = (Array.isArray(preview.copy) ? preview.copy : []).map((c) => ((c as { field?: unknown }).field === label ? { ...(c as object), after } : c));
      } else nextPreview[f.preview] = after;
    }
    changes.push({ key: k, label: f.label, before, after: f.kind === "tags" ? tagsOf(after).join(", ") : after });
  }
  if (!changes.length) return { ok: false, reason: "Nothing was changed." };
  return { ok: true, args: nextArgs, preview: nextPreview, changes };
}

/** What `approvals.edit_diff` keeps: each changed field before and after, cut, and who edited when. */
export const DIFF_CAPS = { chars: 2000 } as const;
export function editDiff(changes: readonly FieldChange[], by: string, at: string) {
  const cut = (s: string) => (s.length > DIFF_CAPS.chars ? `${s.slice(0, DIFF_CAPS.chars - 1)}…` : s);
  return { by: by.slice(0, 200), at, fields: changes.map((c) => ({ key: c.key, label: c.label, before: cut(c.before), after: cut(c.after) })) };
}

/** Reads a stored edit_diff back, keeping only well-formed fields. */
export function readDiff(v: unknown): FieldChange[] {
  const fields = (v as { fields?: unknown } | null)?.fields;
  if (!Array.isArray(fields)) return [];
  return fields.filter((f) => f && typeof f.key === "string" && typeof f.label === "string" && typeof f.before === "string" && typeof f.after === "string")
    .map((f) => ({ key: f.key as string, label: f.label as string, before: f.before as string, after: f.after as string }));
}

/**
 * The edit in one line for the agent's next "Since your last run" (docs/learning.md): which fields the approver
 * changed and the start of what they wrote. The words are the approver's own; the line is cut in code.
 */
export function editSummary(changes: readonly FieldChange[], max = 220): string {
  if (!changes.length) return "";
  const names = changes.map((c) => c.label.toLowerCase().replace(/ \(.*\)$/, ""));
  const which = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const lead = changes[0];
  const words = lead.after.replace(/\s+/g, " ").trim();
  const line = `the approver rewrote the ${which}; their ${lead.label.toLowerCase().replace(/ \(.*\)$/, "")} now reads “${words}”`;
  return line.length > max ? `${line.slice(0, max - 2).trimEnd()}…”` : line;
}

/** One box on a card's Edit view: the field and the words it shows now. */
export interface CardField { key: string; label: string; kind: EditKind; value: string }
/**
 * What a card's Edit offers, read from the card's preview (the page has no args): the kind's fields that the card
 * shows, and the locked line. Null when the kind has no Edit. The gateway checks the fields again against the args.
 */
export function cardFields(tool: string, preview: Record<string, unknown> | null | undefined): { fields: CardField[]; locked: string } | null {
  const def = EDITABLE[tool];
  if (!def || !preview) return null;
  const has = (f: EditField) => {
    if (f.preview.startsWith("copy:")) return (Array.isArray(preview.copy) ? preview.copy : []).some((c) => (c as { field?: unknown }).field === f.preview.slice(5));
    const v = preview[f.preview];
    return f.kind === "tags" ? Array.isArray(v) : typeof v === "string";
  };
  const fields = def.fields.filter(has).map((f) => ({ key: f.key, label: f.label, kind: f.kind, value: previewValue(f, preview) }));
  return fields.length ? { fields, locked: def.locked } : null;
}
