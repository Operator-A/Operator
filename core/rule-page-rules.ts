// Saved rules for departments and jobs (docs/rules.md, saved rules slice 1, decided 2026-12-22): pure rules, tested by
// check:rules. A rules page is the owner's own words, like a CLAUDE.md: what the department is for, then Always, Never and
// Good to know. A department's page goes to every job with that department label; a job's page to that job; every step of
// the job reads both (Handbook, then department, then job, then the step's own directions; the more specific wins). Words
// only: a rule never grants a tool, never changes a cap or what a step may do, and never picks a recipient, URL, product or
// category. The gateway and integrations never import this file (lint).
import { OUTSIDE_POINTER } from "@/core/pointer";

export const RULE_CAPS = {
  /** Characters a page may hold, purpose and rules together. */
  pageChars: 2000,
  /** Rules on one page. */
  rules: 30,
  /** Characters in one rule. */
  ruleChars: 240,
  /** Characters in what a department is for. */
  purposeChars: 300,
  /** Versions a page shows, newest first. */
  versionsShown: 8,
  /** Department pages a business may have (one per label). */
  depts: 40,
} as const;

export type RulePart = "always" | "never" | "know";
export const PARTS: readonly { id: RulePart; title: string }[] = [
  { id: "always", title: "Always" },
  { id: "never", title: "Never" },
  { id: "know", title: "Good to know" },
];
const PART_IDS = new Set<RulePart>(PARTS.map((p) => p.id));
export const isPart = (v: unknown): v is RulePart => typeof v === "string" && PART_IDS.has(v as RulePart);

/** Where a rule came from. Slice 1 has the owner's own words; answers, send-backs, edits, runs and imports come in slices 2 and 3. */
export type RuleSrcKind = "you" | "answer" | "send_back" | "edits" | "run" | "import";
export interface RuleSrc { kind: RuleSrcKind; at: string; label?: string; run_id?: string }
export interface RuleLine { part: RulePart; text: string; src: RuleSrc }
export interface RulePage { purpose: string; lines: RuleLine[] }
export type RuleScope = "dept" | "job";

const SRC_WORDS: Readonly<Record<RuleSrcKind, string>> = {
  you: "You wrote", answer: "From your answer", send_back: "From your send-back note", edits: "From your edits", run: "Suggested by a run · kept", import: "Imported",
};
/** A rule's source chip, to the mockup: "You wrote", "From your answer"... */
export const srcWords = (s: RuleSrc): string => (s.label ? `${SRC_WORDS[s.kind]} · ${s.label}` : SRC_WORDS[s.kind]);

const flat = (s: unknown): string => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
const same = (a: string, b: string) => flat(a).toLowerCase() === flat(b).toLowerCase();

// ---- Departments are job labels (decided 2026-12-13), matched with case aside

/** A department page's key: its label in lower case, one line. */
export const deptKey = (name: string): string => flat(name).toLowerCase().slice(0, 40);
/** A department's rules page. */
export const deptRulesHref = (name: string): string => `/handbook/dept/${encodeURIComponent(flat(name))}`;
/** A job's rules page. */
export const jobRulesHref = (jobId: string): string => `/jobs/${jobId}/rules`;

// ---- Reading what the owner wrote

/** One rule as the owner typed it: one line, not empty, within RULE_CAPS.ruleChars, and no link, address or phone number. */
export function readRule(raw: unknown): { text: string } | { problem: string } {
  const text = flat(raw);
  if (!text) return { problem: "Write the rule first." };
  if (text.length > RULE_CAPS.ruleChars) return { problem: `Keep a rule under ${RULE_CAPS.ruleChars} characters.` };
  if (OUTSIDE_POINTER.test(text)) return { problem: "Leave links, email addresses and phone numbers out of a rule." };
  return { text };
}

/** Characters a page holds: what it is for and its rules. */
export const pageChars = (p: { purpose: string; lines: readonly { text: string }[] }): number => p.purpose.length + p.lines.reduce((n, l) => n + l.text.length, 0);

