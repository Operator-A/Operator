// Drafting a job (docs/job-maps.md, jobs slice 4b, decided 2026-12-13). Pure rules, tested by check:job-drafts: the caps,
// reading a model's reply, and cleaning any draft (one a reply in the New job chat hands back, core/job-chat-rules.ts, or one
// a member's Claude sends through draft_job) before anyone sees it. A draft is a model's words, stored as data: it never runs, never grants a
// tool, and becomes a job only through the owner's own Save map, which reads it again through readMap like anything else.
import { isStepReport } from "@/core/job-report-rules";
import { BY_HAND, JOBMAP_CAPS, readMap, type Catalog, type JobMap } from "@/core/jobmap-rules";

export const JOB_DRAFT_CAPS = {
  /** What the owner may type to describe a job. */
  words: 1500,
  /** Steps in a draft: fewer than a map may hold, so it stays easy to check. */
  steps: 12,
  /** A draft not used in this many days is no longer offered. */
  days: 14,
} as const;
/**
 * What a draft wanted that OPERATOR has no tool for (problems feed slice 2, docs/problems.md, decided 2026-12-16): a tool or
 * action id that isn't in the catalog, a step kind it doesn't know, or the few words a reply put on an owner's step it made
 * because nothing listed could do it. A model's words, cleaned to a short name, kept on the draft as data and only counted.
 */
export const WANTED_CAPS = { perDraft: 12, chars: 60 } as const;
/** `key` is the step's key when the reply gave one, so a renamed step is still the same step. */
export interface Wanted { name: string; step: string; key?: string }

const NO_LINKS_W = /https?:\/\/\S+|www\.\S+|\S+@\S+\.\S+|\+?\d[\d\s().-]{7,}\d/g;
/** A wanted tool's name: lower case letters, digits and spaces, no links, addresses or numbers like phones; null if too short. */
export function wantedName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const n = v.replace(NO_LINKS_W, " ").toLowerCase().replace(/[_-]+/g, " ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, WANTED_CAPS.chars).trim();
  return n.length >= 3 ? n : null;
}

/** Two lists of wanted tools as one: each name once (the earlier kept), at most WANTED_CAPS.perDraft. */
export function mergeWanted(had: unknown, add: readonly Wanted[]): Wanted[] {
  const out: Wanted[] = [];
  for (const w of [...(Array.isArray(had) ? had : []), ...add] as { name?: unknown; step?: unknown; key?: unknown }[]) {
    const name = wantedName(w?.name);
    if (!name || out.some((x) => x.name === name)) continue;
    out.push({ name, step: typeof w?.step === "string" ? w.step.replace(NO_LINKS_W, "").slice(0, 80) : "", ...(typeof w?.key === "string" && w.key ? { key: w.key.slice(0, 60) } : {}) });
    if (out.length >= WANTED_CAPS.perDraft) break;
  }
  return out;
}

/**
 * A draft's wanted tools after a reply handed back a map: each reply writes the whole map again and may word the same need
 * another way, so a step's new words replace its old ones, and a need goes when its step does. A step the reply said
 * nothing new about keeps what it had.
 */
export function wantedAfter(had: unknown, add: readonly Wanted[], steps: readonly { key: string; title: string }[]): Wanted[] {
  const stepOf = (w: Wanted) => steps.find((s) => s.key === w.key) ?? steps.find((s) => s.title === w.step);
  const said = new Set(add.map((w) => stepOf(w)?.key));
  return mergeWanted(mergeWanted(had, []).filter((w) => { const st = stepOf(w); return !!st && !said.has(st.key); }), add);
}

export const DRAFTER_NAME = "Job drafter";
/** The Job drafter's id starts with this (a step's doer starts with s_). */
export const DRAFTER_PREFIX = "jd_";
/** Models to draft with, best first; else the first ready one. */
export const DRAFT_MODELS: readonly string[] = ["claude-sonnet-5-6", "claude-haiku-5-5"];
export type DraftSource = "words" | "claude";
export const SOURCE_WORDS: Readonly<Record<DraftSource, string>> = { words: "Drafted from your words", claude: "Drafted by your Claude" };

