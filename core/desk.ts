import "server-only";
// An agent's desk (docs/desk.md, agent desk slice 1): the one reader of what stays with an agent between
// runs, for its Desk tab. Lines and the left-off note live in agent_memory (core/memory.ts writes them);
// past work is its recent runs. Notes, never authority: the gateway and integrations never import this
// file (lint), and nothing here chooses a recipient, URL, product or category.
import { db } from "@/core/db";
import { agentLines, leftOffOf, notebook, pastWork, NOTEBOOK_LINES, type DeskRow, type LeftOff, type NoteLine, type PastRun } from "@/core/desk-rules";

export interface DeskView {
  leftOff: LeftOff | null;
  lines: NoteLine[];
  /** Lines the agent wrote, against its cap. */
  agentCount: number;
  cap: number;
  past: PastRun[];
}

const safeId = (id: string) => { if (!/^[a-z0-9_]{1,60}$/.test(id)) throw new Error("Not an agent id"); return id; };

/** One agent's desk, read in one round (two queries in parallel). */
export async function deskView(agentId: string, agentName: string): Promise<DeskView> {
  safeId(agentId);
  const [mem, runs] = await Promise.all([
    db().from("agent_memory").select("id, grp, text, source, source_tag, trust, state, created_at").eq("agent_id", agentId)
      .in("grp", ["standing_order", "note", "lesson", "working", "left_off"]).in("state", ["kept", "proposed"])
      .order("created_at", { ascending: false }).limit(200),
    db().from("agent_runs").select("id, started_at, trigger, status, summary").eq("agent_id", agentId)
      .in("trigger", ["cron", "manual", "chain", "event"]).in("status", ["ok", "failed"])
      .order("started_at", { ascending: false }).limit(20),
  ]);
  const rows = (mem.data ?? []) as DeskRow[];
  const lines = notebook(rows, agentName);
  return {
    leftOff: leftOffOf(rows), lines, agentCount: agentLines(lines), cap: NOTEBOOK_LINES,
    past: pastWork((runs.data ?? []) as { id: string; started_at: string; trigger: string; status: string; summary: string | null }[]),
  };
}