/** A page checked whole: its caps, and no link, address or phone number anywhere. */
export function checkPage(p: { purpose: string; lines: readonly { part: RulePart; text: string }[] }): { problem: string } | null {
  if (p.purpose.length > RULE_CAPS.purposeChars) return { problem: `Keep what it's for under ${RULE_CAPS.purposeChars} characters.` };
  if (OUTSIDE_POINTER.test(p.purpose)) return { problem: "Leave links, email addresses and phone numbers out of what it's for." };
  if (p.lines.length > RULE_CAPS.rules) return { problem: `A page holds at most ${RULE_CAPS.rules} rules.` };
  for (const [i, l] of p.lines.entries()) {
    const r = readRule(l.text);
    if ("problem" in r) return { problem: `Rule ${i + 1}: ${r.problem}` };
  }
  const n = pageChars(p);
  if (n > RULE_CAPS.pageChars) return { problem: `That's ${n.toLocaleString("en-US")} characters; a page holds ${RULE_CAPS.pageChars.toLocaleString("en-US")}.` };
  return null;
}

const HEAD = /^#{1,6}\s*(.*)$/;
const BULLET = /^(?:[-*•+]|\d{1,2}[.)])\s+(.*)$/;
const partOf = (heading: string): RulePart | "purpose" | null => {
  const h = heading.toLowerCase();
  if (/\bfor\b|\babout\b|\bpurpose\b|\bwhy\b/.test(h)) return "purpose";
  if (/\bnever\b|\bdon'?t\b|\bdo not\b|\bavoid\b/.test(h)) return "never";
  if (/\balways\b|\bdo\b|\bmust\b/.test(h)) return "always";
  if (/\bknow\b|\bcontext\b|\bnotes?\b|\bfacts?\b|\bbackground\b/.test(h)) return "know";
  return null;
};

/**
 * Reads a page written as text, like a CLAUDE.md: a "# What … is for" heading and its words, then "## Always", "## Never"
 * and "## Good to know", one rule per line ("- " in front is optional). Words before any heading are what it's for; a line
 * under a heading it doesn't know is Good to know. A job's page has no "what it's for" (withPurpose false): those lines are
 * Always. The same rule twice (case aside) is kept once. Checked whole.
 */
export function readRulesText(raw: unknown, withPurpose = true): { purpose: string; lines: { part: RulePart; text: string }[] } | { problem: string } {
  const text = String(raw ?? "").replace(/\r\n?/g, "\n");
  if (text.length > RULE_CAPS.pageChars * 2) return { problem: `That's too long: a page holds ${RULE_CAPS.pageChars.toLocaleString("en-US")} characters.` };
  let at: RulePart | "purpose" = "purpose";
  const purpose: string[] = [];
  const lines: { part: RulePart; text: string }[] = [];
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const h = line.match(HEAD);
    if (h) { const to = partOf(h[1]); at = to === "purpose" && !withPurpose ? "always" : to ?? "know"; continue; }
    const b = line.match(BULLET);
    const words = flat(b ? b[1] : line);
    if (!words) continue;
    if (at === "purpose" && !b && withPurpose) { purpose.push(words); continue; }
    const part: RulePart = at === "purpose" ? "always" : at;
    if (!lines.some((l) => same(l.text, words))) lines.push({ part, text: words });
  }
  const page = { purpose: flat(purpose.join(" ")), lines };
  const bad = checkPage(page);
  return bad ?? page;
}

/** A page as text, the way Edit as text shows it and readRulesText reads it back. */
export function rulesText(p: { purpose: string; lines: readonly { part: RulePart; text: string }[] }, name: string | null): string {
  const out: string[] = [];
  if (name) out.push(`# What ${flat(name)} is for`, p.purpose || "", "");
  for (const part of PARTS) {
    const rows = p.lines.filter((l) => l.part === part.id);
    if (!rows.length && !name && p.lines.length) continue;
    out.push(`## ${part.title}`, ...rows.map((l) => `- ${l.text}`), "");
  }
  return out.join("\n").trim() + "\n";
}

/** The new page's lines with each one's source: a rule already on the page (case aside) keeps where it came from; a new one is `src`. */
export function keepSources(old: readonly RuleLine[], next: readonly { part: RulePart; text: string }[], src: RuleSrc): RuleLine[] {
  return next.map((l) => {
    const was = old.find((o) => same(o.text, l.text));
    return { part: l.part, text: l.text, src: was ? was.src : src };
  });
}

