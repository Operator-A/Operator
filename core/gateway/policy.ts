// The gateway's rules in plain code, no I/O, so they can be read in one place and tested.
// Hard rule (tech spec, CLAUDE.md): Mercury writes are only a receipt attachment, a category
// and a memo on a transaction that already exists, only for CFO and Bookkeeper, and only
// after an approver approves (Draft tier). Nothing here can create, cancel or move money.

import { APOLLO_CAPS } from "@/core/apollo-rules";
import { CAMPAIGN_FIELDS, listIdOk, refuseCampaign } from "@/core/klaviyo-draft-rules";
import { CUSTOMER_ID, INVOICE_FIELDS, refuseInvoice } from "@/core/stripe-rules";
import { CATEGORIZE_FIELDS, QBO_CATEGORIZE, expenseTarget, refuseCategorize } from "@/core/quickbooks-rules";
import { BROWSER_SUBMIT, BROWSER_SUBMIT_GRANT, FORM_FIELDS, FORM_LIMITS, refuseForm } from "@/core/browser-form-rules";
import { SQUARE_INVOICE, SQUARE_INVOICE_FIELDS, SQUARE_INVOICE_GRANT, refuseSquareInvoice, squareTarget } from "@/core/square-rules";
import { SHOPIFY_REFUND, SHOPIFY_REFUND_GRANT, REFUND_LIMITS, refuseRefund, SHOPIFY_DISCOUNT, SHOPIFY_DISCOUNT_GRANT, DISCOUNT_LIMITS, discountTarget, refuseDiscount, SHOPIFY_COPY, SHOPIFY_COPY_GRANT, SHOPIFY_SHIP, SHOPIFY_SHIP_GRANT, refuseShip, SHOPIFY_STOCK, SHOPIFY_STOCK_GRANT, SHOPIFY_TAGS, SHOPIFY_TAGS_GRANT, productTarget, refuseCopy, refuseStock, refuseTags, shopifyTarget, stockTarget } from "@/core/shopify-actions";
import { HOLD_FIELDS, isoMs, refuseHold } from "@/core/calendar-rules";
import { audienceIdOk, refuseMailchimpCampaign } from "@/core/mailchimp-rules";
import { NOTE_FIELDS, orderIdOk, refuseNote } from "@/core/woo-rules";
import { MOVE_FIELDS, dealIdOk, refuseMove } from "@/core/hubspot-rules";
import { PAUSE_FIELDS, adIdOk, refusePause } from "@/core/meta-rules";

export type Tier = "Report" | "Draft" | "Act";

export const ANNOTATE = "mercury.annotate_transaction";
/**
 * A plain-text draft in the business's Gmail, to a lead on the leads list (slice 7). The owner still sends
 * it himself from Gmail. The recipient is never in the proposal: the gateway reads it from the
 * lead's row when it makes the draft. A first email to someone starts at Ask me and OPERATOR never suggests Allow for it; the owner may set it.
 */
export const DRAFT_EMAIL = "gmail.create_draft";
/**
 * The same email to a lead, sent from the business's Gmail (connections at a glance slice 4, decided
 * 2026-12-05: the owner may let an agent send email). The recipient is never in the proposal: the
 * gateway reads it from the lead's row right before it sends. The email floor holds at every level:
 * never to a suppressed address or one that replied stop (checked in Gmail right before the send),
 * within the daily caps (checkEmail), and code adds a stop line under every email. A first email to
 * someone starts at Ask me and OPERATOR never suggests Allow for it; only the owner may set it.
 */
export const SEND_EMAIL = "gmail.send";
/**
 * A draft email campaign in the business's Klaviyo, to one of its own lists (card 159b). The owner
 * sends it from Klaviyo: nothing in the app can send or schedule a campaign. The list is the target,
 * picked from the business's Klaviyo lists by code and checked again right before the write.
 */
/**
 * Tags added to one Shopify order or customer (docs/shopify-actions.md). Adds only; undo removes
 * exactly the tags it added. The target is a Shopify id from a Recent orders result.
 */
export { SHOPIFY_COPY, SHOPIFY_DISCOUNT, SHOPIFY_REFUND, SHOPIFY_SHIP, SHOPIFY_STOCK, SHOPIFY_TAGS };
export const CAMPAIGN_DRAFT = "klaviyo.campaign_draft";
/**
 * A draft invoice in the business's Stripe, to one of its own Stripe customers (card 240). Stripe holds
 * it as a draft (auto_advance off): nothing is finalized, sent or charged until the owner does it in
 * Stripe. The customer is the target, picked from a Stripe customers result and re-read right before
 * the write. Asks a customer for money; never spends any.
 */
