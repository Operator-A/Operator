// The open edition's slots: no extra Settings sections, no sign-up pages, no shared brain. tsconfig points
// "operator-extensions" here; next.config.ts points it at ee/index.ts only when OPERATOR_EDITION=cloud (docs/extensions.md).
import type { Extensions } from "@/core/extension-types";

const none: Extensions = {
  edition: "open",
  settingsSections: [],
  SignupPage: null,
  // no sign-up from a Shopify install: an owner adds people on Settings > People
  ShopifySignupPage: null,
  // no shared brain: a self-hosted OPERATOR is one company, with nobody to learn from
  afterSchedule: async () => null,
  similarBusinesses: async () => null,
  // no playbook: the setup check looks every step up on the tool's help site
  setupHowTos: async () => [],
};

export default none;
