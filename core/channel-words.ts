// Channels (docs/channels.md): the limits and the words Settings › Channels shows. Pure and free of Node modules, so
// the page's client component can import it; core/channel-rules.ts re-exports all of it.

export const CHANNEL_KINDS = ["telegram"] as const;
export type ChannelKind = (typeof CHANNEL_KINDS)[number];

/** Limits in code (decision 6 of the spec): one message per member per scheduler round (15 minutes), 20 a day. */
export const CHANNEL_CAPS = {
  /** Messages a member gets in 24 hours; past it, cards wait in the Inbox. */
  perDay: 20,
  /** The least time between two messages to one member: a scheduler round, less a minute for its own jitter. */
  gapMinutes: 14,
  /** How long a link code works, once. */
  codeMinutes: 10,
  /** Link codes a member may make in an hour. */
  codesPerHour: 5,
  /** An agent's words on one card, all fields together. */
  agentText: 1000,
  /** A card older than this when first seen is not sent (it is in the Inbox already). */
  lookbackHours: 24,
  /** Cards named one by one in a bundled message; the rest are counted. */
  bundleList: 6,
  /** Telegram's own limit on a message's text. */
  messageMax: 4096,
} as const;

export const WANT_KEYS = ["approve", "answer", "fix", "brief"] as const;
export type WantKey = (typeof WANT_KEYS)[number];
export type Wants = Record<WantKey, boolean>;
/** Where a new link starts: cards and questions on, alerts and the brief off (decision 9: optional, off by default). */
export const DEFAULT_WANTS: Wants = { approve: true, answer: true, fix: false, brief: false };
/** What each switch says on Settings › Channels. Fix-now alerts and the brief come in slice 3. */
export const WANT_WORDS: Record<WantKey, { name: string; line: string; later?: true }> = {
  approve: { name: "Cards to approve", line: "Every new Approve card, with its words." },
  answer: { name: "Questions from agents", line: "Answer cards, with their options." },
  fix: { name: "Fix-now alerts", line: "When something breaks, from the Ops check. Email still comes too.", later: true },
  brief: { name: "Morning brief", line: "A copy of the brief. Email still comes too.", later: true },
};

/** Quiet hours start at 9 PM and end at 8 AM (decision 6). */
export const DEFAULT_QUIET = { from: 21, to: 8 } as const;
export const isHour = (h: unknown): h is number => Number.isInteger(h) && (h as number) >= 0 && (h as number) <= 23;

/** "9:00 PM" for 21. */
export const hourWords = (h: number) => `${h % 12 === 0 ? 12 : h % 12}:00 ${h < 12 ? "AM" : "PM"}`;
