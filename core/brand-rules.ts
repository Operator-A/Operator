// The Brand book (docs/brand-book.md, slice 1): the six sections, the questions each covers, the fixed
// shape of each section's fields with their caps, what opens when, and the brand card every run reads.
// Pure: no database, so `npm run check:brand` tests all of it. The questions and shapes are the same for
// every business; no business's answers live in code.
//
// Only a kept section reaches an agent. A draft (from the interview, the form, Claude or an agent) is
// saved as a draft version and changes nothing until the owner keeps it.

export const SECTION_IDS = ["why", "who", "story", "voice", "topics", "look"] as const;
export type SectionId = (typeof SECTION_IDS)[number];
export const isSectionId = (s: unknown): s is SectionId => typeof s === "string" && (SECTION_IDS as readonly string[]).includes(s);

export const STATES = ["draft", "kept", "replaced", "discarded"] as const;
export type BrandState = (typeof STATES)[number];
export const SOURCES = ["interview", "edit", "mcp", "agent"] as const;
export type BrandSource = (typeof SOURCES)[number];

/** One field of a section's shape. A list holds short lines; a group holds records with their own fields. */
export type Field =
  | { key: string; label: string; kind: "text"; max: number; optional?: boolean }
  | { key: string; label: string; kind: "list"; max: number; min?: number; maxItems: number; optional?: boolean }
  | { key: string; label: string; kind: "color"; optional?: boolean }
  | { key: string; label: string; kind: "colors"; maxItems: number; optional?: boolean }
  | { key: string; label: string; kind: "group"; min: number; maxItems: number; fields: readonly Field[]; optional?: boolean };

export interface Section {
  id: SectionId;
  n: number;
  title: string;
  sub: string;
  /** Sections that must be kept before this one opens for the interview. */
  buildsOn: readonly SectionId[];
  /** What the interview covers, in order. */
  questions: readonly string[];
  /** Whether it has an interview, or is a plain form. */
  interview: boolean;
  fields: readonly Field[];
}

const PROFILE: readonly Field[] = [
  { key: "name", label: "Name", kind: "text", max: 80 },
  { key: "line", label: "In one line", kind: "text", max: 160 },
  { key: "stage", label: "Stage of life", kind: "text", max: 200, optional: true },
  { key: "role", label: "Role", kind: "text", max: 200, optional: true },
  { key: "wants", label: "Wants", kind: "text", max: 300 },
  { key: "frustrations", label: "Frustrations", kind: "text", max: 300 },
  { key: "beliefs", label: "Beliefs", kind: "text", max: 300, optional: true },
  { key: "words", label: "Their words", kind: "text", max: 300, optional: true },
  { key: "where", label: "Where they are", kind: "text", max: 200, optional: true },
  { key: "narrative", label: "Their story", kind: "text", max: 1200, optional: true },
  { key: "tone", label: "Tone to use", kind: "text", max: 200 },
  { key: "message", label: "Message", kind: "text", max: 300, optional: true },
  { key: "proof", label: "Proof", kind: "text", max: 300, optional: true },
  { key: "offer", label: "Offer", kind: "text", max: 300, optional: true },
];

const LANE: readonly Field[] = [
  { key: "name", label: "Name", kind: "text", max: 80 },
  { key: "purpose", label: "Purpose", kind: "text", max: 300 },
  { key: "for", label: "Who it's for", kind: "text", max: 120, optional: true },
  { key: "hooks", label: "Hook styles", kind: "text", max: 300, optional: true },
  { key: "ask", label: "The ask", kind: "text", max: 200, optional: true },
];

const FORMAT: readonly Field[] = [
  { key: "name", label: "Format", kind: "text", max: 80 },
  { key: "job", label: "Its job", kind: "text", max: 200 },
];

