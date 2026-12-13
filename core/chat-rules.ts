// Avery's chat, the front door (docs/company-mode.md, slice 5). Pure: no database, no network, so
// `npm run check:chat` can test it.
//
// The owner talks to the agent in the company seat (Avery) from any screen. Each message is one logged run
// inside her budget. She reads the company's data with read tools, and can do only two things:
// save a rule the person dictates (in their own words, checked here against what they typed) and file a
// proposal (which does nothing until he says yes). She can't run, send, spend or change an agent.

export const MAX_MESSAGE = 1000;
export const MAX_REPLY = 3000;


/** Tidies what the owner typed: one paragraph break at most, no control characters, at most MAX_MESSAGE. */
export function cleanMessage(raw: unknown): { text: string } | { problem: string } {
  const text = String(raw ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (!text) return { problem: "Write something first." };
  if (text.length > MAX_MESSAGE) return { problem: `Keep it to ${MAX_MESSAGE} characters (this is ${text.length}).` };
  return { text };
}

/** What code adds under her reply, from what it actually saved after the run. */
export function savedLines(reports: { tool: string; ok: boolean; note: string }[]): string[] {
  return reports.filter((r) => r.note && r.note !== "nothing to save" && r.note !== "no proposals")
    .flatMap((r) => r.note.split(" | ").map((n) => n.trim()).filter(Boolean));
}
