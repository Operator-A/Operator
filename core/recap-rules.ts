// Run recaps (docs/run-recaps.md, slice 1, decided 2026-12-17): one screen per job run, made in code from the job's own
// steps. Each step kind says what it hands on, so code picks a block for it: picture and video steps a gallery, a compare
// step its two drafts and the pick, a tool step its cards as before and after, a list step its rows, the owner's own steps
// what they chose, and the numbers code copied from tools as tiles. No model designs the page. Every number on a recap comes
// from code (tool numbers code copied into a step's run, a code step, a number the owner typed, card and file counts, cost
// and time); a number inside a model's words stays words. Step outputs and card text are the agent's words and data: a
// recap never picks a recipient, URL, product or category, and the gateway and integrations never read it (lint). Pure, so
// `npm run check:recap` can test it without a database.
import { moneyWords, type JobStep } from "@/core/jobmap-rules";
import { labelOfField, unitOfField } from "@/core/goal-number-rules";

/** Caps in code: how much of each block a recap shows. */
export const RECAP_CAPS = {
  /** Number tiles under the headline. */
  tiles: 4,
  /** The headline, in characters. */
  headline: 220,
  /** Rows a list block shows before "and N more". */
  rows: 12,
  /** Changes (cards) a changes block shows before "and N more". */
  changes: 12,
  /** One before or after text, in characters. */
  text: 600,
  /** Fields one change shows. */
  fields: 4,
} as const;

/**
 * Keys a run keeps in agent_runs.metrics about itself, not numbers from a tool (core/runner.ts, core/built.ts). Everything
 * else in metrics is a number code copied from a tool's reply (out.numbers in core/runner.ts). check:recap fails when the
 * runner adds a key that isn't listed here.
 */
export const RUN_KEYS: ReadonlySet<string> = new Set([
  "long", "hops", "finished", "tool_calls", "playbook", "fell_back", "actions_staged", "actions_queued", "reports_sent", "spec_version",
]);

export type TileUnit = "usd" | "days" | "months" | "count" | "seconds" | "minutes";
export interface Tile { label: string; value: string; sub?: string; tone?: "good" | "bad" | "muted" }
export interface GalleryFile { id: string; name: string; kind: string; url: string | null; picked: boolean }
export interface ChangeField { label: string; before: string | null; after: string }
export interface Change { title: string; status: ChangeStatus; fields: ChangeField[] }
export type ChangeStatus = "applied" | "waiting" | "rejected" | "failed" | "preview" | "other";

export type RecapBlock =
  | { kind: "gallery"; n: number; step: string; title: string; files: GalleryFile[]; picked: number }
  | { kind: "compare"; n: number; step: string; title: string; a: { label: string; text: string }; b: { label: string; text: string }; picked: "a" | "b" | null }
  | { kind: "changes"; n: number; step: string; title: string; items: Change[]; more: number; counts: Record<ChangeStatus, number>; practice: boolean }
  | { kind: "list"; n: number; step: string; title: string; rows: string[]; more: number }
  | { kind: "choices"; items: { n: number; title: string; answer: string }[] }
  | { kind: "words"; n: number; step: string; title: string; text: string };

export interface StripStep { n: number; key: string; title: string; kind: JobStep["kind"]; state: string; line: string }
export interface Recap {
  headline: string;
  /** The step the headline came from (1-based number and title), or null when code wrote it. */
  from: { n: number; title: string } | null;
  tiles: Tile[];
  blocks: RecapBlock[];
  strip: StripStep[];
}

