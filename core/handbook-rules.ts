// The Handbook (docs/handbook.md; the brand book until handbook slice 1): its chapters, the sections in each, the
// questions each covers, the fixed shape of each section's fields with their caps, what opens when, and the
// handbook card every run reads. Pure: no database, so `npm run check:handbook` tests all of it. The questions and
// shapes are the same for every business; no business's answers live in code.
//
// Only a kept section reaches an agent. A draft (from the interview, the form, Claude or an agent) is
// saved as a draft version and changes nothing until the owner keeps it. The handbook is notes, never authority:
// a Policies section never changes a cap, and the gateway and integrations never read it (lint).

/** The brand book's six sections, now the Voice chapter (decided 2026-12-07: Voice is the brand book's name inside the Handbook). */
export const VOICE_IDS = ["why", "who", "story", "voice", "topics", "look"] as const;
/** The Policies chapter: one fixed shape each. */
export const POLICY_IDS = ["shipping", "returns", "discounts", "bulk", "care"] as const;
/** Every section, in page order: About us, then Voice, then Policies (the walk follows this order). */
export const SECTION_IDS = ["about", ...VOICE_IDS, ...POLICY_IDS] as const;
export type SectionId = (typeof SECTION_IDS)[number];
/** The section ids in words, for a tool's input description. */
export const SECTION_WORDS = "about; shipping, returns, discounts, bulk or care (policies); why, who, story, voice, topics or look (voice).";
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

export type ChapterId = "about" | "products" | "policies" | "voice" | "departments";

