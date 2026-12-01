// Add a task later (docs/tasks.md, task-first onboarding slice 5, decided 2026-11-30): the task list on the Packs page's
// Tasks filter, where the Company page's Add a task lands. The same catalog and order as Pick your tasks on /start
// (core/start-rules.ts), plus what this business already has: a task whose pack an agent here came from, or whose fixed
// agent id is taken, shows that agent instead of Add. Pure and free of server imports, so the client list can use it.
import type { TaskGroup, TaskRow } from "@/core/crew-rules";
import type { MarkData } from "@/core/connection-marks";

/** What a row offers: Add (it installs through installTask), the agent already here, or Ask for it (coming soon). */
export type ShelfState = { kind: "add" } | { kind: "have"; agentId: string; name: string; href?: string } | { kind: "soon" };
/** A connection a task's first run reads (its pack's playbook), with its mark (connection icons) and whether it's connected. */
export interface ShelfTool { name: string; mark: MarkData | null; connected: boolean }
export type ShelfRow = TaskRow & { state: ShelfState; words: string; tools: ShelfTool[] };
export interface ShelfGroup { key: string; name: string; about: string; rows: ShelfRow[] }
export interface Shelf { groups: ShelfGroup[]; soon: { id: string; title: string }[] }

/** An agent here, with the pack it came from (agents.pack) when it has one. */
export interface AgentHere { id: string; name: string; pack: string | null }
/** A task's pack as the shelf needs it: its id, and the fixed agent id it installs under, if any. */
export interface TaskPack { task: string; pack: string; fixedId: string | null }

/**
 * The shelf from the list /start draws (taskList with no snapshot): each row's state. A task is "have" when an
 * agent here came from its pack, or holds the fixed id its pack installs under; installTask refuses both.
 */
export function taskShelf(list: { groups: readonly TaskGroup[]; soon: readonly { id: string; title: string }[] }, packs: readonly TaskPack[], agents: readonly AgentHere[]): Shelf {
  const packOf = new Map(packs.map((p) => [p.task, p]));
  const stateOf = (r: TaskRow): ShelfState => {
    if (r.soon) return { kind: "soon" };
    const p = packOf.get(r.id);
    const a = p ? agents.find((x) => x.pack === p.pack) ?? (p.fixedId ? agents.find((x) => x.id === p.fixedId) : undefined) : undefined;
    return a ? { kind: "have", agentId: a.id, name: a.name } : { kind: "add" };
  };
  return {
    groups: list.groups.map((g) => ({ key: g.key, name: g.name, about: g.about, rows: g.rows.map((r) => ({ ...r, hint: null, pre: false, state: stateOf(r), tools: [], words: `${r.title} ${r.back} ${g.name}`.toLowerCase() })) })),
    soon: [...list.soon],
  };
}

/** The shelf a search leaves: rows with every word of the search in their title, line or department. */
export function matchShelf(s: Shelf, q: string): Shelf {
  const ws = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!ws.length) return s;
  const hit = (text: string) => ws.every((w) => text.includes(w));
  return {
    groups: s.groups.map((g) => ({ ...g, rows: g.rows.filter((r) => hit(r.words)) })).filter((g) => g.rows.length),
    soon: s.soon.filter((t) => hit(t.title.toLowerCase())),
  };
}

/** The chip on a row. */
export function shelfChip(r: ShelfRow): { text: string; tone: "ok" | "warn" | "acc" | null } {
  if (r.state.kind === "soon") return { text: "Coming soon", tone: null };
  if (r.state.kind === "have") return { text: "Added", tone: "acc" };
  return r.needs.length ? { text: `Needs ${r.needs.join(" and ")}`, tone: "warn" } : { text: "Works now", tone: "ok" };
}

/** The shelf with each task's connections and their marks (toolsOf: a task id to what its first run reads). */
export const withTools = (s: Shelf, toolsOf: (taskId: string) => ShelfTool[]): Shelf => ({
  ...s, groups: s.groups.map((g) => ({ ...g, rows: g.rows.map((r) => ({ ...r, tools: r.soon ? [] : toolsOf(r.id) })) })),
});

/** The shelf with each added task's agent linked (hrefOf: where its sheet opens). */
export const linkShelf = (s: Shelf, hrefOf: (agentId: string) => string): Shelf => ({
  ...s, groups: s.groups.map((g) => ({ ...g, rows: g.rows.map((r) => (r.state.kind === "have" ? { ...r, state: { ...r.state, href: hrefOf(r.state.agentId) } } : r)) })),
});