export const INVOICE_DRAFT = "stripe.invoice_draft";
/**
 * An expense line in the business's QuickBooks moved out of Uncategorized Expense into one of its own
 * expense accounts (card 241). The target is `purchaseId:lineId` from an uncategorized expenses result;
 * the account is picked from an expense accounts result. The amount, payee, date and other lines are
 * never changed, and the server re-reads the line right before the write. Moves no money.
 */
export { QBO_CATEGORIZE };
/**
 * A draft invoice in the business's Square, to one of its own Square customers at one of its own active
 * locations (card 242): an order of ad hoc lines and an invoice on it that Square keeps as a DRAFT.
 * Nothing is published, sent or charged until the owner does it in Square. The target is
 * `customerId@locationId`, both picked from Square results and re-read right before the write. Same
 * guards as Stripe's draft. Asks a customer for money; never spends any.
 */
export { SQUARE_INVOICE };
/**
 * A private hold on the business's primary Google Calendar (card 251): a title, a start and an end,
 * no guests, made with sendUpdates=none so it emails no one. The time is a free slot code found, and
 * the gateway checks it is still free right before the write. The first granted action type.
 */
export const CALENDAR_HOLD = "calendar.hold";
/**
 * A draft campaign in the business's Mailchimp, to one of its own audiences (card 252). The owner sends
 * it from Mailchimp: our server has no send or schedule call. The audience is the target, picked from
 * the business's Mailchimp audiences by code and checked again right before the write. Granted.
 */
export const MAILCHIMP_DRAFT = "mailchimp.campaign_draft";
/**
 * A private note on one WooCommerce order (card 254): store staff see it, the customer doesn't. The
 * order is a pick from the store's own orders, and the gateway checks it still exists right before the
 * write. Granted.
 */
export const WOO_NOTE = "woocommerce.order_note";
export const HUBSPOT_MOVE = "hubspot.deal_stage";
/**
 * Meta Ads (card 255): pause one active ad, picked from a Meta Ads results row, whose cost per result
 * is over the owner's target for that result. The gateway reads the target again and the server reads
 * the ad's numbers again right before the pause; no longer over target is refused. Granted.
 */
export const META_PAUSE = "meta.pause_ad";
/**
 * Fill and send a form (docs/browser.md, agents browse the web slice 3): one form an agent filled on a site the owner
 * marked Can send forms, pressed in a fresh browser after approval. The target is the site, from the owner's list.
 * Code checks the floor when it is staged and again right before it is sent (core/browser-form-rules.ts). Granted.
 */
export { BROWSER_SUBMIT };

/**
 * Who may propose an action type. A list names the only agents, by id (none today: since 2026-12-14 every action type is
 * granted). "granted" (card 250): any agent or job step doer whose active saved spec holds the action's catalog tool
 * (`grant`), which only a person gives: the owner on a connection's Tools tab or by saving a job map whose step names it.
 * A template, a draft or a proposal never hands one out. The gateway checks the grant when the action is proposed and
 * again right before it is applied.
 */
export type ActionAgents = readonly string[] | "granted";
export interface ActionDef { agents: ActionAgents; grant?: string; tier: Tier; fields: readonly string[]; suggestsAllow: boolean }