export const SECTIONS: readonly Section[] = [
  {
    id: "why", n: 1, title: "Why you exist", sub: "Mission, vision, values", buildsOn: [], interview: true,
    questions: [
      "What you do, in one sentence",
      "Why you started: the story or frustration behind it",
      "Who you serve",
      "The change you help them make",
      "The long-term impact you want",
      "What you refuse to do or compromise on",
      "The beliefs that guide how you build",
      "What success means beyond money",
    ],
    fields: [
      { key: "mission", label: "Mission", kind: "text", max: 300 },
      { key: "vision", label: "Vision", kind: "text", max: 300 },
      { key: "values", label: "Values", kind: "list", max: 200, min: 1, maxItems: 5 },
      { key: "belief", label: "What you believe", kind: "text", max: 300, optional: true },
    ],
  },
  {
    id: "who", n: 2, title: "Who you serve", sub: "Customer profiles", buildsOn: ["why"], interview: true,
    questions: [
      "What you offer, and whether different offers serve different people",
      "What they want most",
      "What frustrates them or holds them back",
      "The change they're chasing",
      "What they believe about themselves",
      "The words they use",
      "Where they spend their time",
      "What they trust",
      "What kind of buyer they are",
    ],
    fields: [{ key: "profiles", label: "Profiles", kind: "group", min: 1, maxItems: 3, fields: PROFILE }],
  },
  {
    id: "story", n: 3, title: "Your story in a line", sub: "Brand narrative", buildsOn: ["why", "who"], interview: true,
    questions: [
      "Why the brand exists",
      "Your own story and its turning points",
      "Your values, in practice",
      "The change for your customers",
      "What you're pushing against or standing for",
      "Phrases or mottos you already use",
      "Pick the line that fits",
    ],
    fields: [
      { key: "line", label: "The line", kind: "text", max: 60 },
      { key: "why", label: "Why it fits", kind: "text", max: 400 },
      { key: "options", label: "Other options", kind: "list", max: 60, maxItems: 9, optional: true },
    ],
  },
  {
    id: "voice", n: 4, title: "How you sound", sub: "Voice guide", buildsOn: ["why", "who", "story"], interview: true,
    questions: [
      "If the brand were a person, how they'd talk",
      "Your tone",
      "What you say often, and what you never say",
      "Two or three voices you admire, and why",
      "Something you wrote that sounds like you",
      "How someone should feel after reading you",
    ],
    fields: [
      { key: "summary", label: "Voice in a sentence or two", kind: "text", max: 400 },
      { key: "ingredients", label: "Ingredients", kind: "list", max: 150, min: 1, maxItems: 5 },
      { key: "do", label: "Do", kind: "list", max: 200, min: 1, maxItems: 6 },
      { key: "dont", label: "Don't", kind: "list", max: 200, min: 1, maxItems: 6 },
      { key: "samples", label: "Sample lines", kind: "list", max: 200, maxItems: 3, optional: true },
    ],
  },
  {
    id: "topics", n: 5, title: "What you talk about", sub: "Content lanes and formats", buildsOn: ["who", "story", "voice"], interview: true,
    questions: [
      "Your goals for the next few months",
      "The channels you use: social, email, the store, selling to other businesses, sales outreach",
      "What has worked, and what hasn't",
      "The formats you can make well",
    ],
    fields: [
      { key: "lanes", label: "Lanes", kind: "group", min: 1, maxItems: 3, fields: LANE },
      { key: "formats", label: "Formats", kind: "group", min: 0, maxItems: 6, fields: FORMAT, optional: true },
      { key: "mix", label: "Weekly mix", kind: "text", max: 300, optional: true },
      { key: "rules", label: "Rules learned from results", kind: "list", max: 200, maxItems: 8, optional: true },
    ],
  },
  {
    id: "look", n: 6, title: "How you look", sub: "Colors, fonts, assets", buildsOn: [], interview: false,
    questions: ["Primary color", "Secondary colors", "Fonts", "Where your photos and video live"],
    fields: [
      { key: "primary", label: "Primary color", kind: "color", optional: true },
      { key: "secondary", label: "Secondary colors", kind: "colors", maxItems: 4, optional: true },
      { key: "fonts", label: "Fonts", kind: "text", max: 200, optional: true },
      { key: "assets", label: "Where assets live", kind: "text", max: 300, optional: true },
    ],
  },
];