/** What a recap is made from: the run's map, its step rows, and what code read for them in one round. */
export interface RecapInput {
  map: readonly JobStep[];
  rows: readonly { key: string; idx: number; state: string; output: string | null; value: number | null; previews: unknown; action_ids: readonly string[]; agent_run_id: string | null; cost_usd: number; started_at: string | null; ended_at: string | null }[];
  practice: boolean;
  spentUsd: number;
  startedAt: string;
  endedAt: string | null;
  /** agent_runs.metrics by run id (each step's doer run). */
  metrics: Readonly<Record<string, unknown>>;
  /** The run's files by step key. */
  files: Readonly<Record<string, readonly { id: string; name: string; kind: string; url: string | null }[]>>;
  /** Approval cards by action id: their title, preview fields and status. */
  cards: Readonly<Record<string, { title: string; preview: unknown; status: string }>>;
  /** Model names by id, for compare labels. */
  models?: Readonly<Record<string, string>>;
}

/** Whether a run gets a recap: it ended (done or stopped). A running run opens on its map. */
export const hasRecap = (run: { state: string } | null | undefined) => !!run && run.state !== "running";

// ---- words

/** One line of a model's words: markdown marks, bullets and the DONE line taken off, cut in code. */
export function firstLine(text: string | null | undefined, max: number = RECAP_CAPS.headline): string {
  const lines = (text ?? "").replace(/\r\n/g, "\n").split("\n").map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").replace(/[*_`#>]/g, "").trim());
  const line = lines.find((l) => l && !/^(?:not\s+)?done\b[.:!]?\s*$/i.test(l)) ?? "";
  const cleaned = line.replace(/^done\b[.:!]?\s*/i, "").trim();
  return cleaned.length > max ? `${cleaned.slice(0, max - 1).trimEnd()}…` : cleaned;
}

