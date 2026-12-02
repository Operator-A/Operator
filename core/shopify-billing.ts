// OPERATOR's own Shopify Billing (one-click Shopify connect slice 5a, docs/shopify-connect.md): how the hosted edition
// charges a business made from a Shopify install for its own OPERATOR plan, decided 2026-12-02 (Shopify's App Store
// requirement 1.2). This is OPERATOR's billing, never an agent action: no agent, gateway action type or MCP tool
// reaches these documents. They run only through integrations/mcp.ts shopifyBilling, which only ee/shopify-billing.ts
// calls (check:shopify-billing). scripts/validate-graphql.mjs allows these three mutations in this file and nowhere
// else, as it allows the store actions only in core/shopify-actions.ts.
//
// Three fixed mutations and one fixed read, nothing more. Amounts come from the plan in code (ee/plan-rules.ts,
// ee/credit-rules.ts), checked again in ee/shopify-billing-rules.ts before anything is sent.
import { gql } from "@/core/shopify-rules";

/** The plan: $20 every 30 days, plus a usage line for people after the owner, with a cap the owner approves once. */
export const BILLING_SUBSCRIBE = gql`mutation BillingSubscribe($name: String!, $returnUrl: URL!, $trialDays: Int!, $test: Boolean!, $base: MoneyInput!, $cap: MoneyInput!, $terms: String!) {
  appSubscriptionCreate(name: $name, returnUrl: $returnUrl, trialDays: $trialDays, test: $test, lineItems: [{ plan: { appRecurringPricingDetails: { price: $base, interval: EVERY_30_DAYS } } }, { plan: { appUsagePricingDetails: { cappedAmount: $cap, terms: $terms } } }]) {
    appSubscription { id status }
    confirmationUrl
    userErrors { field message }
  }
}`;

/** One month's charge for the people after the owner, on the plan's usage line. Shopify keeps one per idempotency key. */
export const BILLING_SEATS = gql`mutation BillingSeats($line: ID!, $price: MoneyInput!, $description: String!, $key: String!) {
  appUsageRecordCreate(subscriptionLineItemId: $line, price: $price, description: $description, idempotencyKey: $key) {
    appUsageRecord { id }
    userErrors { field message }
  }
}`;

/** One prepaid credit pack, paid once. */
export const BILLING_PACK = gql`mutation BillingPack($name: String!, $price: MoneyInput!, $returnUrl: URL!, $test: Boolean!) {
  appPurchaseOneTimeCreate(name: $name, price: $price, returnUrl: $returnUrl, test: $test) {
    appPurchaseOneTime { id status }
    confirmationUrl
    userErrors { field message }
  }
}`;

/** The app's install on this store, read back from Shopify: whether it is a development store, its latest subscriptions and one-time purchases. */
export const BILLING_READ = gql`query BillingRead {
  shop { plan { partnerDevelopment } }
  currentAppInstallation {
    allSubscriptions(first: 5, reverse: true, sortKey: CREATED_AT) {
      nodes {
        id name status test trialDays createdAt currentPeriodEnd
        lineItems { id plan { pricingDetails { __typename ... on AppRecurringPricing { price { amount currencyCode } } ... on AppUsagePricing { cappedAmount { amount currencyCode } } } } }
      }
    }
    oneTimePurchases(first: 20, reverse: true, sortKey: CREATED_AT) {
      nodes { id name status test createdAt price { amount currencyCode } }
    }
  }
}`;

export const BILLING_DOCS = { subscribe: BILLING_SUBSCRIBE, seats: BILLING_SEATS, pack: BILLING_PACK, read: BILLING_READ } as const;
export type BillingOp = keyof typeof BILLING_DOCS;
export const isBillingOp = (v: unknown): v is BillingOp => typeof v === "string" && Object.hasOwn(BILLING_DOCS, v);

/** The mutations this file may hold (validate-graphql reads this list too). */
export const BILLING_MUTATION_FIELDS = ["appSubscriptionCreate", "appUsageRecordCreate", "appPurchaseOneTimeCreate"] as const;

/** Only one of the fixed billing documents, exactly, may be sent on the billing path. */
export function assertBillingDoc(doc: string): void {
  if (!Object.values(BILLING_DOCS).includes(doc as never)) throw new Error("only a fixed billing document may be sent on OPERATOR's billing path");
}
