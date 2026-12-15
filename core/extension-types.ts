// The slots the cloud layer (ee/) may fill, and nothing else (docs/extensions.md). Types only, so
// core/extensions/none.ts and ee/index.ts can both import them without a cycle.
import type { ComponentType } from "react";
import type { Similar, SimilarAsk } from "@/core/brain-rules";
import type { CheckTile, SetupHowTo } from "@/core/setup-check-rules";

/** One extra Settings section from the cloud layer. */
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
   * Extra sections of Settings (docs/settings.md), such as Shared brain, each at /settings/<slug> after the
   * core ones. Page is a server component, given the page's query (a card's own short messages, such
   * as a problem after a redirect). A slug that clashes with a core section is ignored. Empty: none.
   */
  settingsSections: readonly SettingsSection[];
  /** The sign-up page at /signup, given its query. null: no sign-up, /signup is not found (the open edition). */
  SignupPage: ComponentType<{ query: Readonly<Record<string, string | undefined>> }> | null;
  /**
   * /shopify/signup (one-click Shopify connect slice 5b, decided 2026-12-02): making an account from a fresh Shopify claim
   * with no sign-up code. null: no sign-up, so the claim page asks to sign in (the open edition).
   */
  ShopifySignupPage: ComponentType<{ shop: string; query: Readonly<Record<string, string | undefined>> }> | null;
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
}

/** Every slot, so check:open-core can make sure each edition fills each one. */
export const SLOTS = ["edition", "settingsSections", "SignupPage", "ShopifySignupPage", "afterSchedule", "similarBusinesses", "setupHowTos"] as const satisfies readonly (keyof Extensions)[];