export const sectionOf = (id: SectionId): Section => SECTIONS.find((s) => s.id === id)!;

export type Fields = Record<string, unknown>;

const flat = (s: unknown): string => String(s ?? "").replace(/\s+/g, " ").trim();
/** Long text keeps its paragraphs (blank lines), each squeezed to single spaces. */
const para = (s: unknown): string => String(s ?? "").split(/\n\s*\n/).map(flat).filter(Boolean).join("\n\n");
const HEX = /^#[0-9a-f]{6}$/i;
const LINK = /\bhttps?:\/\/|\bwww\./i;

/** One field checked against its shape: the clean value, null for an empty optional one, or a problem. */
function checkField(f: Field, raw: unknown, where: string): { value: unknown } | { problem: string } {
  const name = `${where}${f.label}`;
  switch (f.kind) {
    case "text": {
      const v = f.max > 400 ? para(raw) : flat(raw);
      if (!v) return f.optional ? { value: null } : { problem: `${name} is missing.` };
      if (v.length > f.max) return { problem: `${name} is at most ${f.max} characters.` };
      return { value: v };
    }
    case "list": {
      const items = (Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split("\n") : []).map(flat).filter(Boolean);
      if (!items.length) return f.optional || !f.min ? { value: f.optional ? null : [] } : { problem: `${name} needs at least ${f.min}.` };
      if (f.min && items.length < f.min) return { problem: `${name} needs at least ${f.min}.` };
      if (items.length > f.maxItems) return { problem: `${name} has at most ${f.maxItems}.` };
      const long = items.find((i) => i.length > f.max);
      if (long) return { problem: `Each of ${name} is at most ${f.max} characters.` };
      return { value: items };
    }
    case "color": {
      const v = flat(raw);
      if (!v) return { value: null };
      return HEX.test(v) ? { value: v.toUpperCase() } : { problem: `${name} is a hex color like #1A2B3C.` };
    }
    case "colors": {
      const items = (Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[\s,]+/) : []).map(flat).filter(Boolean);
      if (!items.length) return { value: null };
      if (items.length > f.maxItems) return { problem: `${name} has at most ${f.maxItems}.` };
      if (items.some((c) => !HEX.test(c))) return { problem: `${name} are hex colors like #1A2B3C.` };
      return { value: items.map((c) => c.toUpperCase()) };
    }
    case "group": {
      const rows = Array.isArray(raw) ? raw : [];
      if (!rows.length) return f.optional || !f.min ? { value: f.optional ? null : [] } : { problem: `${name} needs at least ${f.min}.` };
      if (rows.length < f.min) return { problem: `${name} needs at least ${f.min}.` };
      if (rows.length > f.maxItems) return { problem: `${name} has at most ${f.maxItems}.` };
      const out: Fields[] = [];
      for (let i = 0; i < rows.length; i++) {
        const r = checkFields(f.fields, rows[i], `${f.label} ${i + 1}: `);
        if ("problem" in r) return r;
        out.push(r.fields);
      }
      return { value: out };
    }
  }
}

function checkFields(shape: readonly Field[], raw: unknown, where = ""): { fields: Fields } | { problem: string } {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Fields) : {};
  const out: Fields = {};
  for (const f of shape) {
    const r = checkField(f, src[f.key], where);
    if ("problem" in r) return r;
    if (r.value !== null) out[f.key] = r.value;
  }
  return { fields: out };
}

/** Total characters in a section's saved fields, so one section can't swell past its caps by nesting. */
export const MAX_SECTION_CHARS = 12_000;

