// Pick your tasks (docs/setup.md, task-first onboarding slice 3, decided 2026-11-30): the task list as /start draws
// it, worked out in code from the catalog, the connected tools and the Shopify snapshot's counts. Pure, so check:setup
// can test it. Nothing from the store (a product or customer name) reaches these words: hints are counts only.
import type { AgentPack } from "@/core/pack-rules";
import { taskTiles, type DeptShell, type Task, type TaskHint } from "@/core/task-rules";
import { TILE_BY_ID, type ToolTileId } from "@/core/tools-step-rules";
import type { StoreNumbers } from "@/core/setup-rules";
import type { TaskGroup, TaskRow } from "@/core/crew-rules";

export type { TaskGroup, TaskRow } from "@/core/crew-rules";
export { agentsWord, crewSummary, deptsWord, moreWhy } from "@/core/crew-rules";


/** The snapshot number a task points to, in words, or null when it is zero or unknown. */
export function hintWords(hint: TaskHint | undefined, store: StoreNumbers | null): string | null {
  if (!hint || !store) return null;
  if (hint === "to_ship") return store.toShip ? `${store.toShip.toLocaleString("en-US")} order${store.toShip === 1 ? "" : "s"} waiting to ship` : null;
  return store.orders > 0 && store.repeatPct > 0 ? `${store.repeatPct}% of orders are repeat` : null;
}


/**
 * The list, by department in catalog order. Inside a department: tasks that work with what's connected first,
 * then those that need a tool, then coming soon, each in catalog order. A task is pre-checked when it uses the tools
 * the founder connected and every tool it needs is connected (decided 2026-12-06: suggested from their tools); a task
 * that needs no outside tool is suggested but not pre-checked. The store's numbers show as hints only.
 */
export function taskList(tasks: readonly Task[], shells: readonly DeptShell[], packs: readonly AgentPack[], connected: ReadonlySet<ToolTileId>, store: StoreNumbers | null): { groups: TaskGroup[]; soon: { id: string; title: string }[] } {
  const rank = (r: TaskRow) => (r.soon ? 2 : r.needs.length ? 1 : 0);
  const groups = shells.map((s) => {
    const rows = tasks.filter((t) => t.dept === s.key).map((t): TaskRow => {
      const soon = !t.pack, hint = soon ? null : hintWords(t.hint, store);
      const needed = soon ? [] : taskTiles(t, packs).needed, missing = needed.filter((id) => !connected.has(id));
      return { id: t.id, title: t.title, back: t.back, soon, needs: missing.map((id) => TILE_BY_ID[id].name), missing, uses: needed.map((id) => TILE_BY_ID[id].name), hint, pre: !soon && needed.length > 0 && !missing.length };
    });
    return { key: s.key, name: s.name, about: s.about, rows: rows.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map((x) => x.r) };
  }).filter((g) => g.rows.length);
  return { groups, soon: tasks.filter((t) => !t.dept).map((t) => ({ id: t.id, title: t.title })) };
}

/** A row on Pick your tasks with its department's name. */
export type PickRow = TaskRow & { dept: string };
/** A task that needs a tool not connected yet: the first such tool, and whether the founder ticked it on Your tools. */
export type MoreRow = PickRow & { tool: string; ticked: boolean };

/**
 * Pick your tasks (tools-first onboarding slice 3): "Suggested for your tools" is every live task whose tools are all
 * connected, in list order; "More tasks" is the rest of the live tasks, by the first tool each still needs: tools the
 * founder ticked on Your tools first, then in tile order. Coming soon tasks are neither (they go on the ask row).
 */
export function pickLists(groups: readonly TaskGroup[], ticked: readonly string[], tileOrder: readonly string[]): { suggested: PickRow[]; more: MoreRow[] } {
  const live = groups.flatMap((g) => g.rows.filter((r) => !r.soon).map((r) => ({ ...r, dept: g.name })));
  const more = live.filter((r) => r.missing.length).map((r, i) => {
    const tool = r.missing.find((id) => ticked.includes(id)) ?? r.missing[0];
    return { row: { ...r, tool, ticked: ticked.includes(tool) }, i };
  });
  const at = (id: string) => { const k = tileOrder.indexOf(id); return k < 0 ? tileOrder.length : k; };
  more.sort((a, b) => Number(b.row.ticked) - Number(a.row.ticked) || at(a.row.tool) - at(b.row.tool) || a.i - b.i);
  return { suggested: live.filter((r) => !r.missing.length), more: more.map((x) => x.row) };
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
