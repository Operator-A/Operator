// Step keys in the job editor (fix 2026-12-24, "Step 1 can only wait on steps above it"): a new step has no key until the
// save gives it one, so the editor names it by an id made when it is added (`tmp`), never by its place in the list. Naming it
// by its place let a removed or moved step hand its "waits on" to the step that took its place, so a step could wait on
// itself and the save refused the map. Pure: no React, so check:jobmaps tests it.

export type KeyedDraft = { key?: string; tmp?: string; waitsOn: string[]; reads: string[]; from: string; a: string; b: string };

/** The name the editor uses for a step: its saved key, or its own id while it is new. */
export const keyOf = (d: KeyedDraft, i: number) => d.key ?? d.tmp ?? `new_${i}`;

/**
 * The steps as the save reads them: each new step gets a key from its place (code gives it its real key), and every
 * reference to a step is renamed to match. A step waits only on steps above it: the editor only shows steps above as
 * "Goes in" ticks, so one that was removed, or moved below it, is left out here instead of being refused on save.
 */
export function settleKeys<D extends KeyedDraft>(steps: D[]): D[] {
  const names = steps.map((d, i) => keyOf(d, i));
  const keyMap = new Map(names.map((k, i) => [k, steps[i].key ?? `s${i + 1}`]));
  const ref = (v: string) => keyMap.get(v) ?? v;
  const num = (v: string) => (v.startsWith("@") ? `@${ref(v.slice(1))}` : v);
  return steps.map((d, i) => {
    const above = new Set(names.slice(0, i));
    return { ...d, key: d.key ?? `s${i + 1}`, waitsOn: [...new Set(d.waitsOn.filter((w) => above.has(w)).map(ref))], reads: d.reads.map(ref), from: ref(d.from), a: num(d.a), b: num(d.b) };
  });
}