/** A list step's rows: one per line, bullets taken off, blank and heading-only lines left out. */
export function listRows(text: string | null | undefined): string[] {
  return (text ?? "").replace(/\r\n/g, "\n").split("\n")
    .map((l) => l.trim())
    .filter((l) => /^(?:[-*•]|\d+[.)])\s+/.test(l))
    .map((l) => l.replace(/^(?:[-*•]|\d+[.)])\s+/, "").replace(/[*_`]/g, "").trim())
    .filter(Boolean);
}

// ---- numbers

/** A number in words for a tile, by its unit. Worked out in code. */
export function numberWords(v: number, unit: TileUnit): string {
  if (!Number.isFinite(v)) return "—";
  const round = (x: number, d: number) => (Math.abs(x) >= 1000 ? Math.round(x).toLocaleString("en-US") : String(Math.round(x * 10 ** d) / 10 ** d));
  if (unit === "usd") return `${v < 0 ? "−" : ""}$${Math.abs(v) >= 1000 ? Math.round(Math.abs(v)).toLocaleString("en-US") : Math.abs(v).toFixed(2)}`;
  if (unit === "months") return `${round(v, 1)} mo`;
  if (unit === "days") return `${round(v, 1)} days`;
  if (unit === "minutes") return `${round(v, 0)} min`;
  if (unit === "seconds") return v < 60 ? `${Math.round(v)} s` : `${Math.round(v / 60)} min`;
  return round(v, 2);
}

/** The tool numbers in a run's metrics: every finite number that isn't one of the run's own keys. */
export function toolNumbers(metrics: unknown): { key: string; value: number }[] {
  if (!metrics || typeof metrics !== "object" || Array.isArray(metrics)) return [];
  return Object.entries(metrics as Record<string, unknown>)
    .filter(([k, v]) => !RUN_KEYS.has(k) && typeof v === "number" && Number.isFinite(v))
    .map(([key, value]) => ({ key, value: value as number }));
}

/** How long a run took, in words. */
export function durationWords(startedAt: string, endedAt: string | null): string {
  const ms = Date.parse(endedAt ?? "") - Date.parse(startedAt);
  if (!Number.isFinite(ms) || ms < 0) return "";
  const min = ms / 60000;
  if (min < 1) return `${Math.max(1, Math.round(ms / 1000))} s`;
  if (min < 90) return `${Math.round(min)} min`;
  const h = min / 60;
  return h < 48 ? `${Math.round(h * 10) / 10} h` : `${Math.round(h / 24)} days`;
}

// ---- cards

// agent_actions.status (20261225090000_trust_levels.sql) as a card reads on a recap
const STATUS: Readonly<Record<string, ChangeStatus>> = {
  applied: "applied", partial: "applied",
  proposed: "waiting", approved: "waiting", executing: "waiting", scheduled: "waiting",
  rejected: "rejected", expired: "rejected", sent_back: "rejected", cancelled: "rejected",
  failed: "failed", refused: "failed",
};
export const changeStatus = (s: string): ChangeStatus => STATUS[s] ?? "other";
export const CHANGE_WORDS: Readonly<Record<ChangeStatus, string>> = { applied: "Applied", waiting: "Waiting on you", rejected: "Not used", failed: "Didn't go through", preview: "Would have", other: "Other" };

const cut = (s: string, n: number = RECAP_CAPS.text) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const label = (k: string) => { const s = k.replace(/_/g, " ").trim(); return s.charAt(0).toUpperCase() + s.slice(1); };

/**
 * A card's fields as before and after, from its preview (the words the card showed an approver): a list of
 * { field, before, after } becomes one field each; any other plain field is shown as its new value. "why" and empty
 * fields are left out. Words only: nothing here is read back by the gateway.
 */
export function changeFields(preview: unknown): ChangeField[] {
  if (!preview || typeof preview !== "object" || Array.isArray(preview)) return [];
  const out: ChangeField[] = [];
  for (const [k, v] of Object.entries(preview as Record<string, unknown>)) {
    if (out.length >= RECAP_CAPS.fields) break;
    if (k === "why" || k === "reason" || v == null) continue;
    if (Array.isArray(v)) {
      for (const x of v) {
        if (out.length >= RECAP_CAPS.fields) break;
        if (!x || typeof x !== "object") continue;
        const r = x as Record<string, unknown>;
        if (typeof r.after !== "string" && typeof r.after !== "number") continue;
        out.push({ label: typeof r.field === "string" ? cut(r.field, 60) : label(k), before: typeof r.before === "string" || typeof r.before === "number" ? cut(String(r.before)) : null, after: cut(String(r.after)) });
      }
      continue;
    }
    if (typeof v === "string" || typeof v === "number") {
      const text = String(v).trim();
      if (text) out.push({ label: label(k), before: null, after: cut(text) });
    }
  }
  return out;
}

/** A practice preview's lines ("field: value") as fields. */
function previewFields(lines: readonly string[]): ChangeField[] {
  return lines.slice(0, RECAP_CAPS.fields).map((l) => { const i = l.indexOf(": "); return i > 0 ? { label: label(l.slice(0, i)), before: null, after: cut(l.slice(i + 2)) } : { label: "", before: null, after: cut(l) }; });
}

// ---- the recap

const EMPTY_COUNTS = (): Record<ChangeStatus, number> => ({ applied: 0, waiting: 0, rejected: 0, failed: 0, preview: 0, other: 0 });
const NUMBER_UNIT = (u: string): TileUnit => (u === "usd" || u === "days" || u === "months" ? u : "count");

/** The recap of one run, made from its map and what its steps left. */
export function recapOf(p: RecapInput): Recap {
  const byKey = new Map(p.rows.map((r) => [r.key, r]));
  const blocks: RecapBlock[] = [];
  const choices: { n: number; title: string; answer: string }[] = [];
  const numberTiles: Tile[] = [];
  const seenNumbers = new Set<string>();
  let pictures = 0, cardsAll = 0, cardsApplied = 0, cardsWaiting = 0;
  // pictures the owner picked on a "choose" step, by the step they came from and their name
  const pickedFrom = new Map<string, Set<string>>();
  for (const s of p.map) {
    if (s.kind === "you" && s.ask === "choose" && s.from) {
      const names = new Set((p.files[s.key] ?? []).map((f) => f.name));
      pickedFrom.set(s.from, new Set([...(pickedFrom.get(s.from) ?? []), ...names]));
    }
  }
  let head: { n: number; title: string; text: string } | null = null;

  p.map.forEach((s, i) => {
    const n = i + 1;
    const r = byKey.get(s.key);
    if (!r) return;
    // numbers code copied from tools into this step's run
    if (r.agent_run_id) {
      for (const x of toolNumbers(p.metrics[r.agent_run_id])) {
        if (seenNumbers.has(x.key)) continue;
        seenNumbers.add(x.key);
        numberTiles.push({ label: labelOfField(x.key), value: numberWords(x.value, NUMBER_UNIT(unitOfField(x.key))), sub: `step ${n}` });
      }
    }
    if (s.kind === "code" && r.value != null) numberTiles.push({ label: s.title, value: numberWords(r.value, "count"), sub: s.unit ? `${s.unit} · worked out in code` : "worked out in code" });
    if (r.state !== "done" && r.state !== "holding" && r.state !== "yours" && r.state !== "blocked") return;

    if (s.kind === "picture" || s.kind === "video") {
      const files = (p.files[s.key] ?? []).filter((f) => f.kind === "picture" || f.kind === "video");
      if (files.length) {
        const chosen = pickedFrom.get(s.key) ?? new Set<string>();
        const view = files.map((f) => ({ id: f.id, name: f.name, kind: f.kind, url: f.url, picked: chosen.has(f.name) }));
        pictures += files.filter((f) => f.kind === "picture").length;
        blocks.push({ kind: "gallery", n, step: s.key, title: s.title, files: view, picked: view.filter((f) => f.picked).length });
      }
    } else if (s.kind === "compare") {
      const drafts = Array.isArray(r.previews) ? (r.previews as Record<string, unknown>[]) : [];
      const side = (t: string) => drafts.find((d) => d && d.tool === `compare:${t}`);
      const a = side("a"), b = side("b");
      if (a || b) {
        const text = (d: Record<string, unknown> | undefined) => (d && Array.isArray(d.lines) && typeof d.lines[0] === "string" ? cut(d.lines[0]) : "");
        const name = (d: Record<string, unknown> | undefined, fallback: string) => (d && typeof d.title === "string" ? p.models?.[d.title] ?? d.title : fallback);
        blocks.push({ kind: "compare", n, step: s.key, title: s.title, a: { label: name(a, s.model), text: text(a) }, b: { label: name(b, s.modelB), text: text(b) }, picked: r.value === 1 ? "a" : r.value === 2 ? "b" : null });
      }
      if (r.state === "done" && r.output) head = { n, title: s.title, text: r.output };
    } else if (s.kind === "action") {
      const counts = EMPTY_COUNTS();
      const items: Change[] = [];
      if (p.practice) {
        const previews = Array.isArray(r.previews) ? (r.previews as { title?: unknown; lines?: unknown }[]) : [];
        for (const pv of previews) {
          counts.preview++;
          items.push({ title: typeof pv.title === "string" ? cut(pv.title, 160) : s.title, status: "preview", fields: previewFields(Array.isArray(pv.lines) ? pv.lines.filter((l): l is string => typeof l === "string") : []) });
        }
      } else {
        for (const id of r.action_ids) {
          const c = p.cards[id];
          if (!c) continue;
          const st = changeStatus(c.status);
          counts[st]++;
          cardsAll++;
          if (st === "applied") cardsApplied++;
          if (st === "waiting") cardsWaiting++;
          items.push({ title: cut(c.title, 160), status: st, fields: changeFields(c.preview) });
        }
      }
      if (items.length) {
        // waiting first, so what needs the owner is at the top
        const order: ChangeStatus[] = ["waiting", "failed", "applied", "preview", "rejected", "other"];
        items.sort((x, y) => order.indexOf(x.status) - order.indexOf(y.status));
        blocks.push({ kind: "changes", n, step: s.key, title: s.title, items: items.slice(0, RECAP_CAPS.changes), more: Math.max(0, items.length - RECAP_CAPS.changes), counts, practice: p.practice });
      }
    } else if (s.kind === "you") {
      if (r.state === "done") {
        const answer = s.ask === "number" && r.value != null ? `${numberWords(r.value, "count")}${s.unit ? ` ${s.unit}` : ""}`
          : s.ask === "file" || s.ask === "choose" ? `${(p.files[s.key] ?? []).length || "A"} file${(p.files[s.key] ?? []).length === 1 ? "" : "s"}`
          : firstLine(r.output, 160) || "Done";
        choices.push({ n, title: s.title, answer });
        if (s.ask === "number" && r.value != null) numberTiles.push({ label: s.title, value: numberWords(r.value, "count"), sub: s.unit ? `${s.unit} · you typed it` : "you typed it" });
      }
    } else if ((s.kind === "model" || s.kind === "claude") && r.state === "done" && r.output) {
      const rows = s.kind === "model" && s.shape === "list" ? listRows(r.output) : [];
      if (rows.length) blocks.push({ kind: "list", n, step: s.key, title: s.title, rows: rows.slice(0, RECAP_CAPS.rows).map((x) => cut(x, 300)), more: Math.max(0, rows.length - RECAP_CAPS.rows) });
      head = { n, title: s.title, text: r.output };
    }
  });

  // the last model step's words, folded, under everything else
  if (head) {
    const h = head as { n: number; title: string; text: string };
    const s = p.map[h.n - 1];
    if (s && !(s.kind === "model" && s.shape === "list") && s.kind !== "compare") blocks.push({ kind: "words", n: h.n, step: s.key, title: s.title, text: h.text.slice(0, 8000) });
  }
  if (choices.length) blocks.push({ kind: "choices", items: choices });

  // tiles: numbers first, then counts code worked out, at most RECAP_CAPS.tiles
  const counts: Tile[] = [];
  if (cardsAll) counts.push({ label: "Cards", value: cardsWaiting ? String(cardsWaiting) : `${cardsApplied} / ${cardsAll}`, sub: cardsWaiting ? "waiting on you" : "applied", tone: cardsWaiting ? "bad" : "good" });
  if (pictures) counts.push({ label: "Pictures made", value: String(pictures), sub: (() => { const k = blocks.reduce((t, b) => t + (b.kind === "gallery" ? b.picked : 0), 0); return k ? `${k} picked` : undefined; })() });
  const took = durationWords(p.startedAt, p.endedAt);
  counts.push({ label: "Spent", value: moneyWords(p.spentUsd), ...(took ? { sub: took } : {}), tone: "muted" });
  const tiles = [...numberTiles.slice(0, RECAP_CAPS.tiles), ...counts].slice(0, RECAP_CAPS.tiles);

  const doneSteps = p.rows.filter((r) => r.state === "done").length;
  const headline = head ? firstLine((head as { text: string }).text) : "";
  const fallback = `${doneSteps} of ${p.map.length} steps done${cardsAll ? `, ${cardsApplied} of ${cardsAll} cards applied` : ""}.`;
  const strip: StripStep[] = p.map.map((s, i) => {
    const r = byKey.get(s.key);
    const took = r?.started_at && r.ended_at ? durationWords(r.started_at, r.ended_at) : "";
    const line = !r ? "not reached" : r.state === "done" ? [took, r.cost_usd > 0 ? moneyWords(r.cost_usd) : ""].filter(Boolean).join(" · ") || "done" : r.state === "yours" || r.state === "holding" ? "waiting on you" : r.state === "blocked" ? "blocked" : "not reached";
    return { n: i + 1, key: s.key, title: s.title, kind: s.kind, state: r?.state ?? "waiting", line };
  });
  return { headline: headline || fallback, from: headline && head ? { n: (head as { n: number }).n, title: (head as { title: string }).title } : null, tiles, blocks, strip };
}