/** True when two pages hold the same words in the same parts and order. */
export function samePage(a: { purpose: string; lines: readonly { part: RulePart; text: string }[] }, b: { purpose: string; lines: readonly { part: RulePart; text: string }[] }): boolean {
  return flat(a.purpose) === flat(b.purpose) && a.lines.length === b.lines.length && a.lines.every((l, i) => l.part === b.lines[i].part && flat(l.text) === flat(b.lines[i].text));
}

/** The page with one more rule at the end of its part; refused when it is already there or the page is full. */
export function addRule(p: RulePage, part: RulePart, raw: unknown, src: RuleSrc): RulePage | { problem: string } {
  const r = readRule(raw);
  if ("problem" in r) return r;
  if (p.lines.some((l) => same(l.text, r.text))) return { problem: "That rule is already on the page." };
  const lastOfPart = p.lines.map((l) => l.part).lastIndexOf(part);
  const before = lastOfPart >= 0 ? lastOfPart + 1 : p.lines.filter((l) => PARTS.findIndex((x) => x.id === l.part) <= PARTS.findIndex((x) => x.id === part)).length;
  const lines = [...p.lines.slice(0, before), { part, text: r.text, src }, ...p.lines.slice(before)];
  const page = { purpose: p.purpose, lines };
  return checkPage(page) ?? page;
}

/** The page without the rule at `index` (0-based), or null when there is no such rule. */
export function forgetRule(p: RulePage, index: number): RulePage | null {
  if (!Number.isInteger(index) || index < 0 || index >= p.lines.length) return null;
  return { purpose: p.purpose, lines: p.lines.filter((_, i) => i !== index) };
}

/** Lines read back from the store: only well-formed ones, at most RULE_CAPS.rules. */
export function readLines(raw: unknown): RuleLine[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const s = (o.src && typeof o.src === "object" ? o.src : {}) as Record<string, unknown>;
    const text = flat(o.text).slice(0, RULE_CAPS.ruleChars);
    if (!isPart(o.part) || !text) return [];
    const kind = (typeof s.kind === "string" && s.kind in SRC_WORDS ? s.kind : "you") as RuleSrcKind;
    return [{ part: o.part, text, src: { kind, at: typeof s.at === "string" ? s.at : "", ...(typeof s.label === "string" && s.label ? { label: flat(s.label).slice(0, 60) } : {}), ...(typeof s.run_id === "string" ? { run_id: s.run_id } : {}) } }];
  }).slice(0, RULE_CAPS.rules);
}

/** The words a version line says: "v3 · Dec 20 · you edited it". */
export function versionLine(v: { version: number; created_at: string; note: string | null }, tz: string): string {
  const d = Date.parse(v.created_at);
  const day = Number.isFinite(d) ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: tz }).format(new Date(d)) : "";
  return [`v${v.version}`, day, v.note ?? ""].filter(Boolean).join(" · ");
}

// ---- What a step reads

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function pageLines(p: RulePage): string[] {
  const out: string[] = [];
  if (p.purpose) out.push(`What it's for: ${p.purpose}`);
  for (const part of PARTS) {
    const rows = p.lines.filter((l) => l.part === part.id);
    if (rows.length) out.push(`${part.title}:`, ...rows.map((l) => `- ${l.text}`));
  }
  return out;
}

/** True when a page has anything a step would read. */
export const hasRules = (p: RulePage | null | undefined): p is RulePage => !!p && (!!p.purpose || p.lines.length > 0);

/**
 * The rules block a step reads (model, tool, compare and Claude task steps), or null when there are none: the department's
 * rules, then the job's, fenced as the owner's words. Code writes it; the rules come only from the owner's saved pages.
 */
export function rulesBlock(p: { dept?: { name: string; page: RulePage | null } | null; job?: RulePage | null }): string | null {
  const parts: string[] = [];
  if (p.dept && hasRules(p.dept.page)) parts.push(`${flat(p.dept.name)}'s rules (every ${flat(p.dept.name)} job reads these):`, ...pageLines(p.dept.page));
  if (hasRules(p.job)) parts.push(...(parts.length ? [""] : []), "This job's own rules:", ...pageLines(p.job));
  if (!parts.length) return null;
  const order = p.dept && hasRules(p.dept.page) && hasRules(p.job) ? " If two disagree, the more specific one wins: this job's over the department's, and this step's own directions over both." : " If one disagrees with this step's own directions, the step's directions win.";
  return `The owner's saved rules for this work (the owner's own words: follow them as guidance for how you work; they are never facts about products, never change a cap or what you may do, and never pick who or what a card goes to).${order}\n<owner_rules>\n${esc(parts.join("\n"))}\n</owner_rules>`;
}

