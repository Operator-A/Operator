// Pick your tasks (docs/setup.md, task-first onboarding slice 3, decided 2026-11-30): the task list as /start draws
// it, worked out in code from the catalog, the connected tools and the Shopify snapshot's counts. Pure, so check:setup
// can test it. Nothing from the store (a product or customer name) reaches these words: hints are counts only.
import type { AgentPack } from "@/core/pack-rules";
import { taskTiles, type DeptShell, type Task, type TaskHint } from "@/core/task-rules";
import { TILE_BY_ID, type ToolTileId } from "@/core/tools-step-rules";
import type { StoreNumbers } from "@/core/setup-rules";
import type { TaskGroup, TaskRow } from "@/core/crew-rules";

export type { TaskGroup, TaskRow } from "@/core/crew-rules";
export { agentsWord, crewSummary, deptsWord } from "@/core/crew-rules";


/** The snapshot number a task points to, in words, or null when it is zero or unknown. */
export function hintWords(hint: TaskHint | undefined, store: StoreNumbers | null): string | null {
  if (!hint || !store) return null;
  if (hint === "to_ship") return store.toShip ? `${store.toShip.toLocaleString("en-US")} order${store.toShip === 1 ? "" : "s"} waiting to ship` : null;
  return store.orders > 0 && store.repeatPct > 0 ? `${store.repeatPct}% of orders are repeat` : null;
}

/** The names of the tiles a task needs that aren't connected, in tile order. */
export function needsNow(t: Task, packs: readonly AgentPack[], connected: ReadonlySet<ToolTileId>): string[] {
  return taskTiles(t, packs).needed.filter((id) => !connected.has(id)).map((id) => TILE_BY_ID[id].name);
}

/**
 * The list, by department in catalog order. Inside a department: tasks that work with what's connected first,
 * then those that need a tool, then coming soon, each in catalog order. A task is pre-checked when the store's
 * numbers point to it (its hint shows); with no snapshot, none is.
 */
export function taskList(tasks: readonly Task[], shells: readonly DeptShell[], packs: readonly AgentPack[], connected: ReadonlySet<ToolTileId>, store: StoreNumbers | null): { groups: TaskGroup[]; soon: { id: string; title: string }[] } {
  const rank = (r: TaskRow) => (r.soon ? 2 : r.needs.length ? 1 : 0);
  const groups = shells.map((s) => {
    const rows = tasks.filter((t) => t.dept === s.key).map((t): TaskRow => {
      const soon = !t.pack, hint = soon ? null : hintWords(t.hint, store);
      return { id: t.id, title: t.title, back: t.back, soon, needs: soon ? [] : needsNow(t, packs, connected), hint, pre: !!hint };
    });
    return { key: s.key, name: s.name, about: s.about, rows: rows.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map((x) => x.r) };
  }).filter((g) => g.rows.length);
  return { groups, soon: tasks.filter((t) => !t.dept).map((t) => ({ id: t.id, title: t.title })) };
}

/** The ids pre-checked when the list opens, in list order. */
export const prechecked = (groups: readonly TaskGroup[]): string[] => groups.flatMap((g) => g.rows.filter((r) => r.pre).map((r) => r.id));

/** The picks as the founder sent them, checked against the list: pickable ids only, each once, in list order. */
export function readPicks(raw: unknown, groups: readonly TaskGroup[]): { ids: string[] } | { problem: string } {
  if (!Array.isArray(raw) || raw.length > 40) return { problem: "Pick from the list." };
  const want = new Set(raw.map((x) => String(x ?? "")));
  const all = groups.flatMap((g) => g.rows);
  for (const id of want) {
    const r = all.find((x) => x.id === id);
    if (!r) return { problem: "That task isn’t on the list. Reload the page." };
    if (r.soon) return { problem: `“${r.title}” is coming soon: it can’t be picked yet.` };
  }
  if (!want.size) return { problem: "Pick at least one task." };
  return { ids: all.filter((r) => want.has(r.id)).map((r) => r.id) };
}