export interface Section {
  id: SectionId;
  chapter: "about" | "voice" | "policies";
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
    id: "about", chapter: "about", n: 1, title: "About us", sub: "What you sell, where, and who works here", buildsOn: [], interview: true,
    questions: [
      "What you sell, in one sentence",
      "Where you sell it, and where you ship",
      "Who works here, and what each person looks after",
      "Anything every agent should know before it starts",
    ],
    fields: [
      { key: "what", label: "What we sell", kind: "text", max: 300 },
      { key: "where", label: "Where we sell and ship", kind: "text", max: 200 },
      { key: "team", label: "Who works here", kind: "text", max: 300, optional: true },
      { key: "know", label: "Good to know", kind: "list", max: 200, maxItems: 6, optional: true },
    ],
  },
  {
    id: "why", chapter: "voice", n: 1, title: "Why you exist", sub: "Mission, vision, values", buildsOn: [], interview: true,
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
    id: "who", chapter: "voice", n: 2, title: "Who you serve", sub: "Customer profiles", buildsOn: ["why"], interview: true,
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
    id: "story", chapter: "voice", n: 3, title: "Your story in a line", sub: "Brand narrative", buildsOn: ["why", "who"], interview: true,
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
    id: "voice", chapter: "voice", n: 4, title: "How you sound", sub: "Voice guide", buildsOn: ["why", "who", "story"], interview: true,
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
    id: "topics", chapter: "voice", n: 5, title: "What you talk about", sub: "Content lanes and formats", buildsOn: ["who", "story", "voice"], interview: true,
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
    id: "look", chapter: "voice", n: 6, title: "How you look", sub: "Colors, fonts, assets", buildsOn: [], interview: false,
    questions: ["Primary color", "Secondary colors", "Fonts", "Where your photos and video live"],
    fields: [
      { key: "primary", label: "Primary color", kind: "color", optional: true },
      { key: "secondary", label: "Secondary colors", kind: "colors", maxItems: 4, optional: true },
      { key: "fonts", label: "Fonts", kind: "text", max: 200, optional: true },
      { key: "assets", label: "Where assets live", kind: "text", max: 300, optional: true },
    ],
  },
  {
    id: "shipping", chapter: "policies", n: 1, title: "Shipping", sub: "How fast, how much, how far", buildsOn: [], interview: false,
    questions: ["How long from order to shipped", "Where you ship", "What shipping costs, and when it's free", "Carriers", "What to say when a parcel is late"],
    fields: [
      { key: "speed", label: "Order to shipped", kind: "text", max: 160 },
      { key: "where", label: "Where we ship", kind: "text", max: 200 },
      { key: "cost", label: "What it costs", kind: "text", max: 300, optional: true },
      { key: "carriers", label: "Carriers", kind: "text", max: 160, optional: true },
      { key: "late", label: "When a parcel is late", kind: "text", max: 300, optional: true },
    ],
  },
  {
    id: "returns", chapter: "policies", n: 2, title: "Returns and refunds", sub: "The window, the condition, who pays", buildsOn: [], interview: false,
    questions: ["How long customers have", "What condition it must be in", "What happens when it arrives damaged", "Who pays shipping back", "Where the refund goes"],
    fields: [
      { key: "window", label: "Return window", kind: "text", max: 120 },
      { key: "condition", label: "Condition", kind: "text", max: 200 },
      { key: "damaged", label: "Damaged in transit", kind: "text", max: 300, optional: true },
      { key: "shipping", label: "Who pays shipping back", kind: "text", max: 200, optional: true },
      { key: "refund", label: "Refund goes to", kind: "text", max: 200, optional: true },
      { key: "never", label: "Can't be returned", kind: "list", max: 160, maxItems: 6, optional: true },
    ],
  },
  {
    id: "discounts", chapter: "policies", n: 3, title: "Discounts", sub: "When you give them, and when you never do", buildsOn: [], interview: false,
    questions: ["When you give a discount", "The most you'd usually give", "What never gets a discount", "How codes work"],
    fields: [
      { key: "when", label: "When we give one", kind: "text", max: 300 },
      { key: "most", label: "The most we usually give", kind: "text", max: 120, optional: true },
      { key: "never", label: "Never discounted", kind: "list", max: 160, maxItems: 6, optional: true },
      { key: "codes", label: "How codes work", kind: "text", max: 300, optional: true },
    ],
  },
  {
    id: "bulk", chapter: "policies", n: 4, title: "Selling to other businesses", sub: "Who can buy in bulk, and on what terms", buildsOn: [], interview: false,
    questions: ["Which businesses you sell to", "The minimum order", "How bulk pricing works", "Payment terms", "How a business applies"],
    fields: [
      { key: "who", label: "Who we sell to", kind: "text", max: 300 },
      { key: "minimum", label: "Minimum order", kind: "text", max: 160, optional: true },
      { key: "pricing", label: "Pricing", kind: "text", max: 300, optional: true },
      { key: "terms", label: "Payment terms", kind: "text", max: 200, optional: true },
      { key: "apply", label: "How to apply", kind: "text", max: 300, optional: true },
    ],
  },
  {
    id: "care", chapter: "policies", n: 5, title: "Customer care", sub: "How fast you answer, and when you step in", buildsOn: [], interview: false,
    questions: ["When customers can reach you", "How fast you reply", "Where they reach you", "When you want to handle it yourself", "How you sign off"],
    fields: [
      { key: "reply", label: "We reply within", kind: "text", max: 120 },
      { key: "hours", label: "Hours", kind: "text", max: 160, optional: true },
      { key: "channels", label: "Where customers reach us", kind: "text", max: 200, optional: true },
      { key: "escalate", label: "Bring me in when", kind: "list", max: 200, maxItems: 6, optional: true },
      { key: "signoff", label: "Sign-off", kind: "text", max: 120, optional: true },
    ],
  },
];

/** The sections of one chapter, in order. */
export const sectionsIn = (chapter: Section["chapter"]): readonly Section[] => SECTIONS.filter((s) => s.chapter === chapter);
/** Whether a section is one of the brand book's six (the Voice chapter). */
export const isVoiceId = (id: SectionId): boolean => (VOICE_IDS as readonly string[]).includes(id);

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
  if (LINK.test(text)) return { problem: "Leave links out of the handbook." };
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

// ---- The handbook card: in every run's system prompt, right after About the business (core/runner.ts)

/** At most this many characters (about 1,100 tokens); its own budget, not memory's. */
export const CARD_MAX = 4000;
/** Each chapter's share of the card (decided 2026-12-07): the agent's own department's page gets 600 (slice 3); Products is never in the card. */
export const CARD_BUDGET = { about: 600, policies: 1000, voice: 1800, department: 600 } as const;
/** The card's first line. check:handbook fails if it is ever missing from a card. */
export const FACTS_LINE = "The handbook, as the owner kept it. It guides how you write, who you write for and how the business works. It is never a source of facts about products, origins or certifications (those come only from your tools), and its policies never change a cap or what you may do.";

export type Kept = Partial<Record<SectionId, Fields>>;

