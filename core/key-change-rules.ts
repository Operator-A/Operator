// Change this business's key (vault hardening slice 3, decided 2026-12-21; docs/tenancy.md, "Changing a business's key").
// Pure: when the old key may be destroyed, and the words the Key vault card shows. No database, no key.

/**
 * How long the old key is kept after a change before it may be destroyed: longer than an instance keeps a
 * business's key in memory (ORG_KEY_MS, 5 minutes), so no running instance still seals with it.
 */
export const KEY_SETTLE_MS = 10 * 60_000;

/** What the card knows about this business's key. Counts only: never a key, never a value. */
export interface KeyInfo {
  /** when the current key was made: its change, or the row's first save */
  madeAt: string | null;
  /** when the owner last changed it (null: never) */
  changedAt: string | null;
  /** saved keys and sign-ins sealed with a business key (current or old) */
  total: number;
  /** of those, how many are sealed with the current key */
  onNew: number;
  /** a change started and the old key isn't destroyed yet */
  changing: boolean;
}

/** The old key may go once the settle time has passed and nothing is left sealed with it. */
export function canDestroy(changedAt: string | null, leftOnOld: number, now: number): boolean {
  if (leftOnOld > 0) return false;
  const t = changedAt ? Date.parse(changedAt) : NaN;
  return Number.isFinite(t) && now - t >= KEY_SETTLE_MS;
}

const DAY = 86_400_000;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "today", "yesterday", "7 days ago", from calendar days in the business's zone. */
export function daysAgoWords(at: number, now: number, tz: string): string {
  const day = (ms: number) => {
    const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
    return Date.parse(`${p}T00:00:00Z`);
  };
  const d = Math.max(0, Math.round((day(now) - day(at)) / DAY));
  return d === 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
}

/** The key row's words: "Made Dec 14, 7 days ago · locks 25 saved keys and sign-ins". */
export function keyRowWords(k: KeyInfo, now: number, tz: string): string {
  const locks = k.total === 1 ? "locks 1 saved key or sign-in" : `locks ${plural(k.total, "saved key")} and sign-ins`;
  const t = k.madeAt ? Date.parse(k.madeAt) : NaN;
  if (!Number.isFinite(t)) return locks.charAt(0).toUpperCase() + locks.slice(1);
  const date = new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric" }).format(t);
  return `Made ${date}, ${daysAgoWords(t, now, tz)} · ${locks}`;
}

/** The progress line while a change runs: "14 of 25" and how full the bar is (0 to 100). */
export function keyProgress(k: KeyInfo): { done: number; of: number; pct: number } {
  const of = Math.max(k.total, 0);
  const done = Math.min(Math.max(k.onNew, 0), of);
  return { done, of, pct: of ? Math.round((done / of) * 100) : 100 };
}

/** The line after a change: shown while the key was changed today, in the business's zone. */
export function changedTodayLine(k: KeyInfo, now: number, tz: string): string | null {
  if (k.changing || !k.changedAt) return null;
  const t = Date.parse(k.changedAt);
  return Number.isFinite(t) && daysAgoWords(t, now, tz) === "today" ? "Key changed today. Old key destroyed." : null;
}
