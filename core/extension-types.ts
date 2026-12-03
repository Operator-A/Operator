// The slots the paid layer (ee/) may fill, and nothing else (docs/extensions.md). Types only, so
// core/extensions/none.ts and ee/index.ts can both import them without a cycle.
import type { ComponentType } from "react";
import type { Billing } from "@/core/cost-rules";
import type { Similar, SimilarAsk } from "@/core/brain-rules";
import type { CheckTile, SetupHowTo } from "@/core/setup-check-rules";
import type { BillingEvent } from "@/core/shopify-webhook-rules";

/** What a plan check is asked about. Each is checked as the current org, after the role check. */
export type PlanAsk =
  | { kind: "run"; agentId: string; trigger: string; billing?: Billing }
  | { kind: "invite"; email: string; role: string }
  | { kind: "agent_on"; agentIds: string[] }
  | { kind: "custom_server" };

/** The pages a payment on Stripe may come back to: a fixed list, never an address from a form. */
export const RETURN_PLACES = ["settings", "start", "connections"] as const;
export type ReturnPlace = (typeof RETURN_PLACES)[number];

/** One extra Settings section from the paid layer. */
export interface SettingsSection {
  slug: string;
  label: string;
  hint: string;
  Page: ComponentType<{ query: Readonly<Record<string, string | undefined>> }>;
}

export interface Extensions {
  /** "open" is the AGPL app on its own; "cloud" is the hosted edition built with ee/. */
  edition: "open" | "cloud";
  /**
   * Why the business's plan doesn't allow this now (no plan, trial over, seat limit), or null.
   * It can only say no on top of every check in core: core's hard rules, roles, caps and budgets
   * run whatever it answers, and nothing it returns turns one of them off.
   */
  planBlock(ask: PlanAsk): Promise<string | null>;
  /**
   * Extra sections of Settings (docs/settings.md), such as Billing, each at /settings/<slug> after the
   * core ones. Page is a server component, given the page's query (a card's own short messages, such
   * as a problem after a redirect). A slug that clashes with a core section is ignored. Empty: none.
   */
  settingsSections: readonly SettingsSection[];
  /**
   * The hosted Claude option (card 162): the credit balance, the price and the buttons to buy credits,
   * shown on setup step 1 and Connections > Claude when the founder picks OPERATOR's Claude. Server
   * component; back says where Stripe comes back to after a pack is paid; compact shows one line, no
   * buttons. Free setup (a setup conversation on OPERATOR, up to a limit) is said here too. null: no hosted Claude, so
   * only the own-key option is offered (the open edition).
   */
  HostedClaude: ComponentType<{ back: ReturnPlace; owner: boolean; query: Readonly<Record<string, string | undefined>>; compact?: boolean }> | null;
  /** The sign-up page at /signup, given its query. null: no sign-up, /signup is not found (the open edition). */
  SignupPage: ComponentType<{ query: Readonly<Record<string, string | undefined>> }> | null;
  /**
   * Routes at /api/ee/<name> (POST), such as a billing webhook. Each checks its own caller (a
   * signature), since /api is outside the sign-in guard. Empty: every /api/ee route is not found.
   */
  api: Readonly<Record<string, (req: Request) => Promise<Response>>>;
  /**
   * Business switcher slice 2: one line on /new-business saying what a new business costs, or null when there is no plan
   * (the open edition).
   */
  newBusinessPlan: string | null;
  /**
   * Told once, as the new business, right after a signed-in owner makes a business in the app (business switcher slice 2):
   * the hosted edition starts its own 14-day trial. Billing only; never an agent, gateway action or MCP tool.
   */
  afterNewBusiness(): Promise<void>;
  /** Told after People changes (someone added or removed), as the current org. Never stops the change. */
  afterMembersChange(): Promise<void>;
  /**
   * The hosted edition's own Claude key, for a business with no key of its own that is on managed
   * credits with enough balance and a plan that allows runs (card 128 slice 4); null otherwise. Asked
   * by integrations/anthropic.ts only, and only when the business has no key of its own.
   */
  pooledKey(): Promise<string | null>;
  /**
   * Told after every run ends, as the run's org, with its cost from the price list and who paid for
   * the model. Credits take the run's charge here, once per run. Never stops or changes the run.
   */
  afterRun(run: { runId: string; costUsd: number; billing: Billing }): Promise<void>;
  /**
   * Told once per scheduler round, after every business's turn, as no business (card 232): the cloud
   * edition's weekly shared-brain sync. Never stops the scheduler; says what it did in a few words.
   */
  afterSchedule(now: number): Promise<string | null>;
  /**
   * What businesses like this one found (card 233): counts over the shared brain's floor, said by
   * code from the live count, and lessons from OPERATOR's playbook. Read-only advice for Avery's
   * "Businesses like yours" tool, asked as the current business with only a topic from a fixed list,
   * its kind and its revenue band. null: no shared brain (the open edition), so the tool isn't offered.
   */
  similarBusinesses(ask: SimilarAsk): Promise<Similar | null>;
  /**
   * Setup how-tos OPERATOR staff reviewed and published for one tool's setup check (card 285), given to
   * the setup agent up front so a known gap needs no web search. Staff words only, never a business's.
   * Empty in the open edition.
   */
  setupHowTos(tile: CheckTile): Promise<SetupHowTo[]>;
  /**
   * OPERATOR's own Shopify Billing (one-click Shopify connect slice 5a, docs/shopify-connect.md) for a business made from
   * a Shopify install: the hosted edition charging for its own plan, never an agent action. null: no billing (the open edition).
   */
  shopifyBilling: {
    /** A signed billing webhook, as the store's business (found by org_for_shop). Throws to have Shopify send it again. */
    event(e: BillingEvent): Promise<string>;
    /** Once per scheduler round, as each business: queues the billing job when a read or the month's seat charge is due. Says what it did, or null. */
    due(now: number): Promise<string | null>;
    /** The shopify_billing job, as its business: reads the install back from Shopify and adds the month's seat charge. */
    job(payload: unknown): Promise<{ ok: boolean; text: string }>;
    /**
     * Slice 5b: right after an owner connects a store, as their business: where to send them next (the approve step, for a
     * business billed through Shopify whose plan isn't approved there yet), or null for the usual page.
     */
    afterConnect(): Promise<string | null>;
    /** Slice 5b: back from Shopify's approval page, as the signed-in member's business: reads the install back once and says where to go. */
    returned(): Promise<string>;
    /** Slice 5b: /shopify/signup, making an account from a fresh Shopify claim with no sign-up code (decided 2026-12-02). */
    Signup: ComponentType<{ shop: string; query: Readonly<Record<string, string | undefined>> }>;
    /** Slice 5b: /shopify/approve, the one step left after the store connects: start the plan in Shopify. */
    Approve: ComponentType<{ query: Readonly<Record<string, string | undefined>> }>;
  } | null;
}

/** Every slot, so check:open-core can make sure each edition fills each one. */
export const SLOTS = ["edition", "planBlock", "settingsSections", "HostedClaude", "SignupPage", "newBusinessPlan", "afterNewBusiness", "api", "afterMembersChange", "pooledKey", "afterRun", "afterSchedule", "similarBusinesses", "setupHowTos", "shopifyBilling"] as const satisfies readonly (keyof Extensions)[];