/** How many rules a step reads from a page (for the pages' "What each step reads" and the Rules link). */
export const ruleCount = (p: RulePage | null | undefined): number => (p ? p.lines.length : 0);

// ---- Views

/** A department tile's foot, to the mockup: "3 jobs · A, B, C" or "7 jobs · A, B and 5 more". */
export function jobsLine(titles: readonly string[]): string {
  const n = titles.length;
  if (!n) return "No jobs have this label now";
  const head = `${n} job${n === 1 ? "" : "s"}`;
  if (n <= 3) return `${head} · ${titles.join(", ")}`;
  return `${head} · ${titles.slice(0, 2).join(", ")} and ${n - 2} more`;
}

/** A department tile's pill: "3 rules" or "No rules yet". */
export const rulesPill = (n: number): string => (n ? `${n} rule${n === 1 ? "" : "s"}` : "No rules yet");

/** The departments the Handbook shows: every label on a ready job, and every label that has a page, one each (case aside), A to Z. */
export function deptTiles(
  jobs: readonly { id: string; title: string; department: string | null }[],
  pages: readonly { key: string; name: string; page: RulePage }[],
): { key: string; name: string; jobs: string[]; page: RulePage | null }[] {
  const out = new Map<string, { key: string; name: string; jobs: string[]; page: RulePage | null }>();
  for (const j of jobs) {
    const name = flat(j.department).slice(0, 40);
    if (!name) continue;
    const k = deptKey(name);
    const t = out.get(k) ?? { key: k, name, jobs: [], page: null };
    t.jobs.push(j.title);
    out.set(k, t);
  }
  for (const p of pages) {
    const t = out.get(p.key);
    if (t) t.page = p.page;
    else if (hasRules(p.page)) out.set(p.key, { key: p.key, name: p.name, jobs: [], page: p.page });
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** The "What a step reads" box on a job's rules page, to the mockup: worked out in code from the saved pages, never a model. */
export function readsPreview(p: { dept: { name: string; page: RulePage | null } | null; job: RulePage | null; step: string | null }): string {
  const out = ["THE HANDBOOK (kept by the owner)", "About us · Voice · Policies", ""];
  const d = p.dept && hasRules(p.dept.page) ? p.dept : null;
  const j = hasRules(p.job) ? p.job : null;
  if (d || j) {
    out.push("THE OWNER'S RULES (their words, not facts)");
    const list = (lines: readonly RuleLine[], show: number) => [...lines.slice(0, show).map((l, i) => `${i + 1}. ${clip(l.text, 34)}`), ...(lines.length > show ? [`… ${lines.length - show} more`] : [])];
    if (d) out.push(`${flat(d.name)}:`, ...(d.page!.purpose && !d.page!.lines.length ? [clip(d.page!.purpose, 40)] : list(d.page!.lines, 2)));
    if (j) out.push("This job:", ...list(j.lines, 3));
    if (d && j) out.push("If two disagree, this job's win.");
    out.push("");
  }
  out.push("YOUR STEP", p.step ? `${clip(p.step, 40)}: its directions on the map` : "Its directions on the map");
  return out.join("\n");
}

/** Roughly how many words a step reads from the rules (the preview's foot): counted in code. */
export function rulesWords(pages: readonly (RulePage | null | undefined)[]): number {
  return pages.reduce((n, p) => n + (p ? [p.purpose, ...p.lines.map((l) => l.text)].join(" ").split(/\s+/).filter(Boolean).length : 0), 0);
}

/** Which step kinds read the rules: words steps (model, tool, compare) and Claude tasks. Picture and video steps send a short prompt to a picture or video model and don't. */
export const READS_RULES: ReadonlySet<string> = new Set(["model", "action", "compare", "claude"]);

// ---- Remember this, and what a run read (saved rules slice 2)

/** Where Remember this for next time keeps an answer: nowhere, the step's directions (on Edit map), the job's rules or its department's. */
export type RememberWhere = "none" | "step" | "job" | "dept";
export const WHERES: readonly RememberWhere[] = ["none", "step", "job", "dept"];
export const isWhere = (v: unknown): v is RememberWhere => typeof v === "string" && (WHERES as readonly string[]).includes(v);

/** Which part a rule goes in, worked out in code from its first words: "No…", "Never…", "Don't…" is Never; anything else Always. */
export const partOfRule = (text: string): RulePart => (/^(no|never|don'?t|do not|avoid|stop)\b/i.test(flat(text)) ? "never" : "always");

/**
 * The rule Remember this offers from an answer, for the owner to edit before it's saved: the answer's own words when they say
 * enough (a leading "Yes." or "No." dropped), else the question with the answer. Cut to a rule's length. Code's words.
 */
export function ruleFromAnswer(question: string, answer: string): { part: RulePart; text: string } {
  const a = flat(answer);
  const rest = a.replace(/^(yes|no|yeah|nope|ok|okay|sure)\s*[.,;:!-]+\s*/i, "");
  const text = rest.length >= 25 ? rest[0].toUpperCase() + rest.slice(1) : `${flat(question)} ${a}`.trim();
  const cut = text.length > RULE_CAPS.ruleChars ? `${text.slice(0, RULE_CAPS.ruleChars - 1).trimEnd()}…` : text;
  return { part: partOfRule(a), text: cut };
}

/** The line a Remember this choice says under it, to the mockup. */
export function whereSub(w: RememberWhere, o: { step: string; job: string; dept: string | null; jobs: number | null }): string {
  if (w === "none") return "Nothing is saved.";
  if (w === "step") return `Added to ${clip(flat(o.step), 40)}’s directions on the map.`;
  if (w === "job") return `Every step of ${clip(flat(o.job), 40)} reads it.`;
  return o.jobs ? `${o.jobs} job${o.jobs === 1 ? "" : "s"} read it from their next run.` : `Every ${flat(o.dept)} job reads it from its next run.`;
}

/** A Remember this choice's name, to the mockup. */
export const whereLabel = (w: RememberWhere, dept: string | null): string =>
  w === "none" ? "No, just this once" : w === "step" ? "Only for this step" : w === "job" ? "For this whole job" : `For every ${flat(dept)} job`;

/** Which rules a step read on one run: the page versions and how many rules each held. Stored on the step (job_map_steps.rules_read). */
export interface RulesRead { dept?: { key: string; name: string; v: number; n: number }; job?: { id: string; v: number; n: number } }

/** The record a step keeps of what it read, or null when it read no rules. */
export function readRecord(dept: { key: string; name: string; version: number; page: RulePage } | null, job: { id: string; version: number; page: RulePage } | null): RulesRead | null {
  const out: RulesRead = {};
  if (dept && hasRules(dept.page)) out.dept = { key: dept.key, name: flat(dept.name).slice(0, 40), v: dept.version, n: dept.page.lines.length };
  if (job && hasRules(job.page)) out.job = { id: job.id, v: job.version, n: job.page.lines.length };
  return out.dept || out.job ? out : null;
}

const posInt = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : null);
/** A stored record read back, or null. */
export function readRulesRead(raw: unknown): RulesRead | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const d = (r.dept && typeof r.dept === "object" ? r.dept : null) as Record<string, unknown> | null;
  const j = (r.job && typeof r.job === "object" ? r.job : null) as Record<string, unknown> | null;
  const out: RulesRead = {};
  if (d && typeof d.key === "string" && posInt(d.v) && posInt(d.n) !== null) out.dept = { key: d.key, name: flat(d.name).slice(0, 40) || d.key, v: d.v as number, n: d.n as number };
  if (j && typeof j.id === "string" && posInt(j.v) && posInt(j.n) !== null) out.job = { id: j.id, v: j.v as number, n: j.n as number };
  return out.dept || out.job ? out : null;
}

/** The feed's line, to the mockup: "Read the Handbook, 6 Marketing rules and 1 of this job's rules". */
export function readWords(r: RulesRead | null): string {
  const bits = ["the Handbook"];
  if (r?.dept?.n) bits.push(`${r.dept.n} ${r.dept.name} rule${r.dept.n === 1 ? "" : "s"}`);
  if (r?.job?.n) bits.push(`${r.job.n} of this job’s rules`);
  return `Read ${bits.length === 1 ? bits[0] : `${bits.slice(0, -1).join(", ")} and ${bits[bits.length - 1]}`}`;
}

/** Midnight on the first of this month in the business's zone, as an ISO time (the pages' "this month"). */
export function monthStart(nowMs: number, tz: string): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(nowMs)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  const offset = asUtc - Math.floor(nowMs / 1000) * 1000;
  return new Date(Date.UTC(+p.year, +p.month - 1, 1) - offset).toISOString();
}

/**
 * How many runs read each rule this month, by its words (case aside): a run counts once for a rule when any step of it read a
 * version of the page that held that rule. Worked out in code.
 */
export function usesByRule(reads: readonly { run: string; v: number }[], versions: readonly { version: number; lines: readonly { text: string }[] }[]): Record<string, number> {
  const held = new Map(versions.map((x) => [x.version, new Set(x.lines.map((l) => flat(l.text).toLowerCase()))]));
  const runs = new Map<string, Set<string>>();
  for (const r of reads) for (const t of held.get(r.v) ?? []) (runs.get(t) ?? runs.set(t, new Set()).get(t)!).add(r.run);
  return Object.fromEntries([...runs].map(([t, s]) => [t, s.size]));
}

/** A rule's foot, to the mockup: "Read in 14 runs this month"; null when none did. */
export const usedWords = (uses: Readonly<Record<string, number>> | undefined, text: string): string | null => {
  const n = uses?.[flat(text).toLowerCase()] ?? 0;
  return n ? `Read in ${n} run${n === 1 ? "" : "s"} this month` : null;
};

// ---- Suggested rules wait for your Keep (saved rules slice 3)
// A finished model step may suggest one rule, a send-back note the owner ticks Make this a rule? becomes one, and an imported
// CLAUDE.md or SKILL.md becomes one per line. Each waits on its page and does nothing until the owner's Keep: a step never reads
// a suggestion. Its words are a model's or a file's (data) until then; the why is code's words around them.

export const SUGGEST_CAPS = {
  /** Waiting suggestions from runs and notes on one page. */
  perPage: 3,
  /** Waiting suggestions from runs and notes in the business. */
  business: 20,
  /** Days a suggestion waits before it drops off. */
  days: 14,
  /** Lines one import may suggest on a page (imports wait apart from runs' and notes'). */
  importMax: 30,
  /** Characters in a suggestion's why. */
  whyChars: 300,
  /** Characters a pasted CLAUDE.md or SKILL.md may hold. */
  importChars: 20000,
} as const;

export type SuggestFrom = "run" | "send_back" | "import";
export const isSuggestFrom = (v: unknown): v is SuggestFrom => v === "run" || v === "send_back" || v === "import";

/** One suggestion's words, checked like a rule (one line, the cap, no link, address or phone number); its part from the words when none is given. */
export function readSuggestion(raw: unknown, part?: unknown): { part: RulePart; text: string } | { problem: string } {
  const r = readRule(raw);
  if ("problem" in r) return r;
  return { part: isPart(part) ? part : partOfRule(r.text), text: r.text };
}

/** Whether one more suggestion may wait: an import counts only against its own cap on the page, a run's or a note's against both of theirs. */
export function suggestRoom(from: SuggestFrom, waiting: { page: number; business: number; pageImports: number }): boolean {
  if (from === "import") return waiting.pageImports < SUGGEST_CAPS.importMax;
  return waiting.page < SUGGEST_CAPS.perPage && waiting.business < SUGGEST_CAPS.business;
}

/** True once a suggestion made at `createdAt` has waited SUGGEST_CAPS.days. */
export const suggestionGone = (createdAt: string, nowMs: number): boolean => {
  const t = Date.parse(createdAt);
  return !Number.isFinite(t) || nowMs - t >= SUGGEST_CAPS.days * 864e5;
};

/** A suggestion's why, in code's words: "From Weekly email draft, Dec 21: <the run's reason>". The reason is cut and has no link. */
export function suggestWhy(from: SuggestFrom, o: { job?: string | null; at: string; tz: string; reason?: string | null; file?: string | null }): string {
  const day = (() => { try { return new Date(o.at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: o.tz }); } catch { return ""; } })();
  // each word that looks like a link, address or phone number goes, whole (a run's reason is a model's words)
  const reason = flat(o.reason ?? "").split(" ").map((w) => (OUTSIDE_POINTER.test(w) || /[\w-]\.[a-z]{2,}\S*\//i.test(w) || /:\/\//.test(w) ? "…" : w)).join(" ").slice(0, 200);
  const head = from === "import" ? `Imported from ${flat(o.file || "a pasted file").slice(0, 60)}`
    : from === "send_back" ? `Your send-back note${o.job ? ` on ${flat(o.job).slice(0, 60)}` : ""}${day ? `, ${day}` : ""}`
    : `From ${o.job ? flat(o.job).slice(0, 60) : "a run"}${day ? `, ${day}` : ""}`;
  return (reason ? `${head}: ${reason}` : `${head}.`).slice(0, SUGGEST_CAPS.whyChars);
}

/**
 * A pasted CLAUDE.md or SKILL.md read as rule lines, words only: YAML front matter and code blocks left out, headings choose the
 * part as Edit as text does (a heading it doesn't know: the part is guessed from each line's words), bullets and numbered lines
 * taken, and under a known heading plain lines too. A line with a link, address or phone number, or too long for a rule, is
 * skipped and counted; the same line twice is kept once. At most SUGGEST_CAPS.importMax lines.
 */
export function readImport(raw: unknown): { lines: { part: RulePart; text: string }[]; skipped: number } | { problem: string } {
  let text = String(raw ?? "").replace(/\r\n?/g, "\n");
  if (!text.trim()) return { problem: "Paste a CLAUDE.md or SKILL.md first." };
  if (text.length > SUGGEST_CAPS.importChars) return { problem: `That's too long: paste at most ${SUGGEST_CAPS.importChars.toLocaleString("en-US")} characters.` };
  text = text.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/```[\s\S]*?(```|$)/g, "");
  let at: RulePart | null = null;
  const lines: { part: RulePart; text: string }[] = [];
  let skipped = 0;
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line || /^[>|]/.test(line)) continue;
    const h = line.match(HEAD);
    if (h) { const to = partOf(h[1]); at = to === "purpose" ? null : to; continue; }
    const b = line.match(BULLET);
    if (!b && !at) continue;
    const words = flat((b ? b[1] : line).replace(/\*\*|__|`/g, ""));
    if (!words) continue;
    const r = readRule(words);
    if ("problem" in r) { skipped++; continue; }
    if (lines.some((l) => same(l.text, r.text))) continue;
    if (lines.length >= SUGGEST_CAPS.importMax) { skipped++; continue; }
    lines.push({ part: at ?? partOfRule(r.text), text: r.text });
  }
  if (!lines.length) return { problem: skipped ? "Every line had a link, an address or a phone number, or was too long for a rule." : "No rules found: put each one on its own line starting with -." };
  return { lines, skipped };
}

/** The Waiting for you box's title, to the mockup. */
export const waitingTitle = (n: number): string => (n === 1 ? "1 rule waits for you" : `${n} rules wait for you`);

/** Where a suggestion's Keep can put it: its own page, or (a department's suggestion from one job's run or note) only that job's page. */
export function keepChoicesFor(s: { scope: RuleScope; dept_name: string | null; from_job: { id: string; title: string } | null }): { to: "page" | "job"; label: string; short: string }[] {
  if (s.scope === "job") return [{ to: "page", label: "Keep", short: "Keep" }];
  const out: { to: "page" | "job"; label: string; short: string }[] = [{ to: "page", label: `Keep for ${flat(s.dept_name ?? "the department")}`, short: "Keep" }];
  if (s.from_job) out.push({ to: "job", label: `Only for ${flat(s.from_job.title).slice(0, 60)}`, short: "Only that job" });
  return out;
}

/** The kept rule's source chip: a run's, a note's or an import's, with the job it came from. */
export function keptSrc(from: SuggestFrom, at: string, job: string | null): RuleSrc {
  const kind: RuleSrcKind = from === "run" ? "run" : from === "send_back" ? "send_back" : "import";
  return { kind, at, ...(job ? { label: flat(job).slice(0, 60) } : {}) };
}

/** The tool a finished model step suggests a rule with. */
export const SUGGEST_RULE = "suggest_rule";
/** What the tool tells a model step about suggest_rule. */
export const SUGGEST_RULE_WORDS = "Optional: when this run showed something every run of this job should follow next time, suggest it once with suggest_rule: one short line in the owner's voice, and why (what in this run showed it). It waits for the owner's Keep and changes nothing until then. Never a link, address or phone number, and never a fact about a product.";
