// Copyright Operator Enterprises and Technologies, LLC. Licensed under ee/LICENSE, not the AGPL-3.0.
// The cloud edition's slots (docs/extensions.md). Built in only when OPERATOR_EDITION=cloud.
import type { Extensions } from "@/core/extension-types";
import { settingsSections } from "./settings-sections";
import { SignupPage } from "./signup-page";
import { similarBusinesses, syncBrain } from "./brain";
import { setupHowTos } from "./playbook";
import { ShopifySignupPage } from "./shopify-signup-page";

const cloud: Extensions = {
  edition: "cloud",
  settingsSections,
  SignupPage,
  ShopifySignupPage,
  afterSchedule: syncBrain,
  similarBusinesses,
  setupHowTos,
};

export default cloud;
