import "server-only";
// The Packs page's Tasks filter (docs/tasks.md, task-first onboarding slice 5): the task list with what this business
// already has. One round: the connected tools and the agents with the pack each came from. The rows are worked out in
// code (core/start-rules.ts, core/add-task-rules.ts); each connection's mark comes from core/connection-marks.ts.
import { db } from "@/core/db";
import { AGENT_PACKS } from "@/core/packs";
import { DEPT_SHELLS, TASKS, taskById } from "@/core/tasks";
import { taskTiles } from "@/core/task-rules";
import { TILE_BY_ID } from "@/core/tools-step-rules";
import { markOfServer } from "@/core/connection-marks";
import { taskList } from "@/core/start-rules";
import { readTag } from "@/core/pack-update-rules";
import { linkShelf, taskShelf, withTools, type AgentHere, type Shelf, type ShelfTool } from "@/core/add-task-rules";
import { agentHref } from "./dept-rules";
import { getHealth, getRoster } from "./data";
import { connectedTiles } from "./toolsStep";

const PACKS = TASKS.flatMap((t) => {
  const p = t.pack ? AGENT_PACKS.find((x) => x.id === t.pack) : undefined;
  return p ? [{ task: t.id, pack: p.id, fixedId: p.agent.id ?? null }] : [];
});

export async function shelfData(): Promise<Shelf> {
  const [connected, roster, a] = await Promise.all([getHealth().then(connectedTiles), getRoster(), db().from("agents").select("id, name, pack")]);
  // before the agents.pack migration there's no pack column: then only a fixed id marks a task as added
  const rows = a.error ? await db().from("agents").select("id, name") : a;
  if (rows.error) throw new Error(`Agents: ${rows.error.message}`);
  const agents: AgentHere[] = (rows.data ?? []).map((r) => ({ id: String(r.id), name: String(r.name), pack: readTag((r as { pack?: unknown }).pack)?.id ?? null }));
  // each task's connections with their marks (connection icons): what its first run reads, from its pack's playbook
  const toolsOf = (id: string): ShelfTool[] => {
    const t = taskById(id);
    return t ? taskTiles(t, AGENT_PACKS).needed.map((tile) => ({ name: TILE_BY_ID[tile].name, mark: TILE_BY_ID[tile].mcp ? markOfServer(TILE_BY_ID[tile].mcp!) : null, connected: connected.has(tile) })) : [];
  };
  const shelf = taskShelf(taskList(TASKS, DEPT_SHELLS, AGENT_PACKS, connected, null), PACKS, agents);
  return linkShelf(withTools(shelf, toolsOf), (id) => agentHref(roster.chart, id));
}