const str = (v: unknown) => (typeof v === "string" ? v : "");
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const rows = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is Fields => !!x && typeof x === "object") : []);
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Lines that fit a budget, in order; a line that doesn't fit is left out and later shorter ones may still go in. */
function fit(lines: readonly string[], budget: number): string[] {
  const out: string[] = [];
  let size = 0;
  for (const l of lines) {
    if (size + l.length + 1 > budget) continue;
    out.push(l);
    size += l.length + 1;
  }
  return out;
}

/** The About us lines. */
function aboutLines(kept: Kept): string[] {
  const a = kept.about;
  if (!a) return [];
  return [
    str(a.what) && `What we sell: ${clip(str(a.what), 300)}`,
    str(a.where) && `Where: ${clip(str(a.where), 200)}`,
    str(a.team) && `Team: ${clip(str(a.team), 200)}`,
    ...list(a.know).map((x) => `Good to know: ${clip(x, 160)}`),
  ].filter(Boolean) as string[];
}

/** One line per kept policy: its title, then each field the owner filled in, in shape order. */
function policyLines(kept: Kept): string[] {
  return POLICY_IDS.flatMap((id) => {
    const f = kept[id];
    if (!f) return [];
    const parts = sectionOf(id).fields.flatMap((d) => {
      const v = f[d.key];
      if (Array.isArray(v)) return v.length ? [`${d.label}: ${(v as string[]).map((x) => clip(x, 100)).join(", ")}`] : [];
      return typeof v === "string" && v ? [`${d.label}: ${clip(v, 160)}`] : [];
    });
    return parts.length ? [clip(`${sectionOf(id).title}: ${parts.join(". ")}`, 400)] : [];
  });
}

/** The Voice lines (the brand card before handbook slice 1), most important first. */
function voiceLines(kept: Kept): string[] {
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
  return lines;
}

/**
 * The handbook card, built in code from kept sections only: About us, then the policies, then the voice, then the
 * agent's own department's page (`deptCardLines`, slice 3), each inside its own share of CARD_MAX (CARD_BUDGET), so a
 * long voice can't push the return window out. Lines that don't fit their share are left out, last first. Empty when
 * nothing is kept.
 */
export function handbookCard(kept: Kept, department: readonly string[] = []): string {
  const parts = [fit(aboutLines(kept), CARD_BUDGET.about), fit(policyLines(kept), CARD_BUDGET.policies), fit(voiceLines(kept), CARD_BUDGET.voice), fit(department, CARD_BUDGET.department)];
  const lines = parts.flat();
  if (!lines.length) return "";
  return [FACTS_LINE, ...lines].join("\n");
}

// ---- Reading a section in full (the handbook tool, get_handbook)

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
  /** When the owner last tapped "Yes, still true" (slice 4); null until then. */
  checked_at?: string | null;
  /** A department page's department (slice 3); null for the general chapters. */
  department_id?: string | null;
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
export const FIRE_LINE = "This business has a handbook its owner kept: read it with get_handbook on the OPERATOR connector before writing anything people outside the business will read. It guides voice, audience and how the business works, never facts about products, and its policies never change what you may do.";

// ---- The Handbook page and section pages (handbook slice 1; the brand book's slice 2 before it)

/** A section's page. */
export const handbookHref = (id: SectionId) => `/handbook/${id}`;
/** The Edit form on a section's page. */
export const handbookEditHref = (id: SectionId) => `/handbook/${id}?edit=1`;
/** Versions, folded open on a section's page. */
export const handbookVersionsHref = (id: SectionId) => `/handbook/${id}?versions=1#versions`;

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
    case "about": return str(f.what);
    case "shipping": return str(f.speed);
    case "returns": return str(f.window);
    case "discounts": return str(f.when);
    case "bulk": return str(f.who);
    case "care": return str(f.reply);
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
  about: "What you sell, where you sell it, and who works here.",
  shipping: "How fast you ship, where, and what it costs.",
  returns: "Your return window, the condition, and where refunds go.",
  discounts: "When you give a discount, and what never gets one.",
  bulk: "Who can buy in bulk, the minimum, and the terms.",
  care: "How fast you reply, and when you want to step in.",
};

export type CardState = "kept" | "draft" | "locked" | "new";

