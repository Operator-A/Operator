// Send back for a revision, and the lesson on the card (docs/trust.md, approval cards slice 2, decided 2026-12-11). Pure:
// no I/O. An approver sends a draft back with a note; one `revise` run of the same agent rewrites only the words the
// card lets a person edit (core/edit-rules.ts EDITABLE), so who it goes to, the list, the target and amounts can't change.
// The new card shows "Revision n of 3" and What changed, a word diff worked out here. A send-back's run and an edit's
// `learn` run may each suggest one lesson, saved waiting for a person's Keep.
import { EDITABLE, cardFields, editableFields, type FieldChange } from "@/core/edit-rules";
import { ANNOTATE } from "@/core/gateway/policy";
import { LESSON_CAPS, holdsPointer, type LessonItem } from "@/core/learning-rules";
import { scrubSecrets } from "@/core/mcp-rules";

/** Caps in code (decision 4): 3 revisions per draft, 20 revise runs a day per business, $0.50 a revision, $0.05 a learn run. */
export const REVISE_CAPS = { revisions: 3, perDay: 20, usd: 0.5, note: 500, learnUsd: 0.05, outMax: 3000, learnOutMax: 300, was: 2000, diffWords: 800 } as const;
export const REVISE_TRIGGER = "revise";
export const LEARN_TRIGGER = "learn";
export const REVISE_JOB = "revise" as const;
export const LEARN_JOB = "learn" as const;

/** The approver's note, tidied; null when empty or too long. */
export function cleanNote(s: unknown): string | null {
  const t = String(s ?? "").replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return t && t.length <= REVISE_CAPS.note ? t : null;
}

/** Why this card can't be sent back for a revision, or null when it can. */
export function sendBackRefusal(tool: string, args: Record<string, unknown> | null | undefined, revision: number, sentToday: number): string | null {
  // a bookkeeping change belongs to its receipt row: edit its memo instead
  if (tool === ANNOTATE) return "A bookkeeping change can’t be sent back. Edit its memo yourself, or say Not this.";
  if (!EDITABLE[tool] || !editableFields(tool, args).length) return "This kind of card has no words to revise. Approve it, or say Not this.";
  if (revision >= REVISE_CAPS.revisions) return `This is revision ${revision} of ${REVISE_CAPS.revisions}, the last one. Edit it yourself, approve it, or say Not this.`;
  if (sentToday >= REVISE_CAPS.perDay) return `${REVISE_CAPS.perDay} drafts were already sent back today. Edit it yourself, or try again tomorrow.`;
  return null;
}

/** Where a revision stands on its card, kept in the card's preview so the page reads nothing new. */
export interface RevMark { n: number; note: string }
/** The fields as they were before a revision, by key, for What changed. */
export type Was = Record<string, { label: string; before: string }>;

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** What the revise run is told: its own draft (data, its words), the approver's note and earlier notes on this draft. */
export function reviseMessages(o: { agent: string; title: string; kind: string; fields: readonly { key: string; label: string; value: string }[]; note: string; earlier: readonly string[]; locked: string; talk?: string }): { system: string; user: string } {
  const system = [
    `You are ${o.agent}. An approver sent one of your drafts (${o.kind}) back with a note. Rewrite it so it does what the note asks.`,
    `Change only the fields listed. ${o.locked} Don't add links, email addresses or phone numbers, and don't state facts the draft didn't already have.`,
    `Reply with JSON only, no other text: {"fields": {"<key>": "<the new words>", ...}, "lesson": "<one short rule for your next drafts, under ${LESSON_CAPS.text} characters, drawn from the note; or empty>"}.`,
    "Leave a field out to keep it as it was. The draft below is your own earlier words, given as data.",
  ].join("\n");
  const draft = o.fields.map((f) => `<field key="${f.key}" label="${f.label}">\n${f.value.replace(/[<>]/g, "")}\n</field>`).join("\n");
  const notes = o.earlier.length ? `\nEarlier notes on this draft, oldest first:\n${o.earlier.map((n) => `- ${n}`).join("\n")}\n` : "";
  // the talk on the card (slice 3), both sides labelled; given as data, the approver's note below is what to do
  const talk = o.talk ? `\nYour talk with the approver about this draft, oldest first (data):\n<data>\n${o.talk.replace(/[<>]/g, "")}\n</data>\n` : "";
  const user = `Draft: ${o.title}\n<data>\n${draft}\n</data>\n${notes}${talk}\nThe approver's note now:\n${o.note}`;
  return { system, user };
}