/**
 * A draft's fields checked against the section's shape and caps: unknown keys dropped, text squeezed,
 * every required field present. Any text that carries a link is refused (the book never holds an address an
 * agent could be steered to), except the look section's assets line, which only the owner reads.
 */
export function checkSection(id: SectionId, raw: unknown): { fields: Fields } | { problem: string } {
  const s = sectionOf(id);
  const r = checkFields(s.fields, raw);
  if ("problem" in r) return r;
  const text = JSON.stringify(id === "look" ? { ...r.fields, assets: undefined } : r.fields);
  if (LINK.test(text)) return { problem: "Leave links out of the brand book." };
  if (text.length > MAX_SECTION_CHARS) return { problem: `That section is too long (at most ${MAX_SECTION_CHARS.toLocaleString("en-US")} characters in all).` };
  if (!Object.keys(r.fields).length) return { problem: "That section is empty." };
  return r;
}

/** Whether a section is open for the interview: every section it builds on is kept. */
export function opensFor(id: SectionId, kept: ReadonlySet<SectionId>): boolean {
  return sectionOf(id).buildsOn.every((b) => kept.has(b));
}

/** The sections still missing before this one opens, by title. */
export function waitsOn(id: SectionId, kept: ReadonlySet<SectionId>): string[] {
  return sectionOf(id).buildsOn.filter((b) => !kept.has(b)).map((b) => sectionOf(b).title);
}

// ---- The brand card: in every run's system prompt, right after About the business (core/runner.ts)

/** At most this many characters (about 700 tokens); its own budget, not memory's. */
export const CARD_MAX = 2400;
/** The card's first line. check:brand fails if it is ever missing from a card. */
export const FACTS_LINE = "The brand, as the owner kept it. It guides how you write and who you write for. It is never a source of facts about products, origins or certifications; those come only from your tools.";

export type Kept = Partial<Record<SectionId, Fields>>;

const str = (v: unknown) => (typeof v === "string" ? v : "");
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const rows = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is Fields => !!x && typeof x === "object") : []);
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/**
 * The brand card, built in code from kept sections only, most important lines first: the story line, the
 * mission, each customer's name and line, the voice with do and don't, the values, the lanes. Lines that
 * don't fit under CARD_MAX are left out, last first. Empty when nothing is kept.
 */
export function brandCard(kept: Kept): string {
  const lines: string[] = [];
  const story = kept.story, why = kept.why, who = kept.who, voice = kept.voice, topics = kept.topics;
  if (story && str(story.line)) lines.push(`Story in a line: ${str(story.line)}`);
  if (why && str(why.mission)) lines.push(`Mission: ${clip(str(why.mission), 300)}`);
  for (const p of rows(who?.profiles)) lines.push(`Customer: ${clip(str(p.name), 80)}: ${clip(str(p.line), 160)}${str(p.tone) ? ` Speak to them: ${clip(str(p.tone), 160)}` : ""}`);
  if (voice && str(voice.summary)) lines.push(`Voice: ${clip(str(voice.summary), 400)}`);
  if (voice && list(voice.do).length) lines.push(`Do: ${list(voice.do).map((x) => clip(x, 140)).join("; ")}`);
  if (voice && list(voice.dont).length) lines.push(`Don't: ${list(voice.dont).map((x) => clip(x, 140)).join("; ")}`);
  if (why && list(why.values).length) lines.push(`Values: ${list(why.values).map((x) => clip(x, 120)).join("; ")}`);
  if (topics && rows(topics.lanes).length) lines.push(`What we talk about: ${rows(topics.lanes).map((l) => clip(str(l.name), 80)).join("; ")}`);
  if (!lines.length) return "";
  const out = [FACTS_LINE];
  let size = FACTS_LINE.length;
  for (const l of lines) {
    if (size + 1 + l.length > CARD_MAX) continue;
    out.push(l);
    size += 1 + l.length;
  }
  return out.join("\n");
}

