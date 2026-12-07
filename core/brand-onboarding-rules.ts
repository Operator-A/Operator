// The handbook in onboarding (docs/handbook.md "In setup"; brand book onboarding slice 1, decided 2026-12-03, and
// handbook slice 1, decided 2026-12-07): setup's "Your handbook" step walks About us first, then the Voice sections, and
// the Company page keeps a "Finish your handbook" card until those interview sections are kept. Pure, so
// `npm run check:handbook` tests it. The times are worked out in code from the
// sections' questions (about a minute a question), never typed in.
import { SECTIONS, VOICE_IDS, brandCards, handbookEditHref, handbookHref, nextUp, sectionOf, type CardState, type Kept, type SectionId } from "./handbook-rules";

/** The walk's sections, in order: About us, then the Voice chapter (handbook slice 1). Policies are short forms on the Handbook page. */
export const WALK_IDS: readonly SectionId[] = ["about", ...VOICE_IDS];
/** The walk's sections that have an interview: these six being kept is what "complete" means (How you look stays optional). */
export const TALK_SECTIONS: readonly SectionId[] = SECTIONS.filter((s) => s.interview && WALK_IDS.includes(s.id)).map((s) => s.id);

/** About how long one section's talk takes, in minutes: a minute a question, at least 3. */
export const minutesFor = (id: SectionId): number => Math.max(3, sectionOf(id).questions.length);

/** About how long the whole book takes, rounded to 5 minutes. */
export const bookMinutes = (): number => Math.round(TALK_SECTIONS.reduce((t, id) => t + minutesFor(id), 0) / 5) * 5;

/** The two ways to build the book in setup: the interview on OPERATOR, or the founder's own AI with a copied prompt. */
export const BRAND_WAYS = ["here", "own"] as const;
export type BrandWay = (typeof BRAND_WAYS)[number];
export const isBrandWay = (w: unknown): w is BrandWay => typeof w === "string" && (BRAND_WAYS as readonly string[]).includes(w);

/**
 * The book in the founder's own AI once it is connected to OPERATOR (tools-first onboarding slice 2, decided 2026-12-06):
 * one short prompt, pasted once. The AI reads the book with get_brand and saves each section with draft_brand; nothing
 * else. Each draft waits for the owner's Keep in OPERATOR, so the prompt can't make anything reach an agent.
 */
export function aiBrandPrompt(business: string): string {
  const biz = business.trim() || "my business";
  return [
    `Help me fill in the handbook for ${biz} in OPERATOR.`,
    "First call get_handbook to see each section, its fields, and what is already kept.",
    "Then interview me one section at a time, in the order get_handbook lists them, starting with the first one not kept yet. Ask one question at a time, and ask for a real example when my answer is vague.",
    "When a section feels right, show it to me, then save it with draft_handbook. Use only get_handbook and draft_handbook.",
    "Never write facts about products, origins or certifications: those come from the store, not the handbook.",
    "I keep each draft myself in OPERATOR.",
  ].join("\n");
}

/** The walk on OPERATOR (slice 2): one talk section at a time, in order, each ending with Keep and continue. */
export const BRAND_WALK = "/handbook/walk";
export const brandWalkHref = (id: SectionId, way: BrandWay = "here") => `${BRAND_WALK}/${id}${way === "own" ? "?way=own" : ""}`;

/** Where a section starts for a way: the walk, with the interview (here) or the whole prompt to copy (own). How you look is a form either way. */
export function startFor(id: SectionId, way: BrandWay): string {
  if (!sectionOf(id).interview) return handbookEditHref(id);
  return brandWalkHref(id, way);
}

type WalkCard = { id: SectionId; state: CardState };
type Drafts = Parameters<typeof brandCards>[1];
const open = (c: WalkCard) => c.state === "new" || c.state === "draft";

/**
 * The walk's next talk section after `from`, as it stands once `from` is kept (a keep opens the sections that build on
 * it): the first open one (nothing kept yet, or a draft waiting) later in the book, then the first open one before it.
 * Kept and locked sections are skipped; null once every talk is kept (or the rest stay locked), which is when the
 * walk's last keep goes to the Company page.
 */
export function walkNext(kept: Kept, drafts: Drafts, from: SectionId | null): SectionId | null {
  const cards = brandCards(from ? { ...kept, [from]: kept[from] ?? {} } : kept, drafts, WALK_IDS);
  const talks = TALK_SECTIONS.map((id) => cards.find((c) => c.id === id)).filter((c): c is (typeof cards)[number] => !!c && open(c) && c.id !== from);
  const at = from ? TALK_SECTIONS.indexOf(from) : -1;
  return (talks.find((c) => TALK_SECTIONS.indexOf(c.id) > at) ?? talks[0])?.id ?? null;
}

/** The walk's stepper: every section in book order with how it stands, the one shown marked now. */
export function walkSteps(cards: readonly WalkCard[], now: SectionId): { id: SectionId; n: number; title: string; state: "kept" | "now" | "draft" | "open" | "locked" }[] {
  return cards.map((c, i) => ({ id: c.id, n: i + 1, title: sectionOf(c.id).title, state: c.id === now ? "now" : c.state === "kept" ? "kept" : c.state === "draft" ? "draft" : c.state === "locked" ? "locked" : "open" }));
}

export interface BrandDue {
  kept: number; of: number; drafts: number;
  next: { id: SectionId; state: CardState; title: string; minutes: number; href: string } | null;
}

/**
 * The Company page's "Finish your handbook" card: null once the five interview sections are kept. Otherwise how
 * many are kept, how many drafts wait for Keep, and the next step (a waiting draft first, then the first open section).
 */
export function brandDue(kept: Kept, drafts: Partial<Record<SectionId, { version: number; created_at: string }>>): BrandDue | null {
  const keptN = TALK_SECTIONS.filter((id) => kept[id]).length;
  if (keptN === TALK_SECTIONS.length) return null;
  const cards = brandCards(kept, drafts, WALK_IDS);
  const n = nextUp(cards);
  return {
    kept: keptN, of: TALK_SECTIONS.length, drafts: cards.filter((c) => c.state === "draft").length,
    next: n ? { id: n.id, state: n.state, title: sectionOf(n.id).title, minutes: minutesFor(n.id), href: sectionOf(n.id).interview ? brandWalkHref(n.id) : n.state === "draft" ? handbookHref(n.id) : handbookEditHref(n.id) } : null,
  };
}

/** The card's line under its title, in words. */
export function dueLine(d: BrandDue): string {
  const head = `${d.kept} of ${d.of} sections kept.`;
  if (!d.next) return `${head} Your agents write with what's kept.`;
  if (d.next.state === "draft") return `${head} A draft of ${d.next.title} is waiting for you to keep it.`;
  return `${head} Your agents write with what's kept; next is ${d.next.title}, about ${d.next.minutes} minutes.`;
}
