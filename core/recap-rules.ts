// Run recaps (docs/run-recaps.md, slice 1, decided 2026-12-17): one screen per job run, made in code from the job's own
// steps. Each step kind says what it hands on, so code picks a block for it: picture and video steps a gallery, a compare
// step its two drafts and the pick, a tool step its cards as before and after, a list step its rows, the owner's own steps
// what they chose, and the numbers code copied from tools as tiles. No model designs the page. Every number on a recap comes
// from code (tool numbers code copied into a step's run, a code step, a number the owner typed, card and file counts, cost
// and time); a number inside a model's words stays words. Step outputs and card text are the agent's words and data: a
// recap never picks a recipient, URL, product or category, and the gateway and integrations never read it (lint). Pure, so
// `npm run check:recap` can test it without a database.
import { readStoredSummary, type SummaryLine } from "@/core/run-summary-rules";
import { moneyWords, type JobStep } from "@/core/jobmap-rules";
import { labelOfField, unitOfField } from "@/core/goal-number-rules";
import { TREND, arrange, madeId, trendId, type RecapLayout } from "@/core/recap-layout-rules";
import { artifactLink, savedArtifacts, type SessionArtifact } from "@/core/claude-artifact-rules";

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
export interface Tile { label: string; value: string; sub?: string; tone?: "good" | "bad" | "muted";
  /** A number worth a card's room (clearer run cards, decided 2026-12-22): the owner picked it, or it moved against the last run. */
  keep?: boolean }
export interface GalleryFile { id: string; name: string; kind: string; url: string | null; picked: boolean }
export interface ChangeField { label: string; before: string | null; after: string }
export interface Change { title: string; status: ChangeStatus; fields: ChangeField[] }
export type ChangeStatus = "applied" | "waiting" | "rejected" | "failed" | "preview" | "other";

/** One point of a trend: a run's number, worked out in code. `now` is this run. */
export interface TrendPoint { at: string; day: string; v: number; value: string; now: boolean }
/** Every block has an id the owner's layout names: its step's key, `choices`, or `trend:<number key>`. */
export type RecapBlock = { id: string } & (
  | { kind: "gallery"; n: number; step: string; title: string; files: GalleryFile[]; picked: number }
  | { kind: "compare"; n: number; step: string; title: string; a: { label: string; text: string }; b: { label: string; text: string }; picked: "a" | "b" | null }
  | { kind: "changes"; n: number; step: string; title: string; items: Change[]; more: number; counts: Record<ChangeStatus, number>; practice: boolean }
  | { kind: "list"; n: number; step: string; title: string; rows: string[]; more: number }
  | { kind: "choices"; items: { n: number; title: string; answer: string }[] }
  | { kind: "words"; n: number; step: string; title: string; text: string }
  /** Claude task artifacts slice 2 (decided 2026-12-24): links to Claude artifacts a Claude task step's session published. */
  | { kind: "made"; n: number; step: string; title: string; items: SessionArtifact[] }
  | { kind: "trend"; key: string; label: string; unit: TileUnit; points: TrendPoint[] });

