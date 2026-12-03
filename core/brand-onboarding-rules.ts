// The brand book in onboarding (docs/brand-book.md "In setup", brand book onboarding slice 1, decided 2026-12-03):
// setup's last step introduces the brand book and the Company page keeps a "Finish your brand book" card until the
// five interview sections are kept. Pure, so `npm run check:brand` tests it. The times are worked out in code from the
// sections' questions (about a minute a question), never typed in.
import { SECTIONS, brandCards, brandEditHref, brandHref, nextUp, sectionOf, type CardState, type Kept, type SectionId } from "./brand-rules";
import { brandInterviewHref } from "./brand-interview-rules";

/** The sections that have an interview: these five being kept is what "complete" means (How you look stays optional). */
export const TALK_SECTIONS: readonly SectionId[] = SECTIONS.filter((s) => s.interview).map((s) => s.id);

/** About how long one section's talk takes, in minutes: a minute a question, at least 3. */
export const minutesFor = (id: SectionId): number => Math.max(3, sectionOf(id).questions.length);

/** About how long the whole book takes, rounded to 5 minutes. */
export const bookMinutes = (): number => Math.round(TALK_SECTIONS.reduce((t, id) => t + minutesFor(id), 0) / 5) * 5;

/** The shortest and longest talk, for "5 short talks, 4 to 9 minutes each". */
export function talkRange(): { n: number; min: number; max: number } {
  const ms = TALK_SECTIONS.map(minutesFor);
  return { n: TALK_SECTIONS.length, min: Math.min(...ms), max: Math.max(...ms) };
}

/** The two ways to build the book in setup: the interview on OPERATOR, or the founder's own AI with a copied prompt. */
export const BRAND_WAYS = ["here", "own"] as const;
export type BrandWay = (typeof BRAND_WAYS)[number];
export const isBrandWay = (w: unknown): w is BrandWay => typeof w === "string" && (BRAND_WAYS as readonly string[]).includes(w);

/** Where a section starts for a way: the interview page, or the section page with its prompt to copy. How you look is a form either way. */
export function startFor(id: SectionId, way: BrandWay): string {
  if (!sectionOf(id).interview) return brandEditHref(id);
  return way === "here" ? brandInterviewHref(id) : brandHref(id);
}

export interface BrandDue {
  kept: number; of: number; drafts: number;
  next: { id: SectionId; state: CardState; title: string; minutes: number; href: string } | null;
}

/**
 * The Company page's "Finish your brand book" card: null once the five interview sections are kept. Otherwise how
 * many are kept, how many drafts wait for Keep, and the next step (a waiting draft first, then the first open section).
 */
export function brandDue(kept: Kept, drafts: Partial<Record<SectionId, { version: number; created_at: string }>>): BrandDue | null {
  const keptN = TALK_SECTIONS.filter((id) => kept[id]).length;
  if (keptN === TALK_SECTIONS.length) return null;
  const cards = brandCards(kept, drafts);
  const n = nextUp(cards);
  return {
    kept: keptN, of: TALK_SECTIONS.length, drafts: cards.filter((c) => c.state === "draft").length,
    next: n ? { id: n.id, state: n.state, title: sectionOf(n.id).title, minutes: minutesFor(n.id), href: n.state === "draft" ? brandHref(n.id) : startFor(n.id, "here") } : null,
  };
}

/** The card's line under its title, in words. */
export function dueLine(d: BrandDue): string {
  const head = `${d.kept} of ${d.of} sections kept.`;
  if (!d.next) return `${head} Your agents write with what's kept.`;
  if (d.next.state === "draft") return `${head} A draft of ${d.next.title} is waiting for you to keep it.`;
  return `${head} Your agents write with what's kept; next is ${d.next.title}, about ${d.next.minutes} minutes.`;
}