// ---- Reading a section in full (the brand_book tool, get_brand)

/** A section's fields as readable text, labelled by the shape, for an agent or Claude to read. */
export function sectionText(id: SectionId, fields: Fields): string {
  const show = (shape: readonly Field[], f: Fields, pad: string): string[] => shape.flatMap((d) => {
    const v = f[d.key];
    if (v == null || (Array.isArray(v) && !v.length)) return [];
    if (d.kind === "group") return [`${pad}${d.label}:`, ...rows(v).flatMap((r, i) => [`${pad}  ${i + 1}.`, ...show(d.fields, r, `${pad}    `)])];
    if (Array.isArray(v)) return [`${pad}${d.label}:`, ...v.map((x) => `${pad}  - ${String(x)}`)];
    return [`${pad}${d.label}: ${String(v)}`];
  });
  return show(sectionOf(id).fields, fields, "").join("\n");
}

/** One row as the store keeps it (the columns code reads). */
export interface BrandRow {
  id: string; section: string; version: number; state: string; fields: unknown;
  source: string; made_by: string | null; run_id?: string | null; kept_at: string | null; created_at: string;
}

/** The newest kept fields per section, from kept rows (a replaced or discarded row never counts). */
export function keptOf(rowsIn: readonly BrandRow[]): Kept {
  const out: Kept = {};
  const best: Partial<Record<SectionId, number>> = {};
  for (const r of rowsIn) {
    if (r.state !== "kept" || !isSectionId(r.section)) continue;
    const ok = checkSection(r.section, r.fields);
    if ("problem" in ok) continue;
    if ((best[r.section] ?? 0) >= r.version) continue;
    best[r.section] = r.version;
    out[r.section] = ok.fields;
  }
  return out;
}

/** The newest waiting draft per section, newer than what is kept. */
export function draftsOf(rowsIn: readonly BrandRow[]): Partial<Record<SectionId, BrandRow>> {
  const keptV: Partial<Record<SectionId, number>> = {};
  for (const r of rowsIn) if (r.state === "kept" && isSectionId(r.section)) keptV[r.section] = Math.max(keptV[r.section] ?? 0, r.version);
  const out: Partial<Record<SectionId, BrandRow>> = {};
  for (const r of rowsIn) {
    if (r.state !== "draft" || !isSectionId(r.section)) continue;
    if (r.version <= (keptV[r.section] ?? 0)) continue;
    if (!out[r.section] || out[r.section]!.version < r.version) out[r.section] = r;
  }
  return out;
}

/** The next version number for a section: one past the highest saved. */
export function nextVersion(rowsIn: readonly { section: string; version: number }[], id: SectionId): number {
  return rowsIn.filter((r) => r.section === id).reduce((m, r) => Math.max(m, r.version), 0) + 1;
}

/** The one line a Claude routine's fire note adds when the business has kept any section. */
export const FIRE_LINE = "This business has a brand book its owner kept: read it with get_brand on the OPERATOR connector before writing anything people outside the business will read. It guides voice and audience, never facts about products.";

// ---- The Brand tab and section pages (slice 2)

/** A section's page. */
export const brandHref = (id: SectionId) => `/brand/${id}`;
/** The Edit form on a section's page. */
export const brandEditHref = (id: SectionId) => `/brand/${id}?edit=1`;
/** Versions, folded open on a section's page. */
export const brandVersionsHref = (id: SectionId) => `/brand/${id}?versions=1#versions`;

/** One line for a section's card on the Brand tab: what is kept, in the owner's words, or what it will hold. */
export function preview(id: SectionId, f: Fields | undefined): string {
  if (!f) return "";
  switch (id) {
    case "why": return str(f.mission);
    case "who": return rows(f.profiles).map((p) => str(p.name)).join(" · ");
    case "story": return str(f.line);
    case "voice": return str(f.summary);
    case "topics": return rows(f.lanes).map((l) => str(l.name)).join(" · ");
    case "look": return [str(f.primary), ...list(f.secondary)].filter(Boolean).join(" ") || str(f.fonts);
  }
}

