// Run recaps slice 2 (docs/run-recaps.md, decided 2026-12-17): the owner's layout for a job's recap, saved with the map on
// job_maps.recap. It only arranges what the steps already make: the order of the blocks, which are hidden, which step's first
// line is the headline, and which numbers get a tile or a trend line. It grants nothing, never changes what a step does, and a
// number named here is shown only when code copied it in a run. cleanRecap drops anything the steps can't fill. Pure and free of
// server imports, so the job editor uses the same words; the gateway and integrations never read it (lint).
import type { JobStep } from "@/core/jobmap-rules";

/** Caps in code on a layout. */
export const LAYOUT_CAPS = {
  /** Numbers the owner may pick for tiles. */
  numbers: 8,
  /** Of those, how many may draw a trend line. */
  trends: 2,
  /** Ids in the order list. */
  ids: 60,
} as const;

/** Trends: drawn from this many runs (this one included), over at most the last `runs`. */
export const TREND = { min: 3, runs: 12 } as const;

export interface RecapNumberPick { key: string; trend: boolean }
/** The owner's layout. `numbers: null` leaves the tiles to code (the first numbers a run has, and one trend). */
export interface RecapLayout { order: string[]; hidden: string[]; headline: string | null; numbers: RecapNumberPick[] | null }

/** A tool number's key (as code copies it) or a step's own number, `step:<key>`. */
const NUM_KEY = /^(?:step:)?[a-z0-9_.]{1,80}$/;
/** A block id: a step key, `choices`, or `trend:<number key>`. */
export const trendId = (key: string) => `trend:${key}`;
/** A Claude task step's "Made in Claude" block (Claude task artifacts slice 2, decided 2026-12-24). */
export const madeId = (key: string) => `made:${key}`;

/** The blocks a job's steps can fill, in the order code puts them, with words for the editor. */
export function layoutBlocks(steps: readonly JobStep[]): { id: string; name: string; from: string }[] {
  const out: { id: string; name: string; from: string }[] = [];
  steps.forEach((s, i) => {
    const n = i + 1;
    const title = s.title || `Step ${n}`;
    if (s.kind === "picture") out.push({ id: s.key, name: `Pictures: ${title}`, from: `step ${n} · gallery` });
    else if (s.kind === "video") out.push({ id: s.key, name: `Clip: ${title}`, from: `step ${n} · gallery` });
    else if (s.kind === "compare") out.push({ id: s.key, name: `Compare: ${title}`, from: `step ${n} · both drafts and your pick` });
    else if (s.kind === "action") out.push({ id: s.key, name: `Changes: ${title}`, from: `step ${n} · cards before and after` });
    else if (s.kind === "model" && s.shape === "list") out.push({ id: s.key, name: title, from: `step ${n} · one per item` });
    else if (s.kind === "model" || s.kind === "claude") {
      if (s.kind === "claude") out.push({ id: madeId(s.key), name: `Made in Claude: ${title}`, from: `step ${n} · artifacts the session made` });
      out.push({ id: s.key, name: `Words: ${title}`, from: `step ${n} · folded` });
    }
  });
  if (steps.some((s) => s.kind === "you")) out.push({ id: "choices", name: "What you chose", from: "your steps" });
  return out;
}

/** Steps whose first line can be the headline: the ones that write words. */
export const headlineSteps = (steps: readonly JobStep[]) =>
  steps.flatMap((s, i) => (s.kind === "model" || s.kind === "claude" || s.kind === "compare" ? [{ key: s.key, n: i + 1, title: s.title || `Step ${i + 1}` }] : []));

/**
 * The owner's layout as saved: only ids the steps can fill (and trend ids of picked numbers), only a headline step that
 * writes words, number keys in the shape code copies them, at most LAYOUT_CAPS. Nothing left to arrange → null (code's own).
 */
export function cleanRecap(raw: unknown, steps: readonly JobStep[]): RecapLayout | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  let numbers: RecapNumberPick[] | null = null;
  if (Array.isArray(r.numbers)) {
    const seen = new Set<string>();
    let trends = 0;
    numbers = [];
    for (const x of r.numbers) {
      if (!x || typeof x !== "object") continue;
      const key = (x as { key?: unknown }).key;
      if (typeof key !== "string" || !NUM_KEY.test(key) || seen.has(key)) continue;
      if (key.startsWith("step:") && !steps.some((s) => `step:${s.key}` === key && (s.kind === "code" || (s.kind === "you" && s.ask === "number")))) continue;
      seen.add(key);
      const trend = (x as { trend?: unknown }).trend === true && trends < LAYOUT_CAPS.trends;
      if (trend) trends++;
      numbers.push({ key, trend });
      if (numbers.length >= LAYOUT_CAPS.numbers) break;
    }
  }
  const fill = new Set([...layoutBlocks(steps).map((b) => b.id), ...(numbers ?? []).filter((n) => n.trend).map((n) => trendId(n.key))]);
  const order = [...new Set(strs(r.order))].filter((id) => fill.has(id)).slice(0, LAYOUT_CAPS.ids);
  const hidden = [...new Set(strs(r.hidden))].filter((id) => fill.has(id)).slice(0, LAYOUT_CAPS.ids);
  const headline = typeof r.headline === "string" && headlineSteps(steps).some((s) => s.key === r.headline) ? r.headline : null;
  if (!order.length && !hidden.length && !headline && numbers === null) return null;
  return { order, hidden, headline, numbers };
}

/** Puts blocks in the owner's order (ids the order names first, the rest after in code's order) and takes out hidden ones. */
export function arrange<T extends { id: string }>(blocks: readonly T[], layout: RecapLayout | null | undefined): T[] {
  if (!layout) return [...blocks];
  const hidden = new Set(layout.hidden);
  const shown = blocks.filter((b) => !hidden.has(b.id));
  const rank = new Map(layout.order.map((id, i) => [id, i]));
  return shown.map((b, i) => ({ b, i, r: rank.get(b.id) })).sort((x, y) => (x.r ?? Infinity) - (y.r ?? Infinity) || x.i - y.i).map((x) => x.b);
}
