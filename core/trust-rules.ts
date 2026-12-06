// Levels per agent and per write tool (docs/trust.md). The owner sets them (decided 2026-12-05): Off (the agent
// doesn't hold the tool), Ask me (Draft: an approval card every time) or Allow (Act with undo: the action waits the
// undo window, then applies by itself unless someone cancels it; with a 0-minute window it applies on the next
// round). An older Act row reads as Allow. Pure: no database and no clock, so `npm run check:trust` tests it.
//
// Hard rules (CLAUDE.md): a new write tool starts at Ask me; only an owner moves a level, by hand or by accepting
// OPERATOR's suggestion after 28 of its last 30 approvals went through unedited; a cap breach or breaker trip
// pauses it back to Ask me. Every refusal and cap in code (the safety floor) holds at every level.

export const LEVELS = ["draft", "act_undo", "act"] as const;
export type Level = (typeof LEVELS)[number];
export const isLevel = (v: unknown): v is Level => (LEVELS as readonly unknown[]).includes(v);

/** The record a promotion needs: NEEDED clean outcomes in the last WINDOW, after the level last changed. */
export const TRUST = { window: 30, needed: 28, cooldown: 10 } as const;

/** Why an approver rejected an approval, or cancelled a scheduled action. Wrong and policy hold back the suggestion to Allow. */
export const REJECT_KINDS = ["wrong", "policy", "not_now", "other"] as const;
export type RejectKind = (typeof REJECT_KINDS)[number];
export const isRejectKind = (v: unknown): v is RejectKind => (REJECT_KINDS as readonly unknown[]).includes(v);
export const REJECT_WORDS: Record<RejectKind, string> = {
  wrong: "It got this wrong",
  policy: "Against the rules",
  not_now: "Not now",
  other: "Something else",
};
/** A rejection or cancel of this kind holds back OPERATOR's suggestion; it never moves the level (the owner does). */
export const holdsBack = (k: RejectKind | null | undefined) => k === "wrong" || k === "policy";

/**
 * One decided item since the level last changed, newest first. At Draft: an approval approved (clean
 * unless edited) or rejected. At Act with undo: a scheduled action that ran (clean) or was cancelled.
 * Expired and sent-back items don't count either way.
 */
export interface Outcome { clean: boolean; kind: RejectKind | null }

export const nextLevel = (l: Level): Level | null => (l === "draft" ? "act_undo" : l === "act_undo" ? "act" : null);

/** The level an action runs at: what the owner set, Draft (Ask me) without a row. */
export const effectiveLevel = (stored: Level | null | undefined): Level => (isLevel(stored) ? stored : "draft");

/** How the owner says it (decided 2026-12-05): Off, Ask me or Allow. */
export const USES = ["off", "ask", "allow"] as const;
export type OwnerUse = (typeof USES)[number];
export const isOwnerUse = (v: unknown): v is OwnerUse => (USES as readonly unknown[]).includes(v);
export const USE_WORDS: Record<OwnerUse, string> = { off: "Off", ask: "Ask me", allow: "Allow" };
/** The level a held write tool is at, in the owner's words: Draft is Ask me, either act level is Allow. */
export const pickOfLevel = (l: Level): Exclude<OwnerUse, "off"> => (l === "draft" ? "ask" : "allow");
/** The level to store for the owner's pick. Allow keeps an older Act row as it is; otherwise it is Act with undo. */
export const levelFor = (use: Exclude<OwnerUse, "off">, now: Level): Level => (use === "ask" ? "draft" : now === "draft" ? "act_undo" : now);
/** Where it runs once proposed: an Allow with a 0-minute undo window applies on the next round, like Act. */
export const runLevel = (l: Level, undoMinutes: number): Level => (l === "act_undo" && undoMinutes <= 0 ? "act" : l);

export type Standing =
  | { kind: "owner" }
  | { kind: "top" }
  | { kind: "offer"; to: Level; clean: number }
  | { kind: "progress"; clean: number; decided: number; blocked: boolean };

/**
 * Whether OPERATOR suggests the next level. A suggestion needs WINDOW decided outcomes since the level last
 * changed, at least NEEDED of the last WINDOW clean, and none of them a wrong or policy rejection. After a
 * "Not yet", it waits for COOLDOWN more outcomes. For a kind OPERATOR never suggests (`suggests` false: first
 * emails, stock, shipping, discounts, refunds), only the owner moves it.
 */
export function standing(o: { level: Level; suggests: boolean; outcomes: readonly Outcome[]; sinceDecline?: number | null }): Standing {
  if (!o.suggests) return { kind: "owner" };
  const to = nextLevel(o.level);
  if (!to) return { kind: "top" };
  const last = o.outcomes.slice(0, TRUST.window);
  const clean = last.filter((x) => x.clean).length;
  const blocked = last.some((x) => holdsBack(x.kind));
  const cooling = o.sinceDecline != null && o.sinceDecline < TRUST.cooldown;
  if (last.length >= TRUST.window && clean >= TRUST.needed && !blocked && !cooling) return { kind: "offer", to, clean };
  return { kind: "progress", clean, decided: last.length, blocked };
}

/** When a scheduled action may apply: the undo window after it was proposed. */
export const executeAfter = (proposedAt: number, undoMinutes: number) => new Date(proposedAt + Math.max(1, Math.round(undoMinutes)) * 60_000).toISOString();
export const isDue = (executeAfterIso: string | null, now: number) => !!executeAfterIso && Date.parse(executeAfterIso) <= now;

export const LEVEL_WORDS: Record<Level, string> = { draft: "Ask me", act_undo: "Allow, with undo", act: "Allow" };
export const LEVEL_ABOUT: Record<Level, string> = {
  draft: "Every one waits for your approval.",
  act_undo: "Runs by itself after the undo window unless you cancel it.",
  act: "Runs by itself on the next round, logged.",
};

/** The suggestion card's question, in plain words. */
export function offerWords(o: { agent: string; what: string; clean: number; to: Level; undoMinutes: number }): string {
  const record = `${o.clean} of the last ${TRUST.window} approved unedited`;
  return o.to === "act_undo"
    ? `${o.agent}’s ${o.what}: ${record}. Switch to Allow, so these run by themselves after a ${o.undoMinutes}-minute undo window?`
    : `${o.agent}’s ${o.what}: ${o.clean} of the last ${TRUST.window} ran without a cancel. Let these run by themselves right away, without the undo window?`;
}

/** One line on the agent's page: its level and how far it is from the next. */
export function standingWords(level: Level, s: Standing): string {
  switch (s.kind) {
    case "owner": return `${LEVEL_ABOUT[level]} OPERATOR doesn’t suggest Allow for this kind; you can set it on Connections.`;
    case "top": return LEVEL_ABOUT.act;
    case "offer": return `${LEVEL_ABOUT[level]} OPERATOR suggests Allow: see Approvals.`;
    case "progress": return `${LEVEL_ABOUT[level]} ${s.clean} of ${TRUST.window} clean so far${s.blocked ? " (a recent “wrong” or “against the rules” holds it back)" : ""}.`;
  }
}
