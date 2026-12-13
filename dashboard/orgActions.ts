"use server";
// Org chart actions (docs/org-chart.md). Each checks the login again. Seats and departments need
// no Controls: the chart decides where an agent sits, never what it can read or do, and nothing
// here runs. Department limits (slice 2) are like the company caps: tightening is always allowed,
// loosening needs DASHBOARD_CONTROLS=on and a confirm.
import { audit } from "@/core/audit";
import { revalidatePath } from "next/cache";
import type { ActionResult } from "./actions";
import { asRole } from "./data";
import { saveBusiness } from "@/core/business";
import { saveSettingsFields } from "@/core/settings";
import { OFFER_TERMS_MAX, type SettingsEdit } from "@/core/settings-rules";
import { businessProblem } from "@/core/business-rules";
import { ownMeasureDefs } from "@/core/measures";

const fail = (e: unknown): ActionResult => ({ ok: false, text: e instanceof Error ? e.message : String(e) });
const done = (text: string): ActionResult => { revalidatePath("/", "layout"); return { ok: true, text }; };

// ---- Department limits and rules (slice 2)

/** The business's own words (Settings): its name, a line about it and the owner's name, which every agent is told. */
export async function saveBusinessProfile(f: { name: string; about: string; ownerName: string }): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const b = { name: String(f?.name ?? ""), about: String(f?.about ?? ""), ownerName: String(f?.ownerName ?? "") };
  const problem = businessProblem(b);
  if (problem) return { ok: false, text: problem };
  try {
    await saveBusiness(b);
    await audit(me, "save_business_profile", null, { name: b.name.trim() });
    return done("Saved. Agents get the new words from their next run.");
  } catch (e) { return fail(e); }
}

/** The business's time zone (Settings > General, and setup's first step from the browser). Owners only. */
export async function saveTimeZone(tz: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    const r = await saveSettingsFields({ timeZone: String(tz ?? "") }, ["timeZone"], () => 64);
    if ("problem" in r) return { ok: false, text: r.problem };
    await audit(me, "save_time_zone", null, { time_zone: r.settings.timeZone });
    return done("Saved. Times, today’s limits and schedules use it from now on.");
  } catch (e2) { return fail(e2); }
}

/** Where things go (Settings): the owner email, website, Shopify store, Mercury accounts and Notion pages of this business. */
const WHERE_KEYS = ["ownerEmail", "siteUrl", "shopifyDomain", "mercuryAccountIds", "notionBriefParent", "notionBriefsDb", "notionLeadsParent", "notionBooksParent"] as const;
const PRODUCT_KEYS = ["productCollections", "productFields", "offerTerms"] as const;
const COST_KEYS = ["costSource", "costNumber"] as const;

export async function saveWhereThingsGo(f: Pick<SettingsEdit, (typeof WHERE_KEYS)[number]>): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    const r = await saveSettingsFields(f, WHERE_KEYS, () => 300);
    if ("problem" in r) return { ok: false, text: r.problem };
    await audit(me, "save_settings", null, { owner_email: r.settings.ownerEmail, shopify: r.settings.shopifyDomain });
    return done("Saved. Agents use the new settings from their next run.");
  } catch (e2) { return fail(e2); }
}

/** What agents may say about the products (docs/product-facts.md): collections, fields and offer terms. Owners only. */
export async function saveProductFacts(f: Pick<SettingsEdit, "productCollections" | "productFields" | "offerTerms">): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    const r = await saveSettingsFields(f, PRODUCT_KEYS, (k) => (k === "offerTerms" ? OFFER_TERMS_MAX + 1 : 1000));
    if ("problem" in r) return { ok: false, text: r.problem };
    const s = r.settings;
    await audit(me, "save_product_facts", null, { collections: s.productCollections.join(", "), fields: s.productFields.length, offer_terms: !!s.offerTerms });
    return done("Saved. Agents use the new product facts from their next run.");
  } catch (e2) { return fail(e2); }
}

/** Daily numbers (docs/daily-numbers.md): where cost of goods comes from. A number from your own tool must be one of this business's, in dollars. Owners only. */
export async function saveDailyNumbers(f: Pick<SettingsEdit, "costSource" | "costNumber">): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    if (f?.costSource === "own" && !(await ownMeasureDefs()).some((d) => d.key === f.costNumber && d.unit === "usd")) return { ok: false, text: "Pick a number in dollars from your own tools." };
    const r = await saveSettingsFields(f, COST_KEYS, () => 20);
    if ("problem" in r) return { ok: false, text: r.problem };
    await audit(me, "save_daily_numbers", null, { cost_source: r.settings.costSource });
    return done("Saved. The next daily numbers use it.");
  } catch (e2) { return fail(e2); }
}
