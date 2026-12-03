// Making a new business under your own sign-in (business switcher slice 2, decided 2026-12-03): the pure parts, so
// check:new-business tests them. The business is made through core/install's newOrg like every other business: you
// as its only owner, every agent off duty, every action type at Draft, the org switch off, nothing copied.
import { randomBytes } from "node:crypto";

/** Start values; a person can make at most this many businesses this way in any 30 days. */
export const NEW_BUSINESS_LIMITS = { perPersonPerMonth: 3, nameMax: 120 } as const;
/** The `added_by` on the owner row of a business made this way, which the limit counts. */
export const NEW_BUSINESS_ADDED_BY = "new-business";
const MONTH = 30 * 86_400_000;

/** A slug for a new business from its name, with a random tail so two businesses never clash. */
export function slugFor(name: string, tail: string = randomBytes(3).toString("hex")): string {
  const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30).replace(/-+$/, "");
  return `${base.length >= 2 ? base : "business"}-${tail}`;
}

/** The business name as typed, trimmed and with runs of spaces made one; or why it can't be used. */
export function businessName(raw: unknown): { name: string } | { problem: string } {
  const name = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!name) return { problem: "Give the business a name." };
  if (name.length > NEW_BUSINESS_LIMITS.nameMax) return { problem: `Keep the name to ${NEW_BUSINESS_LIMITS.nameMax} characters.` };
  return { name };
}

/** How many businesses this address made in the app in the last 30 days, from its own memberships. */
export function madeThisMonth(memberships: readonly { addedBy: string | null; createdAt: string | null }[], now: number): number {
  return memberships.filter((m) => m.addedBy === NEW_BUSINESS_ADDED_BY && m.createdAt && now - Date.parse(m.createdAt) < MONTH).length;
}

/** Why another business can't be made now, or null. */
export function newBusinessBlock(made: number): string | null {
  const max = NEW_BUSINESS_LIMITS.perPersonPerMonth;
  return made >= max ? `You've made ${max} businesses in the last 30 days, the most for now. Try again later.` : null;
}