/** What the owner typed: one block of plain text, at most JOB_DRAFT_CAPS.words characters. */
export function readWords(v: unknown): string {
  if (typeof v !== "string") return "";
  return v.replace(/\r\n/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").trim().slice(0, JOB_DRAFT_CAPS.words);
}

export interface DraftTool { id: string; label: string; detail: string; kind: "read" | "action" }

/** The first JSON object in a model's reply, or null. A reply that isn't one is a failed draft, never a job. */
export function parseDraftText(text: string | null | undefined): Record<string, unknown> | null {
  if (!text) return null;
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const v = JSON.parse(text.slice(start, end + 1)) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch { return null; }
}

/** A typed choice that only stands in for an earlier step's idea, like "Idea 1" or "Option B" (decided 2026-12-15). */
export const PLACEHOLDER = /^(?:idea|option|concept|choice|draft|version|angle|variant|headline|caption|pick)\s*#?\s*(?:\d{1,2}|[a-d])$/i;
const s = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const NO_LINKS = /https?:\/\/\S+|www\.\S+|\S+@\S+\.\S+|\+?\d[\d\s().-]{7,}\d/g;
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(NO_LINKS, "").slice(0, max) : v);

/**
 * Cleans a draft before anyone sees it, then reads it like the editor would. A step keeps only tools in the catalog that
 * only read (and, when `avail` is given, that the business has connected); a step whose action isn't one any agent may be
 * given, or isn't connected, becomes the owner's own step, and each such change is listed in `left`. Doers, teammates,
 * Check it first and any schedule are dropped: a draft is words, starts by hand, and only the owner's save grants.
 */
