// Run briefs (docs/run-briefs.md, run summaries slice 1): what a run hands back in fixed parts, so the run page shows at a
// glance what happened, what it found, what's missing and what comes next, instead of one paragraph. The parts are a
// model's words and data: they never pick a recipient, URL, product or category, never change a cap or a level, and are
// never an approval. Code adds its own notes (cards queued, reports delivered) as chips. An older run that has only a
// paragraph is laid out by code (briefFromText), with no model. Pure: no database, no network, so `npm run check:run-brief`
// can test it.

/** Caps in code: what each part may hold. */
export const BRIEF_CAPS = { line: 140, found: 5, foundChars: 160, missing: 3, missingChars: 160, next: 3, nextChars: 140, writeUp: 3000, chips: 6, chipChars: 120 } as const;

export type NextFor = "you" | "agent";
export interface NextStep { text: string; for: NextFor }
export interface Brief {
  /** One sentence: what happened. */
  line: string;
  found: string[];
  missing: string[];
  next: NextStep[];
  /** Anything longer (a draft, an outline), folded on the run page. */
  writeUp: string;
  /** Code's own notes about the run (never the model's words). */
  chips: string[];
}

const flat = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
/** Cut at a word where it can, with an ellipsis when it was cut. */
export function cut(s: string, max: number): string {
  if (s.length <= max) return s;
  const head = s.slice(0, max - 1);
  const sp = head.lastIndexOf(" ");
  return `${(sp > max * 0.6 ? head.slice(0, sp) : head).replace(/[\s,;:.]+$/, "")}…`;
}
const lines = (v: unknown, n: number, chars: number) =>
  (Array.isArray(v) ? v : []).map((x) => cut(flat(x).replace(/^[-•*]\s*/, ""), chars)).filter(Boolean).slice(0, n);

/** The finish fields a run sends, checked and cut to the caps; null when it sent no one line. */
export function cleanBrief(raw: unknown, chips: readonly string[] = []): Brief | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const line = cut(flat(r.line), BRIEF_CAPS.line);
  if (!line) return null;
  const next = (Array.isArray(r.next) ? r.next : []).flatMap((x): NextStep[] => {
    const o = (x && typeof x === "object" ? x : { text: x }) as Record<string, unknown>;
    const text = cut(flat(o.text).replace(/^[-•*]\s*/, ""), BRIEF_CAPS.nextChars);
    return text ? [{ text, for: o.for === "agent" ? "agent" : "you" }] : [];
  }).slice(0, BRIEF_CAPS.next);
  return {
    line,
    found: lines(r.found, BRIEF_CAPS.found, BRIEF_CAPS.foundChars),
    missing: lines(r.missing, BRIEF_CAPS.missing, BRIEF_CAPS.missingChars),
    next,
    writeUp: String(r.write_up ?? r.writeUp ?? "").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, BRIEF_CAPS.writeUp),
    chips: cleanChips(chips),
  };
}

const cleanChips = (c: readonly unknown[]) => c.map((x) => cut(flat(x), BRIEF_CAPS.chipChars)).filter(Boolean).slice(0, BRIEF_CAPS.chips);

/** A saved brief read back from the database, or null when the row has none (or it isn't one). */
export function readBrief(v: unknown): Brief | null {
  if (!v || typeof v !== "object") return null;
  const b = v as Record<string, unknown>;
  const got = cleanBrief({ line: b.line, found: b.found, missing: b.missing, next: b.next, write_up: b.writeUp }, Array.isArray(b.chips) ? b.chips : []);
  return got;
}

/** The plain text a brief stands for, written by code: what the summary column, search and reports keep. */
const part = (head: string, xs: readonly string[]) => (xs.length ? `${head}: ${xs.map((x) => x.replace(/[.\s]+$/, "")).join("; ")}.` : "");
const nextPart = (next: readonly NextStep[]) => (next.length ? `Next: ${next.map((n) => `${n.for === "agent" ? "(next run) " : ""}${n.text.replace(/[.\s]+$/, "")}`).join("; ")}.` : "");

/**
 * Everything in a brief but its one line, laid out by code: what a Claude session handed back beside its own result
 * (finish_run), so a job's next step reads the found lines, next steps and write-up too, not only the paragraph.
 */