/** Every write tool the gateway knows. A tool not listed here is refused. */
export const TOOLS = {
  [ANNOTATE]: {
    // any agent or job step the owner gives it to (decided 2026-12-14: the Bookkeeper and CFO seats it was held to are gone)
    agents: "granted",
    grant: "mercury_propose_annotation",
    // starts at Ask me; the owner sets Allow (core/trust-rules.ts)
    tier: "Draft" as Tier,
    fields: ["attach", "receipt_path", "category_id", "category", "note"],
    suggestsAllow: true,
  },
  [DRAFT_EMAIL]: {
    // any agent or job step the owner gives it to (decided 2026-12-14: the lead finder seat it was held to is gone)
    agents: "granted",
    grant: "gmail_draft_lead",
    tier: "Draft" as Tier,
    fields: ["subject", "body"],
    // first contact with a person who has never heard from the business: never suggested; only the owner sets Allow (CLAUDE.md)
    suggestsAllow: false,
  },
  [SEND_EMAIL]: {
    agents: "granted",
    grant: "gmail_send_lead",
    tier: "Draft" as Tier,
    fields: ["subject", "body"],
    // sends to a person: never suggested; only the owner sets Allow (CLAUDE.md)
    suggestsAllow: false,
  },
  [CAMPAIGN_DRAFT]: {
    // any agent the owner gives it to, like Mailchimp drafts (decided 2026-12-10, docs/needs.md); it only ever makes a draft
    agents: "granted",
    grant: "klaviyo_campaign_draft",
    tier: "Draft" as Tier,
    fields: CAMPAIGN_FIELDS,
    // a draft to people who signed up to the list, never sent by the app: OPERATOR suggests Allow after 28 of 30 unedited
    suggestsAllow: true,
  },
  [MAILCHIMP_DRAFT]: {
    agents: "granted",
    grant: "mailchimp_campaign_draft",
    tier: "Draft" as Tier,
    fields: CAMPAIGN_FIELDS,
    // a draft to people who signed up to the audience, never sent by the app: OPERATOR suggests Allow after 28 of 30 unedited
    suggestsAllow: true,
  },
  [WOO_NOTE]: {
    agents: "granted",
    grant: "woo_order_note",
    tier: "Draft" as Tier,
    fields: NOTE_FIELDS,
    // a note only the store's staff see: OPERATOR suggests Allow after 28 of 30 unedited
    suggestsAllow: true,
  },
  [HUBSPOT_MOVE]: {
    agents: "granted",
    grant: "hubspot_move_deal",
    tier: "Draft" as Tier,
    fields: MOVE_FIELDS,
    // a stage change and a note inside the business's own CRM, emailing no one: OPERATOR suggests Allow after 28 of 30 unedited
    suggestsAllow: true,
  },
  [META_PAUSE]: {
    agents: "granted",
    grant: "meta_pause_ad",
    tier: "Draft" as Tier,
    fields: PAUSE_FIELDS,
    // pausing stops spend on an ad over the owner's own target and starts nothing: OPERATOR suggests Allow after 28 of 30 unedited
    suggestsAllow: true,
  },
  [INVOICE_DRAFT]: {
    agents: "granted",
    grant: "stripe_invoice_draft",
    tier: "Draft" as Tier,
    fields: INVOICE_FIELDS,
    // a draft the owner finalizes in Stripe, to an existing customer: OPERATOR suggests Allow after 28 of 30 unedited
    suggestsAllow: true,
  },
  [SQUARE_INVOICE]: {
    agents: "granted",
    grant: SQUARE_INVOICE_GRANT,
    tier: "Draft" as Tier,
    fields: SQUARE_INVOICE_FIELDS,
    // a draft the owner publishes in Square, to an existing customer: OPERATOR suggests Allow after 28 of 30 unedited
    suggestsAllow: true,
  },
  [QBO_CATEGORIZE]: {
    agents: "granted",
    grant: "quickbooks_categorize_expense",
    tier: "Draft" as Tier,
    fields: CATEGORIZE_FIELDS,
    // a category on the business's own books, put back by moving it again: OPERATOR suggests Allow after 28 of 30 unedited
    suggestsAllow: true,
  },
  [CALENDAR_HOLD]: {
    agents: "granted",
    grant: "calendar_hold",
    tier: "Draft" as Tier,
    fields: HOLD_FIELDS,
    // blocks the owner's own time and contacts no one: OPERATOR suggests Allow after 28 of 30 unedited
    suggestsAllow: true,
  },
  [SHOPIFY_TAGS]: {
    // any agent an approver grants "Tag an order or customer" on the Tools step; never a proposal
    agents: "granted",
    grant: SHOPIFY_TAGS_GRANT,
    tier: "Draft" as Tier,
    fields: ["tags"],
    // a label on the business's own records, fully undoable: OPERATOR suggests Allow after 28 of 30 unedited
    suggestsAllow: true,
  },
  [SHOPIFY_STOCK]: {
    // any agent an approver grants "Set stock at a location" on the Tools step; never a proposal
    agents: "granted",
    grant: SHOPIFY_STOCK_GRANT,
    tier: "Draft" as Tier,
    fields: ["from", "available", "reason"],
    // the new count comes from the agent (a count sheet, an email), and numbers come from code, not a
    // model: never suggested; only the owner sets Allow (decided 2026-11-21, 2026-12-05)
    suggestsAllow: false,
  },
  [SHOPIFY_COPY]: {
    // any agent an approver grants "Rewrite product copy" on the Tools step; never a proposal
    agents: "granted",
    grant: SHOPIFY_COPY_GRANT,
    tier: "Draft" as Tier,
    fields: ["before", "description", "seo_title", "seo_description"],
    // public text on the business's own store, like a post: OPERATOR suggests Allow after 28 of 30 unedited; every
    // number and claim word is checked against the product's Shopify data on every write (decided 2026-11-22)
    suggestsAllow: true,
  },
  [SHOPIFY_SHIP]: {
    // any agent an approver grants "Mark an order shipped" on the Tools step; never a proposal
    agents: "granted",
    grant: SHOPIFY_SHIP_GRANT,
    tier: "Draft" as Tier,
    fields: ["fulfillment_orders", "carrier", "tracking"],
    // the tracking number comes from the agent reading an email or a label, and Shopify emails it to the
    // customer: never suggested; only the owner sets Allow (decided 2026-11-22, 2026-12-05)
    suggestsAllow: false,
  },  [SHOPIFY_DISCOUNT]: {
    // any agent an approver grants "Create a discount code" on the Tools step; never a proposal
    agents: "granted",
    grant: SHOPIFY_DISCOUNT_GRANT,
    tier: "Draft" as Tier,
    fields: ["title", "percent", "uses", "starts", "ends"],
    // money off every order that uses it: never suggested; only the owner sets Allow, and the caps hold at every level (decided 2026-11-22, 2026-12-05)
    suggestsAllow: false,
  },  [SHOPIFY_REFUND]: {
    // any agent an approver grants "Refund an order" on the Tools step; never a proposal
    agents: "granted",
    grant: SHOPIFY_REFUND_GRANT,
    tier: "Draft" as Tier,
    fields: ["whole", "lines", "amount", "refunded_before"],
    // money back to a customer, with no undo: never suggested; only the owner sets Allow, and the caps hold at every level (decided 2026-11-22, 2026-12-05)
    suggestsAllow: false,
  },
  [BROWSER_SUBMIT]: {
    // any agent the owner gives "Fill and send a form" (decided 2026-12-11); never a proposal or need_tool
    agents: "granted",
    grant: BROWSER_SUBMIT_GRANT,
    tier: "Draft" as Tier,
    fields: FORM_FIELDS,
    // sends a model's words to a site: never suggested; only the owner sets Allow, and the floor holds at every level (decided 2026-12-11)
    suggestsAllow: false,
  },
} as const satisfies Record<string, ActionDef>;
export type ToolName = keyof typeof TOOLS;