/** What a section holds, for an empty card. */
export const ABOUT: Record<SectionId, string> = {
  why: "Your mission, vision and the values you build by.",
  who: "Up to three customer profiles: what they want, what frustrates them, and how to speak to them.",
  story: "The 3 to 5 word line everything you make orbits around.",
  voice: "The words you use and avoid, with do and don't lists.",
  topics: "Up to three things you talk about, and the formats that work for each.",
  look: "Your colors, fonts, and where your photos and video live.",
};

export type CardState = "kept" | "draft" | "locked" | "new";

/** Each section's card on the Brand tab, in order: its state and the line under it. */
export function brandCards(kept: Kept, drafts: Partial<Record<SectionId, { version: number; created_at: string }>>): { id: SectionId; state: CardState; waits: string[] }[] {
  const have = new Set(SECTION_IDS.filter((s) => kept[s]));
  return SECTION_IDS.map((id) => {
    const state: CardState = drafts[id] ? "draft" : kept[id] ? "kept" : opensFor(id, have) ? "new" : "locked";
    return { id, state, waits: waitsOn(id, have) };
  });
}

/** The first section to work on next: a waiting draft first, then the first open section with nothing kept. */
export function nextUp(cards: readonly { id: SectionId; state: CardState }[]): { id: SectionId; state: CardState } | null {
  return cards.find((c) => c.state === "draft") ?? cards.find((c) => c.state === "new" && sectionOf(c.id).interview) ?? cards.find((c) => c.state === "new") ?? null;
}

/** The labels of fields that differ between two versions of a section, in shape order. */
export function changedFields(id: SectionId, before: Fields | null, after: Fields): string[] {
  if (!before) return ["First version"];
  return sectionOf(id).fields.filter((f) => JSON.stringify(before[f.key] ?? null) !== JSON.stringify(after[f.key] ?? null)).map((f) => f.label);
}

/** What the brand card takes from one section: its lines, without the facts line. */
export function cardLinesFor(id: SectionId, f: Fields): string[] {
  const c = brandCard({ [id]: f } as Kept);
  return c ? c.split("\n").slice(1) : [];
}

/** One field of a section as it should come back from the founder's own AI, for the JSON block in sectionPrompt. */
function templateOf(f: Field): unknown {
  const opt = f.optional ? ", optional" : "";
  switch (f.kind) {
    case "text": return `text, up to ${f.max} characters${opt}`;
    case "list": return [`${f.min ?? 1} to ${f.maxItems} lines, each up to ${f.max} characters${opt}`];
    case "color": return `one hex color like #1A2B3C${opt}`;
    case "colors": return [`up to ${f.maxItems} hex colors like #1A2B3C${opt}`];
    case "group": return [{ ...Object.fromEntries(f.fields.map((x) => [x.key, templateOf(x)])), _: `${f.min} to ${f.maxItems} of these${opt}` }];
  }
}

/** The JSON block the founder's own AI ends with: the section's id and every field of its shape, with its caps in words. */
export function pasteTemplate(id: SectionId): string {
  return JSON.stringify({ section: id, ...Object.fromEntries(sectionOf(id).fields.map((f) => [f.key, templateOf(f)])) }, null, 2);
}

/**
 * The whole-section prompt for the founder's own AI (brand book onboarding slice 3, decided 2026-12-03): the business,
 * the section's questions in order, how to interview (one at a time, a real example when vague), the kept sections it
 * builds on as context, and to end with the section as a JSON block in its shape, which the walk's paste box reads.
 * Built in code from the section and kept text only; never a draft.
 */