export interface StripStep { n: number; key: string; title: string; kind: JobStep["kind"]; state: string; line: string }
export interface Recap {
  headline: string;
  /** The run's short summary lines (clearer run cards slice 2) when the headline is its summary's, else null. */
  summary: SummaryLine[] | null;
  /** The step the headline came from (1-based number and title), or null when code wrote it. */
  from: { n: number; title: string } | null;
  /** Whether the headline is from the step the owner picked for it (slice 2's layout), not the last model step. */
  picked: boolean;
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
  /** What each Claude task step's session handed back as artifacts (agent_runs.claude_session->artifacts), by agent run id. */
  artifacts?: Readonly<Record<string, unknown>>;
  /** The run's files by step key. */
  files: Readonly<Record<string, readonly { id: string; name: string; kind: string; url: string | null }[]>>;
  /** Approval cards by action id: their title, preview fields and status. */
  cards: Readonly<Record<string, { title: string; preview: unknown; status: string }>>;
  /** Model names by id, for compare labels. */
  models?: Readonly<Record<string, string>>;
  /** The owner's layout (slice 2), cleaned when the map was saved. */
  layout?: RecapLayout | null;
  /** The run's saved short summary (job_map_runs.summary, clearer run cards slice 2), read in code here. */
  summary?: unknown;
  /** Earlier ended runs of the same job, oldest first, at most TREND.runs - 1: each run's numbers by key (slice 2). */
  history?: readonly { at: string; numbers: Readonly<Record<string, number>> }[];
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


// ---- numbers a run has (slice 2: the same keys across runs make trends)

export interface RunNumber { key: string; label: string; unit: TileUnit; value: number; n: number; from: "tool" | "code" | "you" }
const NUMBER_UNIT = (u: string): TileUnit => (u === "usd" || u === "days" || u === "months" ? u : "count");

/**
 * Every number a run has, by key, in step order: tool numbers code copied into a step's run (the first step that has a
 * key keeps it) and a code step's or your number step's value as `step:<key>`. Never a number from a model's words.
 */
export function runNumbers(map: readonly JobStep[], rows: readonly Pick<RecapInput["rows"][number], "key" | "state" | "value" | "agent_run_id">[], metrics: RecapInput["metrics"]): RunNumber[] {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const out = new Map<string, RunNumber>();
  map.forEach((s, i) => {
    const r = byKey.get(s.key);
    if (!r) return;
    if (r.agent_run_id) {
      for (const x of toolNumbers(metrics[r.agent_run_id])) {
        if (!out.has(x.key)) out.set(x.key, { key: x.key, label: labelOfField(x.key), unit: NUMBER_UNIT(unitOfField(x.key)), value: x.value, n: i + 1, from: "tool" });
      }
    }
    if (r.value != null && Number.isFinite(r.value) && r.state === "done" && (s.kind === "code" || (s.kind === "you" && s.ask === "number"))) {
      out.set(`step:${s.key}`, { key: `step:${s.key}`, label: s.title || `Step ${i + 1}`, unit: "count", value: r.value, n: i + 1, from: s.kind === "code" ? "code" : "you" });
    }
  });
  return [...out.values()];
}

/** A run's day for a chart's axis ("Dec 17"). */
export const dayWords = (iso: string) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : ""; };

/** Change against the last run that had the same number, in words ("▲ 0.3 vs last run"), or null. */
export function vsLast(now: number, before: number | undefined, unit: TileUnit): string | null {
  if (before == null || !Number.isFinite(before)) return null;
  const d = now - before;
  if (Math.abs(d) < 1e-9) return "same as last run";
  return `${d > 0 ? "▲" : "▼"} ${numberWords(Math.abs(d), unit)} vs last run`;
}

// ---- the recap

const EMPTY_COUNTS = (): Record<ChangeStatus, number> => ({ applied: 0, waiting: 0, rejected: 0, failed: 0, preview: 0, other: 0 });