export function cleanDraft(raw: unknown, cat: Catalog, avail: ReadonlySet<string> | null, fallbackModel: string, opts: { maxSteps?: number; own?: ReadonlySet<string>; pictures?: readonly string[] } = {}): { map: JobMap; left: string[]; problems: string[]; wanted: Wanted[] } {
  const most = opts.maxSteps ?? JOB_DRAFT_CAPS.steps;
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const left: string[] = [];
  const wanted: Wanted[] = [];
  const want = (name: unknown, step: string, key: unknown) => { const n = wantedName(name); if (n) wanted.push({ name: n, step, ...(typeof key === "string" && key ? { key } : {}) }); };
  const ok = (t: string) => avail === null || avail.has(t);
  const labelOf = (t: string) => cat.tools[t]?.label ?? t;
  const list = (Array.isArray(r.steps) ? r.steps : []).slice(0, most);
  if (Array.isArray(r.steps) && r.steps.length > most) left.push(`Only the first ${most} steps were kept.`);
  const steps = list.map((x, i) => {
    const st = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const title = s(st.title, 80) || `Step ${i + 1}`;
    const base = { key: st.key, title, goesIn: "", comesOut: "", doneWhen: clean(s(st.doneWhen, 300), 300), waitsOn: Array.isArray(st.waitsOn) ? st.waitsOn : [] };
    const kind = st.kind;
    if (kind === "model" || kind === "action") {
      const tools = (Array.isArray(st.tools) ? st.tools : []).filter((t): t is string => typeof t === "string");
      const keep = tools.filter((t) => ["read", "calculate"].includes(cat.tools[t]?.kind ?? "") && ok(t));
      // a report tool a step ticks stays the owner's pick (every connector tool in jobs slice 2): a draft never adds one, and
      // a chat keeps the saved step's (keepReports), so one named here is dropped without a word
      const dropped = tools.filter((t) => !keep.includes(t) && !isStepReport(t));
      for (const t of dropped) if (!cat.tools[t]) want(t, title, st.key);
      if (dropped.length) left.push(`“${title}” can’t read ${dropped.map(labelOf).join(", ")} here, so it was taken off that step.`);
      const model = typeof st.model === "string" && cat.models.has(st.model) ? st.model : fallbackModel;
      const how = { model, tools: keep, instructions: clean(typeof st.instructions === "string" ? st.instructions.slice(0, 4000) : "", 4000) || title };
      if (kind === "action") {
        const action = typeof st.action === "string" ? st.action : "";
        if (cat.tools[action]?.kind === "action" && ok(action)) return { ...base, kind, ...how, action };
        if (!cat.tools[action]) want(action, title, st.key);
        left.push(cat.tools[action] ? `“${title}” needs ${labelOf(action)}, which ${cat.tools[action].kind === "action" ? "isn’t connected" : "an agent can’t be given"}, so it stays with you.` : `“${title}” needs something OPERATOR can’t do, so it stays with you.`);
        return { ...base, kind: "you", ask: "done", options: [], doneWhen: "You ticked done" };
      }
      return { ...base, kind, ...how, shape: st.shape === "list" ? "list" : "text", doneWhen: base.doneWhen || "It handed on what the step asks for" };
    }
    if (kind === "you") {
      // a reply's own words on an owner's step it made because no listed tool could do it
      want(st.needs, title, st.key);
      const options = (Array.isArray(st.options) ? st.options : []).map((o) => s(o, 60)).filter(Boolean).slice(0, 4);
      // a pick offers an earlier writing step's lines (decided 2026-12-15): named by `from`, or typed choices that only
      // stand in for that step's ideas ("Idea 1", "Option B"), which become `from` the last writing step it waits on
      const writers = list.slice(0, i).map((y) => (y && typeof y === "object" ? y : {}) as Record<string, unknown>).filter((y) => y.kind === "model" && typeof y.key === "string");
      const named = typeof st.from === "string" && writers.some((y) => y.key === st.from) ? st.from : "";
      const waits = Array.isArray(st.waitsOn) ? st.waitsOn : [];
      const stand = !named && options.length >= 2 && options.every((o) => PLACEHOLDER.test(o)) ? [...writers].reverse().find((y) => waits.includes(y.key))?.key as string | undefined : undefined;
      const from = st.ask === "pick" ? named || stand || "" : "";
      if (from) return { ...base, kind, ask: "pick", options: [], from, doneWhen: base.doneWhen || "You picked" };
      // an upload (decided 2026-12-15): a picture or PDF the owner adds each run, for later steps to use
      if (st.ask === "file") return { ...base, kind, ask: "file", options: [], doneWhen: "Your file is uploaded and checked" };
      const pick = st.ask === "pick" && options.length >= 2;
      return { ...base, kind, ask: pick ? "pick" : "done", options: pick ? options : [], doneWhen: pick ? "You picked" : "You ticked done" };
    }
    // a picture step (the job chat, decided 2026-12-20): on a picture model the business has a key for, the first ready one
    // when the reply named another; its doer is the owner's save, its cost is checked in code by readMap and preflight
    if (kind === "picture" && opts.pictures) {
      const pics = opts.pictures;
      if (!pics.length) {
        left.push(`“${title}” makes a picture, and no picture model has a key yet, so it stays with you. Add an OpenAI or AI Gateway key on Connections.`);
        return { ...base, kind: "you", ask: "done", options: [], doneWhen: "You ticked done" };
      }
      const model = typeof st.model === "string" && pics.includes(st.model) ? st.model : pics[0];
      const instructions = clean(typeof st.instructions === "string" ? st.instructions.slice(0, 1500) : "", 1500) || title;
      return { ...base, kind, model, instructions, size: st.size, count: st.count, doneWhen: "" };
    }
    // a step the map already had that a draft can't write (a video, code…) is put back as it was by keepOwnKinds
    if (!(typeof st.key === "string" && opts.own?.has(st.key))) { left.push(`“${title}” had no doer OPERATOR knows, so it stays with you.`); if (typeof kind === "string" && !["picture", "video", "code", "compare", "claude"].includes(kind)) want(kind, title, st.key); }
    return { ...base, kind: "you", ask: "done", options: [], doneWhen: "You ticked done" };
  });
  const budget = Number(r.budgetUsd);
  const { map, problems } = readMap({
    title: s(clean(r.title, 200), 80), why: s(clean(r.why, 600), 400), department: s(r.department, 40),
    budgetUsd: Number.isFinite(budget) && budget > 0 ? Math.min(budget, JOBMAP_CAPS.budgetUsd.start) : JOBMAP_CAPS.budgetUsd.start / 5,
    start: BY_HAND, steps,
  }, cat);
  return { map, left: [...new Set(left)].slice(0, 12), problems, wanted: mergeWanted([], wanted) };
}