export function briefRest(b: Brief): string {
  return [part("Found", b.found), part("Missing", b.missing), nextPart(b.next), b.writeUp].filter(Boolean).join("\n\n").trim();
}

export function briefText(b: Brief): string {
  return [
    /[.!?…]$/.test(b.line) ? b.line : `${b.line}.`,
    part("Found", b.found),
    part("Missing", b.missing),
    nextPart(b.next),
    b.writeUp ? `\n\n${b.writeUp}` : "",
  ].filter(Boolean).join(" ").replace(/ \n\n/g, "\n\n").trim();
}

/**
 * The brief laid out by code for a report (Notion, the owner's email): the one line, then Found, Missing and Next steps
 * as "- " lines under their heads, then the write-up. Chips stay off it: a report carries its own numbers.
 */
export function briefReport(b: Brief): string {
  const block = (head: string, xs: string[]) => (xs.length ? `${head}\n${xs.map((x) => `- ${x}`).join("\n")}` : "");
  return [
    b.line,
    block("Found", b.found),
    block("Missing", b.missing),
    block("Next steps", b.next.map((n) => `${n.for === "agent" ? "(next run) " : ""}${n.text}`)),
    b.writeUp,
  ].filter(Boolean).join("\n\n");
}

/**
 * A report's text in blocks for a page (Notion): a paragraph of "- " lines is a list, and one short line over such a list
 * is its heading (briefReport's Found, Missing, Next steps); anything else stays a paragraph. Any text works.
 */
export type ReportPart = { kind: "head" | "item" | "text"; text: string };
/** A page takes 100 blocks (numbers use up to 12) and 2,000 characters in each. A job step's result may be 8,000 characters
 *  (decided 2026-12-31), so a long paragraph is split, and lines past the last block are counted, never dropped silently. */
const PAGE_PARTS = 85, PART_CHARS = 1900;
export function reportParts(text: string, max = PAGE_PARTS): ReportPart[] {
  const out: ReportPart[] = [];
  for (const para of text.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean)) {
    const ls = para.split("\n").map((l) => l.trim()).filter(Boolean);
    const items = (xs: string[]) => xs.every((l) => /^[-•*]\s+/.test(l));
    if (items(ls)) out.push(...ls.map((l) => ({ kind: "item" as const, text: l.replace(/^[-•*]\s+/, "") })));
    else if (ls.length > 1 && ls[0].length <= 40 && items(ls.slice(1))) out.push({ kind: "head", text: ls[0] }, ...ls.slice(1).map((l) => ({ kind: "item" as const, text: l.replace(/^[-•*]\s+/, "") })));
    else for (let i = 0; i < para.length; i += PART_CHARS) out.push({ kind: "text", text: para.slice(i, i + PART_CHARS) });
  }
  if (out.length <= max) return out;
  return [...out.slice(0, max - 1), { kind: "text", text: `${out.length - max + 1} more lines didn't fit on this page. The whole result is on the job run in OPERATOR.` }];
}

/**
 * The one line every list shows for a run (Activity, department feed, desk, project cards, Ask page): the saved brief's
 * line, else an older summary laid out by code; a failed run shows its error's first sentence. Cut to `max`.
 */
export function runLine(r: { brief?: unknown; summary?: string | null; error?: string | null; status?: string }, max: number = BRIEF_CAPS.line): string {
  if (r.status === "failed" && r.error) return cut(sentences(stripTag(r.error).text)[0] ?? "", max);
  const line = readBrief(r.brief)?.line || briefFromText(r.summary).line;
  return line ? cut(line, max) : "";
}

/**
 * The brief as OPERATOR's MCP get_run returns it (docs/operator-mcp.md): the parts by name, the agent's words; an older
 * run's is laid out by code and says so. Chips are code's notes.
 */
export function briefForMcp(saved: unknown, summary: string | null | undefined) {
  const b = briefOf(saved, summary);
  if (!b.line) return null;
  return { line: b.line, found: b.found, missing: b.missing, next: b.next.map((n) => ({ text: n.text, for: n.for })), write_up: b.writeUp || null, code_notes: b.chips, laid_out_by_code: b.laidOut };
}

