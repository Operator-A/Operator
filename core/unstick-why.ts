// The reasons a stuck job step stores as its `why` (jobs unblock slice 1, decided 2026-12-17), written and read by code.
// No imports, so core/jobmap-rules.ts (which client pages use) can read them; core/unstick-rules.ts decides the cause.

export type Cause =
  | { kind: "reconnect"; id: string; name: string }
  | { kind: "signin"; host: string }
  | { kind: "busy" }
  | { kind: "nostart" };

/** Caps in code: how many times a busy browser waits for the next scheduler round before the step blocks. */
export const UNSTICK_CAPS = { busyWaits: 2, busyWaitMs: 2 * 60_000 } as const;

export const HOST = /^[a-z0-9.-]{1,253}$/;

// ---- The step's `why`, written by code

/** Opens a block reason whose fix code knows. */
export const FIX = "Fix:";
/** Opens a queued step's reason while it waits for a busy browser. */
export const BUSY = "Browser busy:";

const quote = (words: string) => (words.trim() ? ` In its words: ${words.trim()}` : "");

/** The block reason for a cause (busy is a wait, not a block, until its waits run out). */
export function fixWhy(c: Cause, words: string): string {
  switch (c.kind) {
    case "reconnect": return `${FIX} reconnect ${c.id}. ${c.name} is paused or one of its tools is off, so the step couldn't read it.${quote(words)}`;
    case "signin": return `${FIX} signin ${c.host}. The site asked for a password, and there's no working saved sign-in for it.${quote(words)}`;
    case "busy": return `${FIX} busy. The browser was still busy after ${UNSTICK_CAPS.busyWaits} waits.${quote(words)}`;
    case "nostart": return `${FIX} nostart. The browser couldn't start.${quote(words)}`;
  }
}

/** The reason a step waits with, for its next try: "Browser busy: wait 1 of 2." */
export const busyWhy = (n: number) => `${BUSY} wait ${n} of ${UNSTICK_CAPS.busyWaits}. Too many browsers were open; this try starts once one closes.`;
/** How many busy waits a step's reason says it has had (0 for any other reason). */
export function busyWaits(why: string | null | undefined): number {
  const m = /^Browser busy: wait (\d+) of/.exec(why ?? "");
  return m ? Number(m[1]) : 0;
}

export type Fix = { kind: "reconnect"; id: string } | { kind: "signin"; host: string } | { kind: "busy" | "nostart" };
/** Reads a FIX reason back; null for any other reason. */
export function readFix(why: string | null | undefined): { fix: Fix; quote: string | null } | null {
  const w = (why ?? "").trim();
  if (!w.startsWith(FIX)) return null;
  const m = /^Fix: (reconnect|give|signin|busy|nostart)(?: ([a-z0-9._-]{1,253}))?\.\s/.exec(w + " ");
  if (!m) return null;
  const q = /In its words: ([\s\S]*)$/.exec(w);
  const quoteText = q ? q[1].trim() || null : null;
  // "give" was the per-step sign-in pick (dropped 2026-12-18: every step uses a signed-in site); an old reason reads as signin
  const kind = (m[1] === "give" ? "signin" : m[1]) as Fix["kind"];
  if (kind === "reconnect") return m[2] ? { fix: { kind, id: m[2] }, quote: quoteText } : null;
  if (kind === "signin") return m[2] && HOST.test(m[2]) ? { fix: { kind, host: m[2] }, quote: quoteText } : null;
  return { fix: { kind }, quote: quoteText };
}

/** Where the business's own Claude key is pasted (Connections, Claude). */
export const CLAUDE_KEY_HREF = "/connections/ai/claude";
/**
 * Anthropic's own refusal of the saved key (401 authentication_error, "invalid x-api-key"): the key was deleted, disabled or
 * replaced in the Claude Console. Running again can't help; only a new key can.
 */
export const CLAUDE_KEY_REFUSED = /invalid x-api-key|"type"\s*:\s*"authentication_error"/i;
/**
 * A provider refusing for billing, not for the key: OpenAI's 429 with type `insufficient_quota` or a billing code
 * (credit_balance_exhausted, an organization, project or key spend limit, the organization's usage limit), checked against
 * OpenAI's error-codes guide 2026-12-20, which says retrying won't help until credits or limits change. A plain rate limit
 * ("Rate limit reached", slow_down) is not this: it still gets Run again.
 */
export const OUT_OF_CREDITS = /insufficient_quota|credit_balance_exhausted|(?:organization|project|api_key)_spend_limit_exceeded|organization_usage_limit_exceeded|no credits remaining/i;
/** Who refused, from a reason like "OpenAI answered 429: …" (the provider's name as integrations/llm.ts writes it). */
export function billingWho(words: string): string {
  const m = /\b(OpenAI|Anthropic|Runway|xAI|Google)\b answered \d{3}/.exec(words);
  return m ? m[1] : "the provider's";
}