/** Each section's card on a chapter page (the Voice chapter by default), in order: its state and the line under it. */
export function brandCards(kept: Kept, drafts: Partial<Record<SectionId, { version: number; created_at: string }>>, ids: readonly SectionId[] = VOICE_IDS): { id: SectionId; state: CardState; waits: string[] }[] {
  const have = new Set(SECTION_IDS.filter((s) => kept[s]));
  return ids.map((id) => {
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
  const c = handbookCard({ [id]: f } as Kept);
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
    `I'm building the handbook my AI agents read for my business, ${clip(flat(bizName), 120)}. Interview me for one section: "${s.title}" (${s.sub.toLowerCase()}).`,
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

/** A section's shape in words, for Claude (get_handbook): each field's key, label, kind and caps, so draft_handbook can be filled in. */
export function shapeFor(id: SectionId | typeof DEPT_SECTION): Record<string, string> {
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
  return Object.fromEntries((id === DEPT_SECTION ? DEPT_FIELDS : sectionOf(id).fields).map((f) => [f.key, word(f)]));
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

// ---- The Handbook page and its chapters (handbook slice 1)

/** The Handbook page. */
export const HANDBOOK_HREF = "/handbook";
/** A chapter's page (Policies, Voice), which lists its sections. */
export const chapterHref = (c: "products" | "policies" | "voice") => `/handbook/chapter/${c}`;

/** The Handbook page's chapters, in the mockup's order. Products is read live from Shopify and Departments has one page per department (deptHref): neither has general sections. */
export const CHAPTERS: readonly { id: ChapterId; title: string; sub: string; ids: readonly SectionId[]; soon?: string }[] = [
  { id: "about", title: "About us", sub: "What you sell, where, and who works here.", ids: ["about"] },
  { id: "products", title: "Products and prices", sub: "What agents may say about your products, read live from Shopify.", ids: [] },
  { id: "policies", title: "Policies", sub: "Shipping, returns and refunds, discounts, selling to other businesses, customer care.", ids: POLICY_IDS },
  { id: "voice", title: "Voice", sub: "Your brand book lives here now: why, who, story, sound, topics, look.", ids: VOICE_IDS },
  { id: "departments", title: "Departments", sub: "How each team works, and the rules you gave it.", ids: [] },
];

/** Where a chapter's card goes: About us straight to its one section, Products, Policies and Voice to their chapter page. */
export const chapterLink = (id: ChapterId): string | null => (id === "about" ? handbookHref("about") : id === "products" || id === "policies" || id === "voice" ? chapterHref(id) : null);

export type ChapterState = { kept: number; of: number; drafts: number; chip: { cls: "kept" | "draft" | "wait" | "live" | "old"; word: string }; bar: CardState[] };

/** How a chapter stands: kept and draft counts, its chip in words, and one bar segment per section. Products has no sections: it is live once a collection is chosen. */
export function chapterState(c: (typeof CHAPTERS)[number], kept: Kept, drafts: Partial<Record<SectionId, unknown>>, collections = 0, stale: ReadonlySet<string> = new Set()): ChapterState {
  const of = c.ids.length;
  const k = c.ids.filter((id) => kept[id]).length, d = c.ids.filter((id) => drafts[id]).length;
  const bar: CardState[] = c.ids.map((id) => (drafts[id] ? "draft" : kept[id] ? "kept" : "new"));
  if (c.soon) return { kept: 0, of: 0, drafts: 0, chip: { cls: "wait", word: c.soon }, bar };
  if (c.id === "products") return { kept: 0, of: 0, drafts: 0, chip: collections ? { cls: "live", word: "Live from Shopify" } : { cls: "wait", word: "Not started" }, bar };
  const old = c.ids.some((id) => kept[id] && stale.has(id));
  const chip = d ? { cls: "draft" as const, word: `${d} draft${d === 1 ? "" : "s"}` }
    : old ? { cls: "old" as const, word: "Still true?" }
    : of === 1 ? (k ? { cls: "kept" as const, word: "Kept" } : { cls: "wait" as const, word: "Not started" })
    : k ? { cls: (k === of ? "kept" : "wait") as "kept" | "wait", word: `${k} of ${of} kept` } : { cls: "wait" as const, word: "Not started" };
  return { kept: k, of, drafts: d, chip, bar };
}

/** The "Waiting for you" rows: every waiting draft, oldest first, with who wrote it. */
export function waitingRows(drafts: Partial<Record<SectionId, BrandRow>>): { id: string; section: SectionId; what: string; who: string; href: string }[] {
  const by: Record<string, string> = { interview: "the interview", edit: "the Edit form", mcp: "Claude", agent: "an agent" };
  return SECTION_IDS.flatMap((id) => {
    const r = drafts[id];
    if (!r) return [];
    const who = r.source === "agent" ? `Drafted by ${r.made_by ?? "an agent"}` : r.source === "edit" ? "Written by a person" : `Drafted by ${by[r.source] ?? "OPERATOR"}`;
    return [{ id: r.id, section: id, what: `${sectionOf(id).title}: version ${r.version}`, who, href: handbookHref(id), at: r.created_at }];
  }).sort((a, b) => a.at.localeCompare(b.at)).map((r) => ({ id: r.id, section: r.section, what: r.what, who: r.who, href: r.href }));
}

/**
 * The "This doesn't change your caps" note on a policy that touches money (returns, discounts), with the business's
 * own caps as the gateway holds them (worked out in code, never from the policy's words). Null for other sections.
 */
export function capsNote(id: SectionId, caps: { refund?: number; refundMonth?: number; discountPct?: number; discountUses?: number; discountDays?: number }): string | null {
  const usd = (n: number | undefined) => (n == null ? "?" : `$${Math.round(n).toLocaleString("en-US")}`);
  if (id === "returns") return `Agents still refund at most ${usd(caps.refund)} a refund and ${usd(caps.refundMonth)} a month, and each refund still waits for you unless you allowed it.`;
  if (id === "discounts") return `Agent-made codes still stay at or under ${caps.discountPct ?? "?"}% off, ${caps.discountUses ?? "?"} uses and ${caps.discountDays ?? "?"} days, and each one still waits for you unless you allowed it.`;
  return null;
}

/** Each field of a section as one row: its label, the kept value and, when a draft waits, the draft's value and whether it changed. */
export function fieldRows(id: SectionId, kept: Fields | undefined, draft: Fields | null): { key: string; label: string; group: boolean; now: unknown; old: unknown; changed: boolean }[] {
  return sectionOf(id).fields.flatMap((f) => {
    const k = kept?.[f.key] ?? null, d = draft ? draft[f.key] ?? null : null;
    const now = draft ? d : k;
    const changed = !!draft && !!kept && JSON.stringify(k) !== JSON.stringify(d);
    if (now == null && !(changed && k != null)) return [];
    return [{ key: f.key, label: f.label, group: f.kind === "group", now, old: changed ? k : null, changed }];
  });
}

// ---- Department pages (handbook slice 3): one How we work page per department, a handbook_sections row with section
// 'dept' and the department's id. Not a SectionId: the general chapters never see these rows (core/handbook.ts reads
// them apart). The owner's own words are kept as saved; slice 4 brings agents' drafts and Still true?.

/** The page's one section id in the store. */
export const DEPT_SECTION = "dept";
/** How we work, to the mockup's department page. */
export const DEPT_FIELDS: readonly Field[] = [
  { key: "purpose", label: "What we’re for", kind: "text", max: 200 },
  { key: "watch", label: "What we watch", kind: "text", max: 200, optional: true },
  { key: "flow", label: "How work moves", kind: "text", max: 400, optional: true },
  { key: "thumbs", label: "Rules of thumb", kind: "text", max: 400, optional: true },
];
/** The fields' hints on the form. */
export const DEPT_HINTS: Record<string, string> = {
  purpose: "One line: what this team is for.",
  watch: "The numbers or signs this team keeps an eye on.",
  flow: "Who plans, who drafts, what waits for you.",
  thumbs: "Short rules of thumb. A cap here changes nothing: caps live in Settings.",
};

/** A department page's fields checked like any section: shape, caps, no links, not empty. */
export function checkDeptPage(raw: unknown): { fields: Fields } | { problem: string } {
  const r = checkFields(DEPT_FIELDS, raw);
  if ("problem" in r) return r;
  const text = JSON.stringify(r.fields);
  if (LINK.test(text)) return { problem: "Leave links out of the handbook." };
  if (!Object.keys(r.fields).length) return { problem: "That page is empty." };
  return r;
}

/** Department pages live at /handbook/dept/<department id>. */
export const deptHref = (deptId: string) => `/handbook/dept/${encodeURIComponent(deptId)}`;

/** The card lines for one department's kept page, for the agents seated in it. */
export function deptCardLines(name: string, fields: Fields | null | undefined): string[] {
  if (!fields) return [];
  const f = fields as Record<string, unknown>;
  const lines = [`How the ${flat(name)} department works:`];
  for (const d of DEPT_FIELDS) if (f[d.key]) lines.push(`- ${d.label}: ${flat(f[d.key])}`);
  return lines.length > 1 ? lines : [];
}

/** The chief of staff's card lines: one line per department, what it is for, so it can route work along the chart. */
export function deptSummaryLines(pages: readonly { name: string; fields: Fields | null }[]): string[] {
  const rows = pages.filter((p) => p.fields && (p.fields as Record<string, unknown>).purpose).map((p) => `- ${flat(p.name)}: ${flat((p.fields as Record<string, unknown>).purpose)}`);
  return rows.length ? ["What each department is for:", ...rows] : [];
}

/**
 * Which department page lines an agent's card carries: an agent seated in a department (its head included) gets its
 * own department's page; the company seat (the chief of staff) gets one line per department; an agent with no seat,
 * none. Another department's page never reaches an agent seated elsewhere.
 */
export function deptLinesFor(seatDept: string | null | undefined, company: boolean, pages: readonly { id: string; name: string; fields: Fields | null }[]): string[] {
  if (company) return deptSummaryLines(pages);
  if (!seatDept) return [];
  const p = pages.find((x) => x.id === seatDept);
  return p ? deptCardLines(p.name, p.fields) : [];
}

/**
 * A department tile's line on the Handbook page: "Kept · 3 rules", "Not written · 1 rule", and from slice 4
 * "1 draft · 2 rules" (red) or "Still true? · 104 days" (amber), to the mockup's tiles.
 */
export function deptTileLine(kept: boolean, rules: number, more: { draft?: boolean; staleDays?: number | null } = {}): string {
  const r = `${rules} rule${rules === 1 ? "" : "s"}`;
  if (more.draft) return `1 draft · ${r}`;
  if (kept && more.staleDays != null) return `Still true? · ${more.staleDays} days`;
  return `${kept ? "Kept" : "Not written"} · ${r}`;
}

/** "Read by Sloane (head) and 3 agents" / "Read by 2 agents" / "No agents here yet". */
export function readByLine(headName: string | null, others: number): string {
  const n = (k: number) => `${k} agent${k === 1 ? "" : "s"}`;
  if (headName) return others ? `Read by ${headName} (head) and ${n(others)}` : `Read by ${headName} (head)`;
  return others ? `Read by ${n(others)}` : "No agents here yet";
}

// ---- Proposed edits and Still true? (handbook slice 4). handbook_draft (an agent's report tool) stages a draft of any
// chapter but Products, its own department's page included; a kept section the owner hasn't kept or confirmed in 90
// days asks "Still true?", worked out here from the row's dates, never by a model.

/** The sections handbook_draft (and the handbook tool) take: every general section, and "dept", the agent's own department's page. */
export const DRAFT_IDS = [...SECTION_IDS, DEPT_SECTION] as const;
export const DRAFT_WORDS = `${SECTION_WORDS.replace(/\.$/, "")}; or dept (how your own department works).`;
export const isDraftId = (s: unknown): s is SectionId | typeof DEPT_SECTION => s === DEPT_SECTION || isSectionId(s);

/** Days after the last Keep or "Yes, still true" before a kept section asks Still true?. */
export const STILL_TRUE_DAYS = 90;
const DAY_MS = 864e5;

/** When the owner last looked at a kept row: the later of its Keep and its last "Yes, still true". */
export function lookedAt(r: Pick<BrandRow, "kept_at" | "checked_at" | "created_at">): number {
  const t = [r.kept_at, r.checked_at, r.kept_at ? null : r.created_at].map((x) => (x ? Date.parse(x) : NaN)).filter((n) => Number.isFinite(n));
  return t.length ? Math.max(...t) : NaN;
}

/** Whole days since the owner last looked at a kept row, when that is STILL_TRUE_DAYS or more; null otherwise (a draft or a row it can't date, too). */
export function staleDays(r: Pick<BrandRow, "state" | "kept_at" | "checked_at" | "created_at">, now: number): number | null {
  if (r.state !== "kept") return null;
  const at = lookedAt(r);
  if (!Number.isFinite(at)) return null;
  const days = Math.floor((now - at) / DAY_MS);
  return days >= STILL_TRUE_DAYS ? days : null;
}

/** True for a day after the owner taps "Yes, still true", for the mockup's "Confirmed today" line. */
export function confirmedLately(r: Pick<BrandRow, "checked_at">, now: number): boolean {
  if (!r.checked_at) return false;
  const at = Date.parse(r.checked_at);
  return Number.isFinite(at) && now - at >= 0 && now - at < DAY_MS;
}

/** The Still true? banner's line. */
export const stillTrueLine = (days: number) => `You haven’t looked at this in ${days} days.`;
export const CONFIRMED_LINE = `Confirmed today. Next check in ${STILL_TRUE_DAYS} days.`;

/** The general sections whose kept version asks Still true? now, with their days. */
export function staleSections(rows: readonly BrandRow[], now: number): Partial<Record<SectionId, { id: string; days: number }>> {
  const kept = keptRowsOf(rows);
  const out: Partial<Record<SectionId, { id: string; days: number }>> = {};
  for (const id of SECTION_IDS) {
    const r = kept[id];
    const d = r ? staleDays(r, now) : null;
    if (r && d != null && id !== "look") out[id] = { id: r.id, days: d };
  }
  return out;
}

/** A department's newest waiting draft, newer than its kept page, from its rows. */
export function deptDraftOf(rows: readonly BrandRow[]): BrandRow | null {
  const keptV = rows.filter((r) => r.state === "kept").reduce((m, r) => Math.max(m, r.version), 0);
  return rows.filter((r) => r.state === "draft" && r.version > keptV).sort((a, b) => b.version - a.version)[0] ?? null;
}

export type WaitingRow = { id: string; what: string; who: string; href: string; button: "Keep" | "Yes, still true"; at: string };

/**
 * Everything on the Handbook page's "Waiting for you", in the mockup's order: drafts to keep (general sections and
 * department pages) oldest first, then kept sections that ask Still true?, longest unlooked first.
 */
export function waitingList(
  drafts: Partial<Record<SectionId, BrandRow>>,
  depts: readonly { id: string; name: string; draft: BrandRow | null; stale: { id: string; days: number } | null }[],
  stale: Partial<Record<SectionId, { id: string; days: number }>>,
): WaitingRow[] {
  const keep = [
    ...waitingRows(drafts).map((w) => ({ id: w.id, what: w.what, who: w.who, href: w.href, button: "Keep" as const, at: drafts[w.section]?.created_at ?? "" })),
    ...depts.flatMap((d) => (d.draft ? [{ id: d.draft.id, what: `${flat(d.name)}: how we work`, who: whoDrafted(d.draft), href: deptHref(d.id), button: "Keep" as const, at: d.draft.created_at }] : [])),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const old = [
    ...SECTION_IDS.flatMap((id) => (stale[id] && !drafts[id] ? [{ id: stale[id]!.id, what: `${sectionOf(id).title}: still true?`, who: `Not looked at in ${stale[id]!.days} days`, href: handbookHref(id), button: "Yes, still true" as const, at: "", days: stale[id]!.days }] : [])),
    ...depts.flatMap((d) => (d.stale && !d.draft ? [{ id: d.stale.id, what: `${flat(d.name)}: still true?`, who: `Not looked at in ${d.stale.days} days`, href: deptHref(d.id), button: "Yes, still true" as const, at: "", days: d.stale.days }] : [])),
  ].sort((a, b) => b.days - a.days).map((r) => ({ id: r.id, what: r.what, who: r.who, href: r.href, button: r.button, at: r.at }));
  return [...keep, ...old];
}

/** Who made a draft, in words: "Drafted by Sam", "Written by a person", "Drafted by Claude". */
export function whoDrafted(r: Pick<BrandRow, "source" | "made_by">): string {
  const by: Record<string, string> = { interview: "the interview", mcp: "Claude" };
  return r.source === "agent" ? `Drafted by ${r.made_by ?? "an agent"}` : r.source === "edit" ? "Written by a person" : `Drafted by ${by[r.source] ?? "OPERATOR"}`;
}

/** The Company page's line for handbook drafts that wait (Today), null when none do. */
export function handbookNeedLine(n: number): string | null {
  return n > 0 ? `${n} handbook edit${n === 1 ? "" : "s"} wait${n === 1 ? "s" : ""} for you.` : null;
}

/** handbook_draft's fields for a department page: JSON, checked as a department page (shape, caps, no links). */
export function readDeptDraft(raw: unknown): { fields: Fields } | { problem: string } {
  let v: unknown;
  try { v = JSON.parse(String(raw ?? "")); } catch { return { problem: "the fields must be JSON" }; }
  return checkDeptPage(v);
}
