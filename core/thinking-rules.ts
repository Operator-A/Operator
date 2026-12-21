// The thinking model (docs/thinking-model.md, decided 2026-12-21): the one model and effort OPERATOR itself thinks with
// for a business: the job chat (New job, Talk to OPERATOR), Ask about this run, the job coordinator when the job names no
// model of its own, the Handbook interview, and the model a new model step starts on. Only the owner picks it; a pick is
// one of the listed models (integrations/models.ts) whose maker has a working key. It grants nothing and never raises a
// cap: a use whose cap the pick doesn't fit takes the cheapest ready model of the same maker that fits, and says so.
// Pure rules here, tested by `npm run check:thinking`; the policies row is read and saved in core/thinking.ts.

/** The policies key the setting is kept under. */
export const THINKING_KEY = "thinking";

export type Effort = "quick" | "balanced" | "deep";
/** Quick, Balanced, Deep: the effort each sends to the model. */
export const EFFORTS: readonly { id: Effort; label: string; wire: "low" | "medium" | "high"; line: string }[] = [
  { id: "quick", label: "Quick", wire: "low", line: "Answers straight away." },
  { id: "balanced", label: "Balanced", wire: "medium", line: "Thinks a little before it answers." },
  { id: "deep", label: "Deep", wire: "high", line: "Thinks longest. Slower, about twice the cost." },
];
export const isEffort = (v: unknown): v is Effort => EFFORTS.some((e) => e.id === v);
export const effortOf = (e: Effort) => EFFORTS.find((x) => x.id === e) ?? EFFORTS[1];

export interface Thinking {
  /** The owner's pick, or null for OPERATOR's own order (DRAFT_MODELS, then the rest). */
  model: string | null;
  effort: Effort;
  at?: string;
  by?: string;
}
/** Where every business starts: no pick (OPERATOR's order), Balanced. */
export const THINKING_START: Thinking = { model: null, effort: "balanced" };

/** The saved row, read as data: anything else is the start. */
export function readThinking(v: unknown): Thinking {
  if (!v || typeof v !== "object") return THINKING_START;
  const o = v as Record<string, unknown>;
  const model = typeof o.model === "string" && o.model.length > 0 && o.model.length <= 80 ? o.model : null;
  return {
    model,
    effort: isEffort(o.effort) ? o.effort : THINKING_START.effort,
    ...(typeof o.at === "string" ? { at: o.at.slice(0, 40) } : {}),
    ...(typeof o.by === "string" ? { by: o.by.slice(0, 200) } : {}),
  };
}

/**
 * The ready models in the order OPERATOR's own thinking tries them: the owner's pick first when it is ready, then
 * `order` (OPERATOR's preferred models), then the rest as listed. Empty when nothing is ready.
 */
export function thinkingOrder(setting: Thinking, ready: readonly string[], order: readonly string[]): string[] {
  const rest = [...order.filter((m) => ready.includes(m)), ...ready.filter((m) => !order.includes(m))];
  return setting.model && ready.includes(setting.model) ? [setting.model, ...rest.filter((m) => m !== setting.model)] : rest;
}

/** The model OPERATOR thinks with now, or null when no model is ready. */
export const thinkingModel = (setting: Thinking, ready: readonly string[], order: readonly string[]): string | null =>
  thinkingOrder(setting, ready, order)[0] ?? null;

interface Priced { id: string; provider: string; in: number; out: number }
const weight = (m: Priced) => m.in * 4 + m.out;

/**
 * The model one use runs on inside its cap: `pick` when `fits` says it does, else the cheapest ready model of the same
 * maker that fits, else the cheapest ready model that fits; `fell` names the pick when it didn't fit. Null when nothing fits.
 */
export function capPick(pick: string | null, ready: readonly string[], list: readonly Priced[], fits: (id: string) => boolean): { model: string; fell: string | null } | null {
  const mine = list.find((m) => m.id === pick);
  if (pick && mine && ready.includes(pick) && fits(pick)) return { model: pick, fell: null };
  const ok = list.filter((m) => ready.includes(m.id) && m.id !== pick && fits(m.id)).sort((a, b) => weight(a) - weight(b));
  const same = mine ? ok.find((m) => m.provider === mine.provider) : undefined;
  const got = same ?? ok[0];
  return got ? { model: got.id, fell: pick && mine ? pick : null } : null;
}

/** A typical reply's tokens (a job chat or Ask prompt and answer), for the cost shown beside each model. */
export const TYPICAL_REPLY = { in: 6000, out: 1500 } as const;
/** How much more each effort writes than Balanced. */
const EFFORT_OUT: Readonly<Record<Effort, number>> = { quick: 0.6, balanced: 1, deep: 2.4 };

/** What one typical reply costs on a model at an effort, in cents, worked out in code from the price list. */
export function replyCents(m: { in: number; out: number }, effort: Effort): number {
  return (TYPICAL_REPLY.in * m.in + TYPICAL_REPLY.out * EFFORT_OUT[effort] * m.out) * 100;
}

/** The cost said beside a model: "under 1¢" or "about 3¢", per reply. */
export function centsWords(c: number): string {
  return c < 1 ? "under 1¢" : `about ${Math.round(c)}¢`;
}

/** The short name on the pill: "Claude Sonnet 5.5" says "Sonnet 5.5"; other labels as they are, without "(preview)". */
export function shortLabel(label: string): string {
  return label.replace(/^Claude\s+/, "").replace(/\s*\(preview\)\s*$/, "");
}

/** The line under an answer: which model answered, and why when the pick didn't fit the use's cap. */
export function answeredBy(label: string, effort: Effort, fell: string | null, capCents: number): string {
  const base = `Answered by ${label} · ${effortOf(effort).label}`;
  return fell ? `${base} (${fell} is over the ${capCents}¢ cap here)` : base;
}

/** Why a save is refused, or null: a model on the list whose maker has a working key, and a known effort. */
export function thinkingProblem(model: unknown, effort: unknown, listed: readonly string[], ready: readonly string[]): string | null {
  if (!isEffort(effort)) return "That isn’t one of the choices.";
  if (typeof model !== "string" || !listed.includes(model)) return "That model isn’t on OPERATOR’s list.";
  if (!ready.includes(model)) return "Add a key for that model’s maker on Connections first.";
  return null;
}