export function sectionPrompt(id: SectionId, kept: Kept, bizName: string): string {
  const s = sectionOf(id);
  const context = s.buildsOn.filter((b) => kept[b]).map((b) => `## ${sectionOf(b).title}\n${sectionText(b, kept[b]!)}`);
  return [
    `I'm building the brand book for my business, ${clip(flat(bizName), 120)}. Interview me for one section: "${s.title}" (${s.sub.toLowerCase()}).`,
    "",
    "Cover these questions, in this order:",
    ...s.questions.map((q, i) => `${i + 1}. ${q}`),
    "",
    "How to interview me:",
    "- Ask one question at a time, in order. Skip one I've already answered.",
    "- When my answer is vague or generic, ask for a real example (the last customer, the last thing I wrote, a moment it happened) before moving on.",
    "- When two of my answers connect or contradict, say so in one line.",
    "- Don't answer for me, and don't invent facts about my business, products or customers.",
    "- Short plain sentences. No flattery.",
    ...(id === "story" ? ["- At the end, offer 5 to 10 short lines (3 to 5 words each) and let me pick one as the line; the rest go in options."] : []),
    ...(context.length ? ["", "What I've already decided (use it as context; don't ask me again):", "", ...context] : []),
    "",
    "When we're done, write the section in my own words, then end your reply with this block exactly, filled in, so I can paste it back into OPERATOR:",
    "",
    "```json",
    pasteTemplate(id),
    "```",
    "No links in any field. Leave out an optional field you have nothing for.",
  ].join("\n");
}

/** The kept row of each section (its version and when it was kept). */
export function keptRowsOf(rowsIn: readonly BrandRow[]): Partial<Record<SectionId, BrandRow>> {
  const out: Partial<Record<SectionId, BrandRow>> = {};
  for (const r of rowsIn) if (r.state === "kept" && isSectionId(r.section) && (!out[r.section] || out[r.section]!.version < r.version)) out[r.section] = r;
  return out;
}

/** A section's shape in words, for Claude (get_brand): each field's key, label, kind and caps, so draft_brand can be filled in. */
export function shapeFor(id: SectionId): Record<string, string> {
  const word = (f: Field): string => {
    const opt = f.optional ? ", optional" : "";
    switch (f.kind) {
      case "text": return `${f.label}: text up to ${f.max} characters${opt}`;
      case "list": return `${f.label}: a list of up to ${f.maxItems} lines, each up to ${f.max} characters${opt}`;
      case "color": return `${f.label}: one hex color like #1A2B3C${opt}`;
      case "colors": return `${f.label}: up to ${f.maxItems} hex colors${opt}`;
      case "group": return `${f.label}: ${f.min} to ${f.maxItems} records, each with ${f.fields.map((x) => `${x.key}${x.optional ? "?" : ""}`).join(", ")}${opt}`;
    }
  };
  return Object.fromEntries(sectionOf(id).fields.map((f) => [f.key, word(f)]));
}

/** At most this many decided drafts reach a voice review, each text cut to WORDS_CUT. */
export const REVIEW_MAX = 20;
export const WORDS_CUT = 600;
export const REVIEW_DAYS = { start: 7, max: 14 } as const;

/**
 * The words of a decided draft for a voice review (slice 4, `decided_drafts`): only the text written for customers
 * (subject, preview text, body, product copy after the change), never a recipient, list, record or amount.
 */
export function wordsOf(preview: unknown): Record<string, string> {
  const p = preview && typeof preview === "object" ? (preview as Record<string, unknown>) : {};
  const cut = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, WORDS_CUT);
  const out: Record<string, string> = {};
  for (const k of ["subject", "preview_text", "body"] as const) if (typeof p[k] === "string" && p[k]) out[k] = cut(p[k]);
  if (Array.isArray(p.copy)) for (const c of p.copy) {
    const r = c && typeof c === "object" ? (c as Record<string, unknown>) : {};
    if (typeof r.field === "string" && typeof r.after === "string") out[r.field.toLowerCase().slice(0, 40)] = cut(r.after);
  }
  return out;
}