/** The recap of one run, made from its map and what its steps left, arranged by the owner's layout when there is one. */
export function recapOf(p: RecapInput): Recap {
  const byKey = new Map(p.rows.map((r) => [r.key, r]));
  const layout = p.layout ?? null;
  const blocks: RecapBlock[] = [];
  const choices: { n: number; title: string; answer: string }[] = [];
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
  let picked: { n: number; title: string; text: string } | null = null;

  p.map.forEach((s, i) => {
    const n = i + 1;
    const r = byKey.get(s.key);
    if (!r) return;
    if (r.state !== "done" && r.state !== "holding" && r.state !== "yours" && r.state !== "blocked") return;
    const id = s.key;
    // the owner's headline step; a list step's first item, not the line above its list
    if (layout?.headline === s.key && r.state === "done" && r.output) picked = { n, title: s.title, text: (s.kind === "model" && s.shape === "list" ? listRows(r.output)[0] : undefined) ?? r.output };

    if (s.kind === "picture" || s.kind === "video") {
      const files = (p.files[s.key] ?? []).filter((f) => f.kind === "picture" || f.kind === "video");
      if (files.length) {
        const chosen = pickedFrom.get(s.key) ?? new Set<string>();
        const view = files.map((f) => ({ id: f.id, name: f.name, kind: f.kind, url: f.url, picked: chosen.has(f.name) }));
        pictures += files.filter((f) => f.kind === "picture").length;
        blocks.push({ id, kind: "gallery", n, step: s.key, title: s.title, files: view, picked: view.filter((f) => f.picked).length });
      }
    } else if (s.kind === "compare") {
      const drafts = Array.isArray(r.previews) ? (r.previews as Record<string, unknown>[]) : [];
      const side = (t: string) => drafts.find((d) => d && d.tool === `compare:${t}`);
      const a = side("a"), b = side("b");
      if (a || b) {
        const text = (d: Record<string, unknown> | undefined) => (d && Array.isArray(d.lines) && typeof d.lines[0] === "string" ? cut(d.lines[0]) : "");
        const name = (d: Record<string, unknown> | undefined, fallback: string) => (d && typeof d.title === "string" ? p.models?.[d.title] ?? d.title : fallback);
        blocks.push({ id, kind: "compare", n, step: s.key, title: s.title, a: { label: name(a, s.model), text: text(a) }, b: { label: name(b, s.modelB), text: text(b) }, picked: r.value === 1 ? "a" : r.value === 2 ? "b" : null });
      }
      if (r.state === "done" && r.output) head = { n, title: s.title, text: r.output };
    } else if (s.kind === "action") {
      const counts = EMPTY_COUNTS();
      const items: Change[] = [];
      if (p.practice) {
        // a proposal the safety check refused (changes list) was never a card: a recap leaves it out
        const previews = (Array.isArray(r.previews) ? (r.previews as { title?: unknown; lines?: unknown; refused?: unknown }[]) : []).filter((pv) => !pv.refused);
        for (const pv of previews) {
          counts.preview++;
          items.push({ title: typeof pv.title === "string" ? cut(pv.title, 160) : s.title, status: "preview", fields: previewFields(Array.isArray(pv.lines) ? pv.lines.filter((l): l is string => typeof l === "string") : []) });
        }
      } else {
        for (const aid of r.action_ids) {
          const c = p.cards[aid];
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
        blocks.push({ id, kind: "changes", n, step: s.key, title: s.title, items: items.slice(0, RECAP_CAPS.changes), more: Math.max(0, items.length - RECAP_CAPS.changes), counts, practice: p.practice });
      }
    } else if (s.kind === "you") {
      if (r.state === "done") {
        const answer = s.ask === "number" && r.value != null ? `${numberWords(r.value, "count")}${s.unit ? ` ${s.unit}` : ""}`
          : s.ask === "file" || s.ask === "choose" ? `${(p.files[s.key] ?? []).length || "A"} file${(p.files[s.key] ?? []).length === 1 ? "" : "s"}`
          : firstLine(r.output, 160) || "Done";
        choices.push({ n, title: s.title, answer });
      }
    } else if (s.kind === "model" || s.kind === "claude") {
      // a Claude task step's artifacts, checked again in code from the saved row; only links to claude.ai, built in code
      const made = s.kind === "claude" && r.state === "done" && r.agent_run_id ? savedArtifacts(p.artifacts?.[r.agent_run_id]) : [];
      if (made.length) blocks.push({ id: madeId(s.key), kind: "made", n, step: s.key, title: s.title, items: made });
      if (r.state !== "done" || !r.output) return;
      const rows = s.kind === "model" && s.shape === "list" ? listRows(r.output) : [];
      if (rows.length) blocks.push({ id, kind: "list", n, step: s.key, title: s.title, rows: rows.slice(0, RECAP_CAPS.rows).map((x) => cut(x, 300)), more: Math.max(0, rows.length - RECAP_CAPS.rows) });
      head = { n, title: s.title, text: r.output };
    }
  });

  // the last model step's words, folded, under everything else
  const last = head as { n: number; title: string; text: string } | null;
  if (last) {
    const s = p.map[last.n - 1];
    if (s && !(s.kind === "model" && s.shape === "list") && s.kind !== "compare") blocks.push({ id: s.key, kind: "words", n: last.n, step: s.key, title: s.title, text: last.text.slice(0, 8000) });
  }
  if (choices.length) blocks.push({ id: "choices", kind: "choices", items: choices });

  // numbers: the owner's picks (in their order), else every number the run has; each against the last run that had it
  const nums = runNumbers(p.map, p.rows, p.metrics);
  const numBy = new Map(nums.map((x) => [x.key, x]));
  const history = (p.history ?? []).slice(-(TREND.runs - 1));
  const before = (key: string) => { for (let k = history.length - 1; k >= 0; k--) { const v = history[k].numbers[key]; if (typeof v === "number" && Number.isFinite(v)) return v; } return undefined; };
  const shownNums = layout?.numbers ? layout.numbers.flatMap((x) => (numBy.has(x.key) ? [numBy.get(x.key)!] : [])) : nums;
  const numberTiles: Tile[] = shownNums.slice(0, RECAP_CAPS.tiles).map((x) => {
    const vs = vsLast(x.value, before(x.key), x.unit);
    return {
      label: x.label, value: numberWords(x.value, x.unit),
      sub: vs ?? (x.from === "tool" ? `step ${x.n}` : x.from === "code" ? "worked out in code" : "you typed it"),
      keep: !!layout?.numbers || (vs != null && vs !== "same as last run"),
    };
  });
  // trends: the owner's, else the first tool number; drawn only from TREND.min runs
  const trendKeys = layout?.numbers ? layout.numbers.filter((x) => x.trend).map((x) => x.key) : nums.filter((x) => x.from === "tool").slice(0, 1).map((x) => x.key);
  const trends: RecapBlock[] = trendKeys.flatMap((key) => {
    const x = numBy.get(key);
    if (!x) return [];
    const points: TrendPoint[] = [
      ...history.flatMap((h) => { const v = h.numbers[key]; return typeof v === "number" && Number.isFinite(v) ? [{ at: h.at, day: dayWords(h.at), v, value: numberWords(v, x.unit), now: false }] : []; }),
      { at: p.startedAt, day: dayWords(p.startedAt), v: x.value, value: numberWords(x.value, x.unit), now: true },
    ];
    return points.length >= TREND.min ? [{ id: trendId(key), kind: "trend" as const, key, label: x.label, unit: x.unit, points }] : [];
  });

  // tiles: numbers first, then counts code worked out, at most RECAP_CAPS.tiles
  const counts: Tile[] = [];
  if (cardsAll) counts.push({ label: "Cards", value: cardsWaiting ? String(cardsWaiting) : `${cardsApplied} / ${cardsAll}`, sub: cardsWaiting ? "waiting on you" : "applied", tone: cardsWaiting ? "bad" : "good" });
  if (pictures) counts.push({ label: "Pictures made", value: String(pictures), sub: (() => { const k = blocks.reduce((t, b) => t + (b.kind === "gallery" ? b.picked : 0), 0); return k ? `${k} picked` : undefined; })() });
  const took = durationWords(p.startedAt, p.endedAt);
  counts.push({ label: "Spent", value: moneyWords(p.spentUsd), ...(took ? { sub: took } : {}), tone: "muted" });
  const tiles = [...numberTiles, ...counts].slice(0, RECAP_CAPS.tiles);

  const doneSteps = p.rows.filter((r) => r.state === "done").length;
  const from = (picked ?? last) as { n: number; title: string; text: string } | null;
  const headline = from ? firstLine(from.text) : "";
  const fallback = `${doneSteps} of ${p.map.length} steps done${cardsAll ? `, ${cardsApplied} of ${cardsAll} cards applied` : ""}.`;
  const strip: StripStep[] = p.map.map((s, i) => {
    const r = byKey.get(s.key);
    const t = r?.started_at && r.ended_at ? durationWords(r.started_at, r.ended_at) : "";
    const line = !r ? "not reached" : r.state === "done" ? [t, r.cost_usd > 0 ? moneyWords(r.cost_usd) : ""].filter(Boolean).join(" · ") || "done" : r.state === "yours" || r.state === "holding" ? "waiting on you" : r.state === "blocked" ? "blocked" : "not reached";
    return { n: i + 1, key: s.key, title: s.title, kind: s.kind, state: r?.state ?? "waiting", line };
  });
  // the run's short summary writes the headline unless the owner picked a step for it (decided 2026-12-22)
  const sum = picked ? null : readStoredSummary(p.summary);
  return {
    headline: sum ? sum.headline : headline || fallback,
    summary: sum ? sum.lines : null,
    from: !sum && headline && from ? { n: from.n, title: from.title } : null,
    picked: !!(headline && picked),
    tiles,
    blocks: arrange([...trends, ...blocks], layout),
    strip,
  };
}

// ---- a recap in one line (slice 3): the runs list, the Overview and get_job_run

/** A run's recap in a row: its headline and one thumbnail (its first picture, else its first number). */
export interface RecapCard {
  line: string;
  /** The line is from the step the owner picked for the headline (a card may show it as the run's headline). */
  picked?: boolean;
  /** The line is the run's short summary's headline and these are its lines (slice 2): the Run summary agent's words. */
  summary?: SummaryLine[] | null;
  thumb: { kind: "picture"; id: string; url: string | null; name: string } | { kind: "number"; label: string; value: string } | null;
  /** The recap's number tiles, for the Overview's Feed (Overview feed slice 2): code's numbers only. */
  tiles?: Tile[];
  /** Claude artifacts the recap shows (Claude task artifacts slice 2): how many, and the first block's id for the Feed's chip. */
  made?: { n: number; block: string } | null;
}

/** The row a list shows for a recap: the headline, and the first picture the owner picked (else the first one made), else
 *  the first tile that isn't what the run spent (every list already shows that). Worked out in code from the recap. */
export function recapCard(r: Recap): RecapCard {
  const madeBlocks = r.blocks.filter((b): b is Extract<RecapBlock, { kind: "made" }> => b.kind === "made");
  const made = madeBlocks.length ? { n: madeBlocks.reduce((t, b) => t + b.items.length, 0), block: madeBlocks[0].id } : null;
  const gallery = r.blocks.find((b): b is Extract<RecapBlock, { kind: "gallery" }> => b.kind === "gallery" && b.files.some((f) => f.kind === "picture"));
  const pics = gallery ? gallery.files.filter((f) => f.kind === "picture") : [];
  const pic = pics.find((f) => f.picked) ?? pics[0];
  if (pic) return { line: r.headline, picked: r.picked, summary: r.summary, thumb: { kind: "picture", id: pic.id, url: pic.url, name: pic.name }, tiles: r.tiles, made };
  const tile = r.tiles.find((t) => t.label !== "Spent");
  return { line: r.headline, picked: r.picked, summary: r.summary, thumb: tile ? { kind: "number", label: tile.label, value: tile.value } : null, tiles: r.tiles, made };
}

/** A recap as data for OPERATOR's MCP (get_job_run): each block with what it shows, agent words marked as such. */
export function recapForMcp(r: Recap): Record<string, unknown> {
  const words = (s: string) => ({ agent_words: s });
  const block = (b: RecapBlock): Record<string, unknown> => {
    switch (b.kind) {
      case "gallery": return { kind: "pictures", step: b.n, title: b.title, files: b.files.map((f) => ({ name: f.name, kind: f.kind, picked: f.picked })), picked: b.picked };
      case "compare": return { kind: "compare", step: b.n, title: b.title, a: { model: b.a.label, draft: words(b.a.text) }, b: { model: b.b.label, draft: words(b.b.text) }, picked: b.picked };
      case "changes": return { kind: "changes", step: b.n, title: b.title, practice: b.practice, counts: b.counts, more: b.more,
        items: b.items.map((c) => ({ title: words(c.title), status: CHANGE_WORDS[c.status], fields: c.fields.map((f) => ({ field: f.label, before: f.before == null ? null : words(f.before), after: words(f.after) })) })) };
      case "list": return { kind: "list", step: b.n, title: b.title, rows: b.rows.map(words), more: b.more };
      case "choices": return { kind: "your_steps", items: b.items.map((c) => ({ step: c.n, title: c.title, answer: c.answer })) };
      case "words": return { kind: "words", step: b.n, title: b.title, text: words(b.text.slice(0, 2000)) };
      case "made": return { kind: "made_in_claude", step: b.n, title: b.title, artifacts: b.items.map((a) => ({ title: words(a.title), ...(a.note ? { note: words(a.note) } : {}), link: artifactLink(a) })) };
      case "trend": return { kind: "trend", number: b.label, points: b.points.map((p) => ({ day: p.day, value: p.value, this_run: p.now })) };
    }
  };
  return {
    headline: r.summary ? { run_summary: true, ...words(r.headline) } : r.from ? { from_step: r.from.n, step_title: r.from.title, ...words(r.headline) } : { written_by_code: r.headline },
    ...(r.summary ? { summary: r.summary.map((l) => ({ mark: l.mark === "not" ? "didnt" : l.mark, ...words(l.text) })) } : {}),
    numbers: r.tiles.map((t) => ({ label: t.label, value: t.value, ...(t.sub ? { note: t.sub } : {}) })),
    blocks: r.blocks.map(block),
    steps: r.strip.map((s) => ({ step: s.n, title: s.title, kind: s.kind, state: s.state, line: s.line })),
  };
}
