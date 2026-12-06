// Your AI (docs/setup.md, tools-first onboarding slice 2, decided 2026-12-06): how a member adds OPERATOR's own MCP server
// to Claude or ChatGPT, click by click, and which app a connection is. Shown on setup's Your AI step and on Settings >
// Connected apps. Pure, so `npm run check:setup` tests it. Connecting changes nothing until the member taps Allow on
// OPERATOR's own sign-in page (docs/operator-mcp.md); the address is not a secret.
// No imports: the Your AI step's client component reads it too (the page works out the address from MCP_PATH).

export const AI_APPS = ["claude", "chatgpt"] as const;
export type AiApp = (typeof AI_APPS)[number];
export const AI_NAMES: Record<AiApp, string> = { claude: "Claude", chatgpt: "ChatGPT" };

/** The steps for one app, naming the business so the founder checks the sign-in page names it too. */
export function aiSteps(app: AiApp, business: string): string[] {
  const biz = business.trim() || "your business";
  if (app === "claude") return [
    "In Claude, open Settings, then Connectors, and tap Add custom connector.",
    "Name it OPERATOR and paste the address below. Tap Add.",
    "Tap Connect next to OPERATOR. OPERATOR’s sign-in page opens.",
    `Check it names ${biz} and tap Allow.`,
  ];
  // ChatGPT's Plugins, checked 2026-12-06 (help.openai.com article 12584461): no Developer mode needed any more
  return [
    "In ChatGPT on the web, open Plugins, tap the plus button, then Add custom MCP server.",
    "Name it OPERATOR. Under Connection, paste the address below and pick OAuth for authentication.",
    "Tick I understand and want to continue, then tap Create as a plugin.",
    `OPERATOR’s sign-in page opens. Check it names ${biz} and tap Allow.`,
  ];
}

/** What a member should know before they start, or null. */
export const aiNote = (app: AiApp): string | null =>
  app === "chatgpt" ? "Needs ChatGPT Business, Enterprise or Edu, on the web. On Pro, ChatGPT only reads." : null;

/** Which app a connection is, from the name the app registered with (its own words, never trusted for more). */
export function aiWho(client: string | null | undefined): string | null {
  if (!client) return null;
  if (/chatgpt|openai/i.test(client)) return AI_NAMES.chatgpt;
  if (/claude|anthropic/i.test(client)) return AI_NAMES.claude;
  return "your AI";
}