/** The runner's old tag at the start of a summary ("[runner, spec v5]") and the version it names. */
const TAG = /^\s*\[runner, spec v(\d+)\]\s*/;
/** The label code puts on a Claude session's words ("[Claude, written by the session]", "[Claude]"): kept in the summary, not shown in a line. */
export const SESSION_TAG = "[Claude, written by the session]";
const CLAUDE_TAG = /^\s*\[Claude(?:, written by the session)?\]\s*/;
export function stripTag(text: string): { text: string; version: number | null } {
  const m = TAG.exec(text);
  if (m) return { text: text.slice(m[0].length), version: Number(m[1]) };
  const c = CLAUDE_TAG.exec(text);
  return { text: c ? text.slice(c[0].length) : text, version: null };
}

/**
 * Code's notes the runner and withRun glued onto a summary, in parentheses at the end (cards queued, reports delivered,
 * numbers left out, tools not offered). Only these known shapes become chips; a parenthesis the model wrote stays text.
 */
const NOTE = /\s*\((\d+ proposals? (?:queued|staged)[^()]*|\d+ reports? delivered[^()]*|reports not sent:[^()]*|\d+ numbers? left out[^()]*|not offered this run:[^()]*|Playbook not updated:[^()]*)\)\s*$/;
export function splitNotes(text: string): { text: string; chips: string[] } {
  let t = text.trimEnd();
  const chips: string[] = [];
  for (let m = NOTE.exec(t); m; m = NOTE.exec(t)) { chips.unshift(m[1].trim()); t = t.slice(0, m.index).trimEnd(); }
  return { text: t, chips };
}

/** Sentences, kept whole: splits after . ! or ? followed by a space and a capital, a digit or a quote. */
export function sentences(text: string): string[] {
  return text.replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/).map((s) => s.trim()).filter(Boolean);
}

