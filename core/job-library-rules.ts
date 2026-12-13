// The job library's pure rules (docs/job-maps.md, jobs slice 4a, decided 2026-12-13), tested by check:job-library: what a
// library job needs connected, whether it fits the business's tools, and its steps' who-does-it squares. Words and data
// only: nothing here grants a tool or changes a level.
import { whoOf, type Who } from "@/core/overview-rules";
import type { JobMap } from "@/core/jobmap-rules";

/** One connection as the editor's menu shows it: the tools it reads and writes, and whether it is set up. */
export interface ConnTools { id: string; name: string; connected: boolean; reads: readonly { id: string }[]; writes: readonly { id: string }[] }
export interface Need { id: string; name: string; connected: boolean }

/**
 * The connections a set of tools needs, one each, in the order first named. A tool no connection lists (the handbook, the
 * saved daily numbers) is the business's own and always there.
 */
export function needsOf(tools: readonly string[], conns: readonly ConnTools[]): Need[] {
  const out = new Map<string, Need>();
  for (const t of tools) {
    const c = conns.find((g) => g.reads.some((x) => x.id === t) || g.writes.some((x) => x.id === t));
    if (c && !out.has(c.id)) out.set(c.id, { id: c.id, name: c.name, connected: c.connected });
  }
  return [...out.values()];
}
/** A job fits the business's tools when everything it needs is connected. */
export const fits = (needs: readonly Need[]) => needs.every((n) => n.connected);
/** Who does each step, in order: the squares on a library card. Every tool step starts at Ask me, so it reads as a check. */
export const squaresOf = (map: JobMap): Who[] => map.steps.map((s) => whoOf(s, false));

export interface LibraryCard { id: string; title: string; blurb: string; department: string; squares: Who[]; needs: Need[]; fits: boolean; steps: number; /** a community job: who shared it and when it was merged */ shared?: string }
/** Cards grouped by department, A to Z, with the jobs that fit first inside each. */
export function byDepartment(cards: readonly LibraryCard[]): { name: string; cards: LibraryCard[] }[] {
  const groups = new Map<string, LibraryCard[]>();
  for (const c of cards) groups.set(c.department, [...(groups.get(c.department) ?? []), c]);
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, cs]) => ({ name, cards: [...cs].sort((x, y) => Number(y.fits) - Number(x.fits)) }));
}
/** Setup's picks: up to `n` jobs that fit, in library order; none fit, then the first ones that need the least. */
export function firstPicks(cards: readonly LibraryCard[], n = 3): LibraryCard[] {
  const ok = cards.filter((c) => c.fits);
  if (ok.length) return ok.slice(0, n);
  return [...cards].sort((a, b) => a.needs.filter((x) => !x.connected).length - b.needs.filter((x) => !x.connected).length).slice(0, n);
}
/** A library id from a link: only known shapes, so a page never trusts the address. */
/** Built-in ids use underscores, community ids dashes (core/job-catalog-rules.ts). */
export const readLibraryId = (v: unknown) => (typeof v === "string" && /^[a-z0-9][a-z0-9_-]{0,40}$/.test(v) ? v : null);
