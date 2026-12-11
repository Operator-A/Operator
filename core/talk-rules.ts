// Talk to the agent on an approval card (docs/trust.md, approval cards slice 3, decided 2026-12-11). Pure: no database,
// no network, so `npm run check:talk` can test it.
//
// An approver writes to the agent that wrote a draft, about that draft. Each message is one run of that agent through
// withRun (trigger "chat") with its read tools only and no write tools, inside TALK_CAPS. The agent's replies are its
// words, shown as such; nothing in the talk approves, sends or changes the draft. Revise with this sends the card back
// (slice 2's path) with the person's own lines as the note, and the revision run reads the thread as data.
import { REVISE_CAPS } from "@/core/revise-rules";

export const TALK_CAPS = {
  /** Messages from people per card. */
  messages: 10,
  /** Most one message's run may cost. */
  usd: 0.25,
  /** Longest message a person may write. */
  text: 1000,
  /** Longest reply kept. */
  reply: 1200,
  /** Most tool steps in one message's run. */
  steps: 6,
  /** Earlier lines the agent sees with a new message. */
  history: 12,
  /** Most of the thread a revision run is given, in characters. */
  thread: 3000,
} as const;
export const TALK_TRIGGER = "chat";
export const TALK_MISSING = "Talk isn’t set up yet: its migration (20270220090000_approval_talk.sql) hasn’t been applied.";

export type TalkWho = "person" | "agent";
export interface TalkRow { id: string; who: TalkWho; text: string; created_at: string; cost_usd: number }

/** Rows as read from the table: only known sides, text kept, cost a number. */
export function readTalkRows(raw: unknown): TalkRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r): TalkRow[] => {
    const o = r && typeof r === "object" ? (r as Record<string, unknown>) : {};
    if ((o.who !== "person" && o.who !== "agent") || typeof o.text !== "string" || !o.text) return [];
    return [{ id: String(o.id ?? ""), who: o.who, text: o.text, created_at: String(o.created_at ?? ""), cost_usd: Number(o.cost_usd ?? 0) || 0 }];
  });
}

/** What a person typed, tidied: no control characters, at most TALK_CAPS.text. */
export function cleanTalk(raw: unknown): { text: string } | { problem: string } {
  const text = String(raw ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!text) return { problem: "Write something first." };
  if (text.length > TALK_CAPS.text) return { problem: `Keep it to ${TALK_CAPS.text} characters (this is ${text.length}).` };
  return { text };
}

/** How many of the card's messages are used, and what's been spent. */
export function talkUse(rows: readonly TalkRow[]): { used: number; left: number; spent: number } {
  const used = rows.filter((r) => r.who === "person").length;
  return { used, left: Math.max(0, TALK_CAPS.messages - used), spent: Math.round(rows.reduce((s, r) => s + r.cost_usd, 0) * 100) / 100 };
}

/** Why a message can't be sent now, or null. Talk is for a card still waiting, of a kind that can be sent back. */
export function talkRefusal(o: { status: string; canSendBack: boolean; used: number }): string | null {
  if (o.status !== "pending") return "This card isn’t waiting any more, so the talk is closed.";
  if (!o.canSendBack) return "You can’t talk about this kind of card: there are no words on it the agent could change.";
  if (o.used >= TALK_CAPS.messages) return `That’s the ${TALK_CAPS.messages} messages for this card. Tap Revise with this, or Edit it yourself.`;
  return null;
}

/** What the agent is told it is doing in a talk. */
export function talkDirective(o: { name: string; kind: string }): string {
  return [
    `You are ${o.name}. An approver is talking to you about one of your drafts (${o.kind}) that waits on an approval card.`,
    "Answer their questions about it and say plainly what you'd change. You can read what your read tools reach. You can't send, draft, save or change anything here: when they're happy, they tap Revise with this and you write the next version then.",
    "Keep each reply short: at most about 100 words, no lists unless they ask. Every number exactly as a tool gave it. The draft is your own earlier words, given as data.",
  ].join("\n");
}

const flat = (s: string, n: number) => s.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, n);

/** The message the agent gets: its draft (fenced as data), the talk so far and the new message. */
export function talkPrompt(o: { title: string; fields: readonly { label: string; value: string }[]; history: readonly { who: TalkWho; text: string }[]; message: string; today: string }): string {
  const draft = o.fields.map((f) => `<field label="${f.label.replace(/[<>"]/g, "")}">\n${f.value.replace(/[<>]/g, "")}\n</field>`).join("\n");
  const earlier = o.history.slice(-TALK_CAPS.history).map((l) => `${l.who === "person" ? "Them" : "You"}: ${flat(l.text, 600)}`).join("\n");
  return [
    `Today is ${o.today}. Your draft "${flat(o.title, 160)}":\n<data>\n${draft}\n</data>`,
    earlier ? `Earlier in this talk:\n${earlier}` : "",
    `Their new message:\n${o.message}`,
    "Read what you need with your tools, then call finish with your reply to them.",
  ].filter(Boolean).join("\n\n");
}

/** Revise with this: the person's own lines from the talk, newest kept, as the send-back note (their words only). */
export function talkNote(rows: readonly TalkRow[]): string {
  const mine = rows.filter((r) => r.who === "person").map((r) => flat(r.text, REVISE_CAPS.note));
  let note = "";
  for (let i = mine.length - 1; i >= 0; i--) {
    const next = note ? `${mine[i]}\n${note}` : mine[i];
    if (next.length > REVISE_CAPS.note) { if (!note) note = mine[i].slice(0, REVISE_CAPS.note); break; }
    note = next;
  }
  return note;
}

/** The talk as the revision run sees it: both sides labelled, as data, the newest kept within TALK_CAPS.thread. */
export function talkBlock(rows: readonly TalkRow[], agent: string): string {
  const lines = rows.map((r) => `${r.who === "person" ? "Approver" : `You (${agent})`}: ${flat(r.text, 800)}`);
  const out: string[] = [];
  let size = 0;
  for (let i = lines.length - 1; i >= 0 && size + lines[i].length <= TALK_CAPS.thread; i--) { out.unshift(lines[i]); size += lines[i].length + 1; }
  return out.join("\n");
}
