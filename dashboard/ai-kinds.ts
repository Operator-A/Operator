// Connections › AI models (connections at a glance slice 5, decided 2026-12-05): the four tiles under the grid and
// the page each opens. Pure, so check:conn-glance can read it.
export const AI_KINDS = [
  { kind: "claude", name: "Claude", line: "How every agent thinks: your own key, or OPERATOR’s Claude on credits.", maker: "claude" },
  { kind: "gateway", name: "AI Gateway", line: "One Vercel key for pictures and other makers’ models, at each maker’s price.", maker: "gateway" },
  { kind: "models", name: "Other models", line: "Your own key for another AI provider, billed by that provider.", maker: null },
  { kind: "events", name: "Live events", line: "A service tells OPERATOR the moment something happens, so a chain starts in seconds.", maker: null },
] as const;
export type AiKind = (typeof AI_KINDS)[number]["kind"];
export const isAiKind = (k: string): k is AiKind => AI_KINDS.some((a) => a.kind === k);
export const aiHref = (k: AiKind) => `/connections/ai/${k}`;
