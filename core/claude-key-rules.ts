// How a business's agents think (card 162): with its own Claude key, billed by Anthropic, or through its own AI
// Gateway key. OPERATOR sells no Claude of its own (decided 2026-12-15): every model runs on the business's own keys.
// Pure: no database, no network, so scripts/check-claude-key.ts tests it.
import type { ClaudeVia } from "@/core/model-key-rules";

/** What the business has now. */
export interface ClaudeState {
  ownKey: boolean; ownKeyPaused: boolean;
  /** The AI Gateway key is saved and not paused (conductor ticket 1b): Claude runs go through it first. */
  gateway?: boolean;
  /** With both keys saved, which goes first (core/claude-via.ts); read only then. */
  via?: ClaudeVia;
}

/** True when agents can think now: the gateway key, or an own key that works. */
export function claudeReady(s: ClaudeState): boolean {
  if (s.gateway) return true;
  return s.ownKey && !s.ownKeyPaused;
}
