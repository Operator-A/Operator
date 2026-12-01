// The task catalog (docs/tasks.md, task-first onboarding slice 1, decided 2026-11-30): the chores a founder picks at
// setup, each a plain line, the department it lands in and the agent pack that does it. Data in tasks/catalog.json,
// checked here. Pure: no database, no network, so `npm run check:tasks` can test it. A task never grants an action:
// its pack's `suggests` stay Can do toggles that start off, and the tools it needs are worked out from the pack's
// own spec, never typed into the catalog.
import type { AgentPack } from "@/core/pack-rules";
import { TOOLS } from "@/core/tools/catalog";
import { NEED_TILE, TOOL_TILES, type ToolTileId } from "@/core/tools-step-rules";

/** A department a task can create: only the department, never a pack's whole crew (decided 2026-11-30). */
export interface DeptShell { key: string; name: string; about: string }

/** Snapshot numbers a task can point to (slice 3 fills them from the Shopify snapshot, counts only). */
export const TASK_HINTS = ["to_ship", "repeat_share"] as const;
export type TaskHint = (typeof TASK_HINTS)[number];

export interface Task {
  id: string;
  /** The chore, in the founder's words: at most TITLE_MAX characters. */
  title: string;
  /** What comes back: at most BACK_MAX characters. Empty only for a task coming soon with no department. */
  back: string;
  /** Its department shell's key; null only for a task coming soon with no department yet. */
  dept: string | null;
  /** The built-in agent pack that does it; null while it's coming soon. */
  pack: string | null;
  hint?: TaskHint;
}

export interface TaskCatalog { departments: DeptShell[]; tasks: Task[] }

export const TITLE_MAX = 60, BACK_MAX = 120, SHELL_NAME_MAX = 40, SHELL_ABOUT_MAX = 100;
const TASK_ID = /^[a-z][a-z0-9-]{1,40}$/, SHELL_KEY = /^[a-z][a-z_]{1,30}$/;

const toolsOf = (p: AgentPack): string[] => ((p.spec ?? {}) as { tools?: string[] }).tools ?? [];
const needsOf = (id: string): readonly string[] => (TOOLS as Record<string, { needs?: readonly string[] }>)[id]?.needs ?? [];
const tilesOf = (tools: readonly string[]): ToolTileId[] => {
  const want = new Set(tools.flatMap((t) => needsOf(t).map((n) => NEED_TILE[n]).filter(Boolean)));
  return TOOL_TILES.filter((x) => want.has(x.id)).map((x) => x.id);
};

/** The agent ids the gateway allows for the fixed-agent actions in a pack's spec (empty when it has none). */
export function fixedAgents(p: AgentPack): string[][] {
  return toolsOf(p).flatMap((t) => {
    const a = (TOOLS as Record<string, { agents?: unknown }>)[t]?.agents;
    return Array.isArray(a) ? [a.map(String)] : [];
  });
}

/**
 * The connections a task reads, from its pack: `needed` are the ones its first playbook steps can't run without,
 * `optional` the rest of its tools' connections. A task coming soon reads nothing.
 */
export function taskTiles(t: Task, packs: readonly AgentPack[]): { needed: ToolTileId[]; optional: ToolTileId[] } {
  const p = t.pack ? packs.find((x) => x.id === t.pack) : undefined;
  if (!p) return { needed: [], optional: [] };
  const needed = tilesOf(p.playbook.map((s) => s.tool));
  return { needed, optional: tilesOf(toolsOf(p)).filter((x) => !needed.includes(x)) };
}

/** A task can be picked now: it has a pack (not coming soon). */
export const ready = (t: Task) => t.pack !== null;

/** What's wrong with a catalog, against the built-in agent packs. Empty when it's fine. */
export function catalogProblems(c: TaskCatalog, packs: readonly AgentPack[]): string[] {
  const out: string[] = [];
  const shells = new Set<string>();
  for (const d of c.departments) {
    if (!SHELL_KEY.test(d.key)) out.push(`department ${d.key}: key must be lowercase letters and underscores`);
    if (shells.has(d.key)) out.push(`department ${d.key}: listed twice`);
    shells.add(d.key);
    if (!d.name || d.name.length > SHELL_NAME_MAX) out.push(`department ${d.key}: a name of at most ${SHELL_NAME_MAX} characters`);
    if (!d.about || d.about.length > SHELL_ABOUT_MAX) out.push(`department ${d.key}: an about line of at most ${SHELL_ABOUT_MAX} characters`);
  }
  const ids = new Set<string>(), titles = new Set<string>(), used = new Set<string>(), fixedIds = new Set<string>();
  for (const t of c.tasks) {
    const at = `task ${t.id}`;
    if (!TASK_ID.test(t.id)) out.push(`${at}: id must be lowercase letters, digits and dashes`);
    if (ids.has(t.id)) out.push(`${at}: listed twice`);
    ids.add(t.id);
    if (!t.title || t.title.length > TITLE_MAX) out.push(`${at}: a title of at most ${TITLE_MAX} characters`);
    if (titles.has(t.title.toLowerCase())) out.push(`${at}: another task has the same title`);
    titles.add(t.title.toLowerCase());
    if (t.back.length > BACK_MAX) out.push(`${at}: what comes back is at most ${BACK_MAX} characters`);
    if (t.hint !== undefined && !(TASK_HINTS as readonly string[]).includes(t.hint)) out.push(`${at}: ${t.hint} isn't a hint code knows`);
    if (t.dept === null) {
      if (t.pack !== null) out.push(`${at}: a task with a pack needs a department`);
    } else {
      if (!shells.has(t.dept)) out.push(`${at}: there's no department ${t.dept}`);
      used.add(t.dept);
      if (!t.back) out.push(`${at}: says what comes back`);
    }
    if (t.pack === null) {
      if (t.hint !== undefined) out.push(`${at}: a task coming soon has no hint`);
      continue;
    }
    const p = packs.find((x) => x.id === t.pack);
    if (!p) { out.push(`${at}: there's no built-in agent pack ${t.pack}`); continue; }
    // the fixed id lives on the pack (agent.id, checked by agentPackProblems); a task only points at it
    const fixed = fixedAgents(p), id = p.agent.id;
    if (fixed.length && (!id || !fixed.every((ids) => ids.includes(id)))) out.push(`${at}: ${p.name} asks for an action the gateway gives one agent id, and the pack doesn't name one it allows`);
    if (id) { if (fixedIds.has(id)) out.push(`${at}: another task's pack installs the same agent id ${id}`); fixedIds.add(id); }
  }
  for (const d of shells) if (!used.has(d)) out.push(`department ${d}: no task lands in it`);
  return out;
}
