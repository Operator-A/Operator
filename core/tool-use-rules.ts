// The owner sets what each agent may do with each tool (connections at a glance slice 2, decided 2026-12-05):
// Off, Ask me or Allow, per agent and per tool, on a connection's Tools tab and on the agent page. Pure: no
// database, so `npm run check:tool-use` tests it. The server action (dashboard/actions.ts setToolUse) reads the
// agent's live version and level, calls planUse, and saves what it returns.
//
// What a pick means:
// - Off: the agent's live version no longer holds the catalog tools behind it; a write tool's level goes back to
//   Ask me, so anything waiting in its undo window is cancelled.
// - Ask me (write tools only): the agent holds the tool; every action is an approval card.
// - Allow: a read tool is held; a write tool is held at Allow (core/trust-rules.ts levelFor), so it runs after the
//   undo window. The safety floor (refusals, caps, fresh checks) holds at every level, in the gateway.
// A write tool that code lets only some agents hold (`agents` on its catalog entry) can't be given to another.
import { actionOpenTo, actionWho } from "@/core/tools/types";
import { levelFor, type Level, type OwnerUse } from "@/core/trust-rules";
import { allowLocked, allowLockedWhy, type Stage } from "@/core/lifecycle-rules";

export interface UseDef { id: string; label: string; kind: string; becomes?: string; agents?: readonly string[] | "granted" }

export interface UsePlan {
  /** The live version's tools after the change. */
  tools: string[];
  added: string[];
  removed: string[];
  /** The write tool's gateway action type and its new level, when it changes. */
  level: { action: string; to: Level } | null;
  /** What lets the agent do more: these need real runs on and the owner's confirm. */
  looser: string[];
}

const READS = new Set(["read", "calculate"]);

/**
 * The change for one agent and one tool row. `kind` is the row's kind; `defs` the catalog tools behind it;
 * `tools` the agent's live tools; `level` its stored level for the row's action type (null for a read).
 */
export function planUse(o: { kind: "write" | "read" | "report"; defs: readonly UseDef[]; agentId: string; tools: readonly string[]; level: Level | null; use: OwnerUse;
  /** Its stage (docs/lifecycle.md): a new hire or an agent in training can't have a write on Allow. Null before the migration. */
  stage?: Stage | null; name?: string }): UsePlan | { problem: string } {
  if (o.kind === "report") return { problem: "Reports are given on the agent’s page, under Saves its result to." };
  const write = o.kind === "write";
  const cands = o.defs.filter((d) => (write ? d.kind === "action" && !!d.becomes : READS.has(d.kind)));
  if (!cands.length) return { problem: "No agent tool uses this one yet, so there’s nothing to give." };
  const action = write ? cands[0].becomes! : null;
  const held = cands.filter((d) => o.tools.includes(d.id)).map((d) => d.id);
  const now: Level = o.level ?? "draft";

  if (o.use === "off") {
    if (!held.length) return { problem: "It’s already Off for this agent." };
    return { tools: o.tools.filter((t) => !held.includes(t)), added: [], removed: held, level: write && now !== "draft" ? { action: action!, to: "draft" } : null, looser: [] };
  }
  if (!write && o.use === "ask") return { problem: "A read-only tool is Off or Allow: it changes nothing, so there’s no card to ask with." };

  const open = cands.filter((d) => d.kind !== "action" || actionOpenTo(d, o.agentId));
  if (!open.length) return { problem: `Only ${actionWho(cands[0])} may hold “${cands[0].label}”. That rule is in code.` };
  const added = held.length ? [] : open.map((d) => d.id);
  const tools = [...o.tools, ...added];
  const looser: string[] = [];
  for (const id of added) { const d = cands.find((c) => c.id === id)!; if (d.kind === "action") looser.push(`gives it the action “${d.label}”`); }
  let level: UsePlan["level"] = null;
  if (write) {
    const to = levelFor(o.use, held.length ? now : "draft");
    if (to !== "draft" && allowLocked(o.stage ?? null)) return { problem: allowLockedWhy(o.name ?? "This agent", o.stage ?? null) };
    if (to !== now) level = { action: action!, to };
    if (to !== "draft" && (now === "draft" || !held.length)) looser.push(`lets “${cands[0].label}” go out without asking you first, after the undo window`);
  }
  if (!added.length && !level) return { problem: `It’s already ${o.use === "ask" ? "Ask me" : "Allow"} for this agent.` };
  return { tools, added, removed: [], level, looser };
}