/** The JSON object in a model's reply, or null. */
function jsonIn(text: string): Record<string, unknown> | null {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { const v = JSON.parse(text.slice(a, b + 1)); return v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null; } catch { return null; }
}

/** A lesson the model wrote, checked like an agent's own: short, no address, phone number, link or secret. */
export function cleanCardLesson(raw: unknown): string | null {
  const t = String(raw ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
  if (!t || t.length > LESSON_CAPS.text) return null;
  if (scrubSecrets(t) !== t || holdsPointer(t)) return null;
  return t;
}

/** The revise run's reply: only listed keys with text, and its lesson. */
export function readRevision(text: string, keys: readonly string[]): { edits: Record<string, string>; lesson: string | null } | { problem: string } {
  const o = jsonIn(text);
  if (!o) return { problem: "the reply wasn’t the JSON asked for" };
  const f = o.fields && typeof o.fields === "object" && !Array.isArray(o.fields) ? (o.fields as Record<string, unknown>) : {};
  const edits: Record<string, string> = {};
  for (const k of keys) if (typeof f[k] === "string" && (f[k] as string).trim()) edits[k] = f[k] as string;
  if (!Object.keys(edits).length) return { problem: "it changed none of the words" };
  return { edits, lesson: cleanCardLesson(o.lesson) };
}

/** What the learn run after an edit is told: what the approver changed, as before and after. */
export function learnMessages(o: { agent: string; title: string; changes: readonly FieldChange[] }): { system: string; user: string } {
  const system = [
    `You are ${o.agent}. An approver edited one of your drafts before approving it. Say in one short rule what to do differently in your next drafts.`,
    `Reply with JSON only: {"lesson": "<the rule, under ${LESSON_CAPS.text} characters; or empty if the edit teaches nothing general>"}. No links, email addresses or phone numbers.`,
  ].join("\n");
  const user = `Draft: ${o.title}\n<data>\n${o.changes.map((c) => `${c.label}, before:\n${cut(c.before, 1200)}\n${c.label}, after the approver's edit:\n${cut(c.after, 1200)}`).join("\n\n")}\n</data>`;
  return { system, user };
}

export function readLearn(text: string): string | null {
  const o = jsonIn(text);
  return o ? cleanCardLesson(o.lesson) : null;
}

/** The evidence a card lesson rests on, in code's words (agent_memory.evidence items). */
export function cardLessonItem(o: { kind: "edited" | "sent_back"; title: string; line: string; approvalId: string; at: string }): LessonItem {
  const t = cut(o.title.replace(/\s+/g, " ").trim() || "a draft", 80);
  const l = cut(o.line.replace(/\s+/g, " ").trim(), 160);
  return o.kind === "sent_back"
    ? { kind: "sent_back", text: `Sent back by the approver for a revision · ${t} · “${l}”`, at: o.at, ref: { approval: o.approvalId } }
    : { kind: "edited", text: `Draft approved after the approver edited it · ${t} · ${l}`, at: o.at, ref: { approval: o.approvalId } };
}

/** The fields before a revision, for What changed, cut. */
export function wasOf(fields: readonly { key: string; label: string; value: string }[]): Was {
  return Object.fromEntries(fields.map((f) => [f.key, { label: f.label, before: cut(f.value, REVISE_CAPS.was) }]));
}

export type Seg = { op: "same" | "add" | "del"; t: string };
/**
 * A word diff (longest common run of words), merged into runs. Past REVISE_CAPS.diffWords words on either side it shows the
 * old words struck and the new words added, whole.
 */
export function wordDiff(a: string, b: string): Seg[] {
  const A = a.split(/(\s+)/).filter(Boolean), B = b.split(/(\s+)/).filter(Boolean);
  if (a === b) return a ? [{ op: "same", t: a }] : [];
  if (A.length > REVISE_CAPS.diffWords * 2 || B.length > REVISE_CAPS.diffWords * 2) return [...(a ? [{ op: "del" as const, t: a }] : []), ...(b ? [{ op: "add" as const, t: b }] : [])];
  const L = Array.from({ length: A.length + 1 }, () => new Array<number>(B.length + 1).fill(0));
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: Seg[] = [];
  const push = (op: Seg["op"], t: string) => { const last = out[out.length - 1]; if (last && last.op === op) last.t += t; else out.push({ op, t }); };
  let i = 0, j = 0;
  while (i < A.length && j < B.length) {
    if (A[i] === B[j]) { push("same", A[i]); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) push("del", A[i++]);
    else push("add", B[j++]);
  }
  while (i < A.length) push("del", A[i++]);
  while (j < B.length) push("add", B[j++]);
  return out;
}

/** A card's revision bits, read from its preview: the mark, What changed per field, and a lesson waiting on the card. */
export interface CardRevision { n: number; of: number; note: string; changed: { label: string; segs: Seg[] }[]; lesson: { id: string; text: string } | null }
export function cardRevision(preview: Record<string, unknown> | null | undefined, now: Record<string, string>): CardRevision | null {
  const p = preview ?? {};
  const rev = p._rev as { n?: unknown; note?: unknown } | undefined;
  const lesson = p._lesson as { id?: unknown; text?: unknown } | undefined;
  const l = lesson && typeof lesson.id === "string" && /^[0-9a-f-]{36}$/i.test(lesson.id) && typeof lesson.text === "string" ? { id: lesson.id, text: lesson.text } : null;
  const n = Number(rev?.n);
  if (!rev || !Number.isInteger(n) || n < 2 || n > REVISE_CAPS.revisions) return l ? { n: 1, of: REVISE_CAPS.revisions, note: "", changed: [], lesson: l } : null;
  const was = (p._was && typeof p._was === "object" ? p._was : {}) as Record<string, { label?: unknown; before?: unknown }>;
  const changed = Object.entries(was).flatMap(([k, w]) => {
    if (typeof w?.before !== "string" || typeof now[k] !== "string") return [];
    const segs = wordDiff(w.before, now[k]);
    return segs.some((s) => s.op !== "same") ? [{ label: String(w.label ?? k), segs }] : [];
  });
  return { n, of: REVISE_CAPS.revisions, note: typeof rev.note === "string" ? rev.note : "", changed, lesson: l };
}

/** The changed fields in words, for a run's summary. */
export const changedLabels = (changes: readonly FieldChange[]) => changes.map((c) => c.label.toLowerCase().replace(/ \(.*\)$/, "")).join(", ");

/** What a card offers beyond Edit, worked out on the server from its preview: Send back, and its revision bits. */
export function cardExtras(tool: string, preview: Record<string, unknown> | null | undefined): { sendBack: boolean; rev: CardRevision | null } {
  const f = cardFields(tool, preview);
  const rev = cardRevision(preview, Object.fromEntries((f?.fields ?? []).map((x) => [x.key, x.value])));
  return { sendBack: !!f && tool !== ANNOTATE && (rev?.n ?? 1) < REVISE_CAPS.revisions, rev };
}

/** Rough tokens in a text, on the high side (about 3 characters a token), so the cap is never under-counted. */
export const tokensIn = (text: string) => Math.ceil(text.length / 3);

/**
 * How many tokens the answer may use so input plus output stays under the cap, at most `outMax`; 0 when the
 * input alone would reach it. Prices are $ per token (integrations/models.ts).
 */
export function maxOutFor(price: { in: number; out: number }, inTokens: number, maxUsd: number, outMax: number): number {
  const left = maxUsd - inTokens * price.in;
  if (left <= 0 || price.out <= 0) return 0;
  return Math.max(0, Math.min(outMax, Math.floor(left / price.out)));
}
