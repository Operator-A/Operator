// What each gateway action type is called on a card (the Inbox, an approval card, a Telegram message). Pure: no
// database, so the Inbox and the channels' words (core/channel-rules.ts) share one list.
import { CALENDAR_HOLD, CAMPAIGN_DRAFT, DRAFT_EMAIL, HUBSPOT_MOVE, INVOICE_DRAFT, MAILCHIMP_DRAFT, META_PAUSE, SEND_EMAIL, WOO_NOTE } from "@/core/gateway/policy";
import { QBO_CATEGORIZE } from "@/core/quickbooks-rules";
import { SQUARE_INVOICE } from "@/core/square-rules";
import { BROWSER_SUBMIT } from "@/core/browser-form-rules";
import { SHOPIFY_COPY, SHOPIFY_DISCOUNT, SHOPIFY_REFUND, SHOPIFY_SHIP, SHOPIFY_STOCK, SHOPIFY_TAGS } from "@/core/shopify-actions";

export const KIND_LABEL: Record<string, string> = { [DRAFT_EMAIL]: "Gmail draft", [SEND_EMAIL]: "Gmail email", [CAMPAIGN_DRAFT]: "Klaviyo campaign draft", [CALENDAR_HOLD]: "Calendar hold", [SHOPIFY_TAGS]: "Shopify tags", [SHOPIFY_STOCK]: "Shopify stock", [SHOPIFY_COPY]: "Shopify product copy", [SHOPIFY_SHIP]: "Shopify shipped", [SHOPIFY_DISCOUNT]: "Shopify discount code", [SHOPIFY_REFUND]: "Shopify refund", [INVOICE_DRAFT]: "Stripe invoice draft", [SQUARE_INVOICE]: "Square invoice draft", [MAILCHIMP_DRAFT]: "Mailchimp campaign draft", [WOO_NOTE]: "WooCommerce order note", [HUBSPOT_MOVE]: "HubSpot deal move", [META_PAUSE]: "Meta ad pause", [QBO_CATEGORIZE]: "QuickBooks category", [BROWSER_SUBMIT]: "Fill and send a form" };

/** A kind's name, or the Mercury change every other card is. */
export const kindName = (tool: string | null | undefined) => (tool && KIND_LABEL[tool]) || "Mercury change";