/**
 * Why this agent may not propose this action type, or null. `grants` is the catalog tools the agent's
 * active spec holds (null when it couldn't be read, which refuses a granted action).
 */
export function refuseAgent(def: ActionDef, tool: string, agentId: string, grants: readonly string[] | null): string | null {
  if (def.agents === "granted") {
    if (!def.grant) return `${tool} names no tool to grant.`;
    return grants?.includes(def.grant) ? null : `${agentId} hasn't been given ${def.grant} on its Can do toggles.`;
  }
  return def.agents.includes(agentId) ? null : `${agentId} may not use ${tool}.`;
}

export interface AnnotateArgs {
  attach?: boolean;
  /** Object in the private receipts bucket; must sit under this transaction's own folder. */
  receipt_path?: string;
  category_id?: string;
  /** The category's name, for the preview only; the id is what is written. */
  category?: string;
  note?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const RECEIPT_TYPES: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", heic: "image/heic", webp: "image/webp", txt: "text/plain" };
export const MAX_RECEIPT_BYTES = 10_000_000;

export const receiptPathOk = (target: string, path: string) => {
  const m = /^(\d{4})\/([^/]+)\/receipt\.([a-z]+)$/.exec(path);
  return !!m && m[2] === target && m[3] in RECEIPT_TYPES;
};

export interface DraftArgs { subject: string; body: string }
export const DRAFT_LIMITS = { subject: 150, body: 1500 };

/** Why a Gmail draft's text is refused: one-line subject, plain body, no links, no control characters. */
export function refuseDraft(args: Record<string, unknown>): string | null {
  const extra = Object.keys(args).filter((k) => !(TOOLS[DRAFT_EMAIL].fields as readonly string[]).includes(k));
  if (extra.length) return `Fields not on the allow-list: ${extra.join(", ")}. An email holds only a subject and a body; the recipient comes from the leads list.`;
  const { subject, body } = args as Partial<DraftArgs>;
  if (typeof subject !== "string" || !subject.trim()) return "The draft needs a subject.";
  if (subject.length > DRAFT_LIMITS.subject) return `The subject is longer than ${DRAFT_LIMITS.subject} characters.`;
  if (/[\u0000-\u001f\u007f]/.test(subject)) return "The subject must be one line of plain text.";
  if (typeof body !== "string" || !body.trim()) return "The draft needs a body.";
  if (body.length > DRAFT_LIMITS.body) return `The body is longer than ${DRAFT_LIMITS.body} characters.`;
  if (/[\u0000-\u0009\u000b-\u001f\u007f]/.test(body)) return "The body may not hold control characters.";
  if (/https?:\/\/|www\./i.test(subject + body)) return "A draft may not hold links: a web page could have put them there.";
  return null;
}

/** Whether a campaign may go to this list: it must be one of the business's own Klaviyo lists, as Klaviyo lists them now. */
export function refuseCampaignTo(listId: string, lists: readonly { id: string }[]): string | null {
  return lists.some((l) => l.id === listId) ? null : "That list isn't one of the business's Klaviyo lists.";
}

/** Whether the business may draft an email to this lead: an address on the row, not suppressed, not a lead the owner closed. */
export function refuseDraftTo(lead: { email: string | null; stage: string } | null, suppressed: Set<string>): string | null {
  if (!lead) return "That lead isn't on the leads list.";
  const to = (lead.email ?? "").trim().toLowerCase();
  if (!/^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i.test(to)) return "That lead has no email address on the leads list.";
  if (suppressed.has(to)) return `${to} asked not to be emailed.`;
  if (lead.stage === "lost" || lead.stage === "skip") return `That lead is marked ${lead.stage}.`;
  return null;
}

/** Why a proposed action is refused, or null when the gateway may queue it for approval. */
export function refuseProposal(agentId: string, tool: string, target: string, args: Record<string, unknown>, memoMax = 200, grants: readonly string[] | null = null, now = Date.now()): string | null {
  const def = TOOLS[tool as ToolName] as ActionDef | undefined;
  if (!def) return `Unknown write tool "${tool}".`;
  const who = refuseAgent(def, tool, agentId, grants);
  if (who) return who;
  if (tool === DRAFT_EMAIL || tool === SEND_EMAIL) return UUID.test(target) ? refuseDraft(args) : "The target is not a lead on the leads list.";
  if (tool === CAMPAIGN_DRAFT) return listIdOk(target) ? refuseCampaign(args) : "The target is not a Klaviyo list id.";
  if (tool === MAILCHIMP_DRAFT) return audienceIdOk(target) ? refuseMailchimpCampaign(args) : "The target is not a Mailchimp audience id.";
  if (tool === WOO_NOTE) return orderIdOk(target) ? refuseNote(args) : "The target is not a WooCommerce order id.";
  if (tool === HUBSPOT_MOVE) return dealIdOk(target) ? refuseMove(args) : "The target is not a HubSpot deal id.";
  if (tool === META_PAUSE) return adIdOk(target) ? refusePause(args) : "The target is not a Meta ad id.";
  if (tool === INVOICE_DRAFT) return CUSTOMER_ID.test(target) ? refuseInvoice(args) : "The target is not a Stripe customer id.";
  if (tool === SQUARE_INVOICE) return squareTarget(target) ? refuseSquareInvoice(args) : "The target is not a Square customer at a Square location.";
  if (tool === QBO_CATEGORIZE) return expenseTarget(target) ? refuseCategorize(args) : "The target is not a QuickBooks expense line.";
  if (tool === SHOPIFY_TAGS) return shopifyTarget(target) ? refuseTags(args) : "The target is not a Shopify order or customer id.";
  if (tool === SHOPIFY_STOCK) return stockTarget(target) ? refuseStock(args) : "The target is not a Shopify inventory item at a location.";
  if (tool === SHOPIFY_REFUND) return shopifyTarget(target)?.kind === "Order" ? refuseRefund(args) : "The target is not a Shopify order id.";
  if (tool === SHOPIFY_DISCOUNT) return discountTarget(target) ? refuseDiscount(args) : "The target is not a discount code.";
  if (tool === SHOPIFY_SHIP) return shopifyTarget(target)?.kind === "Order" ? refuseShip(args) : "The target is not a Shopify order id.";
  if (tool === SHOPIFY_COPY) return productTarget(target) ? refuseCopy(args) : "The target is not a Shopify product id.";
  if (tool === BROWSER_SUBMIT) return refuseForm(target, args);
  if (tool === CALENDAR_HOLD) return target === `${args.start}/${args.end}` && isoMs(args.start) !== null ? refuseHold(args, now) : "The target is not the hold's own start and end.";
  if (!UUID.test(target)) return "The target is not a Mercury transaction id.";
  const extra = Object.keys(args).filter((k) => !(def.fields as readonly string[]).includes(k));
  if (extra.length) return `Fields not on the allow-list: ${extra.join(", ")}. Only receipt, category and memo can be written.`;
  const a = args as AnnotateArgs;
  if (a.attach !== undefined && typeof a.attach !== "boolean") return "attach must be true or false.";
  if (a.attach && !(typeof a.receipt_path === "string" && receiptPathOk(target, a.receipt_path))) return "The receipt file must be this transaction's own file in the receipts bucket.";
  if (a.category_id !== undefined && !(typeof a.category_id === "string" && UUID.test(a.category_id))) return "category_id must be a Mercury category id.";
  if (a.note !== undefined) {
    if (typeof a.note !== "string" || !a.note.trim()) return "The memo must be text.";
    if (a.note.length > memoMax) return `The memo is longer than ${memoMax} characters.`;
    if (/[\u0000-\u001f]|https?:\/\//i.test(a.note)) return "The memo may not hold links or control characters.";
  }
  if (!a.attach && !a.category_id && !a.note) return "Nothing to write.";
  return null;
}

/** What Mercury shows for the transaction right now, as the gateway re-checks it. */
export interface LiveTxn {
  status: string;
  amount: number;
  note?: string | null;
  categoryData?: { id: string } | null;
  /** Set when Mercury shows a category, even one whose id couldn't be resolved. */
  categoryName?: string | null;
  attachments?: unknown[];
}

export interface Plan {
  attach: boolean;
  categoryId?: string;
  note?: string;
  /** Fields left alone, and why. */
  skipped: string[];
}

/**
 * Decides at execution time what may still be written, against Mercury's live state.
 * Refuses (returns a string) when the transaction isn't the one that was approved.
 * Never replaces what is already there: a category or memo someone set, or an attachment.
 */
export function planWrite(args: AnnotateArgs, live: LiveTxn | null, expect: { amountUsd: number; status: string } | null, categoryIds: Set<string>): Plan | string {
  if (!live) return "Mercury doesn't know this transaction any more.";
  if (live.status !== "sent") return `The transaction is ${live.status}, not settled.`;
  // A receipt belongs to one charge, so it is only ever attached from the books' own row for that charge (Bookkeeper's
  // receipt hunt), and only while the amount still matches it. A category or memo from a job step has no such row: the
  // approver saw the charge on the card, and the target is Mercury's own id for it (2026-12-16, every job card was refused).
  if (args.attach && !expect) return "A receipt is only attached from the books' row for this charge.";
  if (expect && (!(live.amount < 0) || Math.round(Math.abs(live.amount) * 100) !== Math.round(expect.amountUsd * 100))) return "The amount in Mercury no longer matches what was approved.";
  if (expect?.status === "personal") return "The charge is marked personal.";
  const plan: Plan = { attach: false, skipped: [] };
  if (args.attach) {
    // not_needed is the books' word for "no receipt needed" (transfers, card payments): it stops a receipt, not a category or memo
    if (expect?.status === "not_needed") plan.skipped.push("receipt: the charge is marked no receipt needed");
    else if (live.attachments?.length) plan.skipped.push("receipt: Mercury already has an attachment");
    else plan.attach = true;
  }
  if (args.category_id) {
    if (live.categoryData?.id || live.categoryName?.trim()) plan.skipped.push("category: already set in Mercury, never changed by an agent");
    else if (!categoryIds.has(args.category_id)) plan.skipped.push("category: not in Mercury's category list any more");
    else plan.categoryId = args.category_id;
  }
  if (args.note) {
    if (live.note?.trim()) plan.skipped.push("memo: Mercury already has a note, left as it is");
    else plan.note = args.note;
  }
  return plan;
}

export const planIsEmpty = (p: Plan) => !p.attach && !p.categoryId && !p.note;

// ---- Caps (CLAUDE.md: money, email and undo limits). The owner's values live in `policies`; each has
// a limit in code that no row can pass. "looser" says which way is riskier: a bigger purchase
// cap, more emails, or a shorter undo window. Tightening is always allowed.

export type CapKey = "max_purchase_usd" | "max_monthly_spend_usd" | "max_emails_per_day" | "undo_window_minutes" | "max_discount_percent" | "max_discount_uses" | "max_discount_days" | "max_refund_usd" | "max_monthly_refunds_usd" | "max_browser_forms_per_day" | "max_apollo_emails_per_run" | "max_apollo_emails_per_day";
export interface CapDef {
  label: string;
  /** The owner's starting value (Nov 11), used when the row is missing or unreadable. */
  start: number;
  /** The riskier direction. */
  looser: "up" | "down";
  /** The furthest a row may go in the looser direction: a ceiling for "up", a floor for "down". */
  limit: number;
  /** The furthest in the safe direction (0 means "nothing allowed"). */
  safest: number;
  unit: "usd" | "count" | "minutes";
  about: string;
}
export const CAPS: Record<CapKey, CapDef> = {
  max_purchase_usd: { label: "Per purchase", start: 500, looser: "up", limit: 500, safest: 0, unit: "usd", about: "The most any one payment may be. Payments go only to vendors you added." },
  max_monthly_spend_usd: { label: "Per calendar month", start: 1500, looser: "up", limit: 1500, safest: 0, unit: "usd", about: "All agents together, Chicago calendar month, counted from applied payments." },
  max_emails_per_day: { label: "Emails per day", start: 20, looser: "up", limit: 20, safest: 0, unit: "count", about: "Outbound emails from all agents together, Chicago day. Results and alerts to you don’t count." },
  undo_window_minutes: { label: "Undo window", start: 10, looser: "down", limit: 0, safest: 240, unit: "minutes", about: "How long you can undo an action set to Allow before it goes out. 0 means it goes out on the next round." },
  max_discount_percent: { label: "Discount code: percent off", start: DISCOUNT_LIMITS.percent, looser: "up", limit: DISCOUNT_LIMITS.percent, safest: 0, unit: "count", about: "The most off any discount code an agent makes. Every code covers all products, once per customer." },
  max_discount_uses: { label: "Discount code: uses", start: DISCOUNT_LIMITS.uses, looser: "up", limit: DISCOUNT_LIMITS.uses, safest: 0, unit: "count", about: "The most times one agent-made code can be used. Every code has a use limit." },
  max_discount_days: { label: "Discount code: days", start: DISCOUNT_LIMITS.days, looser: "up", limit: DISCOUNT_LIMITS.days, safest: 0, unit: "count", about: "The longest an agent-made code can run, start to end. Every code has an end date." },
  max_refund_usd: { label: "Refund: per refund", start: REFUND_LIMITS.perRefund, looser: "up", limit: REFUND_LIMITS.perRefund, safest: 0, unit: "usd", about: "The most one Shopify refund can be, worked out by Shopify. Every refund waits for you." },
  max_monthly_refunds_usd: { label: "Refunds: per calendar month", start: REFUND_LIMITS.monthly, looser: "up", limit: REFUND_LIMITS.monthly, safest: 0, unit: "usd", about: "All refunds agents made this calendar month together, counted from applied refunds." },
  max_browser_forms_per_day: { label: "Forms per day", start: FORM_LIMITS.perDay, looser: "up", limit: FORM_LIMITS.perDay, safest: 0, unit: "count", about: "Web forms agents send from all agents together, in the business's day. Only on sites you marked Can send forms." },
  max_apollo_emails_per_run: { label: "Apollo work emails per run", start: APOLLO_CAPS.perRun, looser: "up", limit: APOLLO_CAPS.perRun, safest: 0, unit: "count", about: "Work emails code looks up in Apollo for one run's new leads. Each is one Apollo credit; only verified ones are kept." },
  max_apollo_emails_per_day: { label: "Apollo work emails per day", start: APOLLO_CAPS.perDay, looser: "up", limit: APOLLO_CAPS.perDay, safest: 0, unit: "count", about: "Work emails looked up in Apollo from all runs together, in the business's day. Each is one Apollo credit." },
};
export const CAP_KEYS = Object.keys(CAPS) as CapKey[];

/** The value code enforces: the policy row, held inside the code limit; the start value when the row is missing or bad. */
export function effectiveCap(key: CapKey, raw: unknown): number {
  const d = CAPS[key];
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() ? Number(raw) : NaN;
  if (!Number.isFinite(n) || n < 0) return d.start;
  const lo = Math.min(d.limit, d.safest), hi = Math.max(d.limit, d.safest);
  return Math.min(hi, Math.max(lo, n));
}

export const fmtCap = (key: CapKey, v: number) => (CAPS[key].unit === "usd" ? `$${v.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : CAPS[key].unit === "minutes" ? `${v} minutes` : `${v}`);

/** Why a new value for a cap can't be saved, or whether it is looser (a confirm and DASHBOARD_CONTROLS=on). */
export function capChange(key: string, now: number, next: number): { refuse: string } | { looser: boolean } {
  const d = CAPS[key as CapKey];
  if (!d) return { refuse: `Unknown cap ${key}.` };
  const k = key as CapKey;
  if (!Number.isFinite(next) || next < 0) return { refuse: "Pick a number of zero or more." };
  if (d.unit !== "usd" && !Number.isInteger(next)) return { refuse: "Pick a whole number." };
  if (d.unit === "usd" && Math.abs(Math.round(next * 100) - next * 100) > 1e-6) return { refuse: "Whole cents only." };
  if (d.looser === "up" && next > d.limit) return { refuse: `${d.label} can’t go above ${fmtCap(k, d.limit)}. That ceiling is in code (core/gateway/policy.ts).` };
  if (d.looser === "down" && next < d.limit) return { refuse: `${d.label} can’t go below ${fmtCap(k, d.limit)}. That floor is in code (core/gateway/policy.ts).` };
  if (d.looser === "down" && next > d.safest) return { refuse: `${d.label} can be at most ${fmtCap(k, d.safest)}.` };
  if (next === now) return { refuse: "That is already the value." };
  return { looser: d.looser === "up" ? next > now : next < now };
}

export interface Vendor { id: string; name: string; mercury_recipient_id: string | null }

/**
 * Whether a payment may be proposed. Refuses when the payee isn't in vendors, the amount is
 * over the per-purchase cap, or this month plus the amount is over the monthly cap. A first
 * payment to a vendor is flagged so it always waits for the owner, whatever the level. Amounts are cents
 * in code; the payee comes from vendors, never from a web page, an email or model text.
 * A refusal is a cap breach: the caller passes it to onBreach (core/gateway/index.ts).
 */
export function checkPurchase(p: { amountUsd: number; vendorId: string; vendors: Vendor[]; monthSpentUsd: number; paidVendorIds: Set<string>; maxPurchaseUsd: number; maxMonthlyUsd: number }): { ok: false; reason: string } | { ok: true; firstPayment: boolean } {
  const cents = Math.round(p.amountUsd * 100);
  if (!Number.isFinite(p.amountUsd) || cents <= 0) return { ok: false, reason: "The amount must be more than $0." };
  const v = p.vendors.find((x) => x.id === p.vendorId);
  if (!v) return { ok: false, reason: "The payee isn’t on your vendors list." };
  if (!v.mercury_recipient_id) return { ok: false, reason: `${v.name} has no Mercury recipient yet.` };
  if (cents > Math.round(p.maxPurchaseUsd * 100)) return { ok: false, reason: `$${(cents / 100).toFixed(2)} is over the per-purchase cap of $${p.maxPurchaseUsd.toFixed(2)}.` };
  const month = Math.round(p.monthSpentUsd * 100) + cents;
  if (month > Math.round(p.maxMonthlyUsd * 100)) return { ok: false, reason: `This would make $${(month / 100).toFixed(2)} this month, over the monthly cap of $${p.maxMonthlyUsd.toFixed(2)}.` };
  return { ok: true, firstPayment: !p.paidVendorIds.has(v.id) };
}

/**
 * Whether an email may be proposed: never to a suppressed address, never past today's company
 * cap, and for an agent seated in a department, never past that department's cap (held at or
 * under the company cap: core/org-rules.ts deptEmailCap).
 */
export function checkEmail(p: { to: string; suppressed: Set<string>; sentToday: number; maxPerDay: number; dept?: { name: string; sentToday: number; maxPerDay: number } | null }): { ok: false; reason: string } | { ok: true } {
  const to = p.to.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return { ok: false, reason: "That isn’t an email address." };
  if (p.suppressed.has(to)) return { ok: false, reason: `${to} asked not to be emailed.` };
  if (p.sentToday >= p.maxPerDay) return { ok: false, reason: `Today’s email cap (${p.maxPerDay}) is used up.` };
  const d = p.dept;
  if (d && d.sentToday >= Math.min(d.maxPerDay, p.maxPerDay)) return { ok: false, reason: `${d.name}’s email cap for today (${Math.min(d.maxPerDay, p.maxPerDay)}) is used up.` };
  return { ok: true };
}