/** A label the model put at the start of a sentence ("Missing: …", "Offer (proposal only, not created): …"). */
const LABEL = /^([A-Z][A-Za-z' -]{1,30}?)(?:\s*\([^)]{0,60}\))?:\s+/;
const MISSING = /^(missing|blocked|not (?:found|available)|gaps?)$/i;
const NEXT = /^(next(?: steps?)?|to do|todo|for you|you should|recommend(?:ation|ed)?s?)$/i;

/**
 * An older run's paragraph laid out by code, with no model: the tag goes, code's notes become chips, the first sentence
 * becomes the one line, sentences labelled Missing go to What's missing and Next to Next steps, a numbered list and the
 * rest go to the write-up (folded). Found stays empty: code can't tell a finding from an aside.
 */
export function briefFromText(raw: string | null | undefined): Brief & { version: number | null } {
  const { text: untagged, version } = stripTag(String(raw ?? ""));
  const { text, chips } = splitNotes(untagged);
  const all = sentences(text);
  const empty = { line: "", found: [], missing: [], next: [], writeUp: "", chips: cleanChips(chips), version };
  if (!all.length) return empty;
  const missing: string[] = [], next: NextStep[] = [], rest: string[] = [];
  let line = "";
  for (const s of all) {
    const m = LABEL.exec(s);
    const label = m?.[1].trim() ?? "";
    const body = m ? s.slice(m[0].length) : s;
    if (m && MISSING.test(label)) for (const part of body.split(/,\s*and\s+|;\s*|,\s+(?=a |an |the )/)) { const p = part.replace(/[.\s]+$/, "").trim(); if (p) missing.push(p); }
    else if (m && NEXT.test(label)) next.push({ text: body.replace(/[.\s]+$/, ""), for: "you" });
    else if (!line) line = s;
    else rest.push(s);
  }
  if (!line) line = rest.shift() ?? all[0];
  // a numbered list keeps its own lines in the write-up
  const writeUp = rest.join(" ").replace(/\s(?=\d{1,2}\.\s+[A-Z])/g, "\n");
  return {
    line: cut(line, BRIEF_CAPS.line * 2),
    found: [],
    missing: missing.map((x) => cut(x, BRIEF_CAPS.missingChars)).slice(0, BRIEF_CAPS.missing),
    next: next.map((n) => ({ ...n, text: cut(n.text, BRIEF_CAPS.nextChars) })).slice(0, BRIEF_CAPS.next),
    writeUp: writeUp.slice(0, BRIEF_CAPS.writeUp),
    chips: cleanChips(chips),
    version,
  };
}

/** What the run page shows: the saved brief, else the paragraph laid out by code. */
export function briefOf(saved: unknown, summary: string | null | undefined): Brief & { version: number | null; laidOut: boolean } {
  const b = readBrief(saved);
  if (b) return { ...b, version: stripTag(String(summary ?? "")).version, laidOut: false };
  return { ...briefFromText(summary), laidOut: true };
}

/**
 * A Claude session's brief from finish_run (slice 3): the same fields and caps as the runner's finish, read from the
 * tool's input. Null when it sent no line; then its result is laid out by code like an older summary.
 */
export const sessionBrief = (args: Record<string, unknown>): Brief | null => cleanBrief({ line: args.line, found: args.found, missing: args.missing, next: args.next, write_up: args.write_up });

/** The finish tool's brief fields, described for the model. */
export const BRIEF_FIELDS = {
  line: { type: "string", description: `One sentence, at most ${BRIEF_CAPS.line} characters: what happened. Lead with the outcome.` },
  found: { type: "array", maxItems: BRIEF_CAPS.found, items: { type: "string" }, description: `What you found, up to ${BRIEF_CAPS.found} short lines (at most ${BRIEF_CAPS.foundChars} characters each). Numbers only as tools gave them.` },
  missing: { type: "array", maxItems: BRIEF_CAPS.missing, items: { type: "string" }, description: `What stopped you or what you couldn't see, up to ${BRIEF_CAPS.missing} short lines. Leave it out when nothing was missing.` },
  next: {
    type: "array", maxItems: BRIEF_CAPS.next,
    items: { type: "object", properties: { text: { type: "string" }, for: { type: "string", enum: ["you", "agent"], description: "you: the owner does it; agent: you do it in your next run." } }, required: ["text", "for"] },
    description: `Next steps, up to ${BRIEF_CAPS.next}, each one short line (at most ${BRIEF_CAPS.nextChars} characters) that starts with a verb.`,
  },
  write_up: { type: "string", description: `Optional: anything longer, like a draft, an outline or notes for another agent, at most ${BRIEF_CAPS.writeUp.toLocaleString("en-US")} characters. Shown folded.` },
} as const;

/**
 * The Needs you row: only from rows code owns, never from the brief's words. Each item is what to do now and where:
 * cards this run left waiting, tools it asked for with need_tool, a question it asked, a lesson waiting for Keep, the
 * pull request it opened. `href` is always an address in OPERATOR built here, never one a model wrote.
 */
export interface NeedsYouIn {
  agentId: string; agent: string; owner: boolean;
  cards: number; needs: readonly { tool: string; label: string; why: string; connect?: { id: string; name: string } | null }[];
  questions: number; lessons: number;
}
export interface NeedsYouRow { key: string; words: string; strong: string; label: string; href: string; dark: boolean; why?: string }
export function needsYou(i: NeedsYouIn): NeedsYouRow[] {
  const rows: NeedsYouRow[] = [];
  for (const n of i.needs.slice(0, 3)) {
    rows.push(n.connect
      ? { key: `need-${n.tool}`, strong: `${i.agent} asked for ${n.label}`, words: `${n.connect.name} isn’t connected yet.`, label: `Connect ${n.connect.name}`, href: `/connections/${encodeURIComponent(n.connect.id)}`, dark: true, why: n.why || undefined }
      : { key: `need-${n.tool}`, strong: `${i.agent} asked for ${n.label}`, words: i.owner ? "Give it on the connection’s Tools tab." : "The owner can give it.", label: i.owner ? "Give it" : "See Connections", href: "/connections", dark: i.owner, why: n.why || undefined });
  }
  if (i.cards > 0) rows.push({ key: "cards", strong: `${i.cards} card${i.cards === 1 ? "" : "s"}`, words: "waiting in the Inbox", label: "Review", href: "/inbox", dark: false });
  if (i.questions > 0) rows.push({ key: "question", strong: `${i.agent} asked you ${i.questions === 1 ? "a question" : `${i.questions} questions`}`, words: "", label: "Answer", href: "/inbox", dark: false });
  if (i.lessons > 0) rows.push({ key: "lesson", strong: `${i.lessons === 1 ? "A lesson" : `${i.lessons} lessons`} from this run`, words: "waiting for your Keep", label: "Keep or not", href: "/inbox", dark: false });
  return rows;
}
