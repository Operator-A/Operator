import "server-only";
// Projects from a number, slice 3 (docs/projects.md): the hire menu now, from the built-in agent packs, the tool list and
// which tools the business has connected. Reads only; the rules are in core/project-hire-rules.ts.
import { AGENT_PACKS } from "@/core/packs";
import { TOOLS } from "@/core/tools/catalog";
import { MCP_SERVERS, isMcpId } from "@/core/mcp-rules";
import type { Org } from "@/core/org";
import { hireMenu, type HireOption } from "@/core/project-hire-rules";
import { mcpStatuses } from "@/integrations/mcp";

/** The hire menu now: built-in agent packs on a connected tool, minus seats the chart already fills (hireMenu). */
export async function hireMenuNow(org: Org | null): Promise<HireOption[]> {
  const st = await mcpStatuses();
  const connected = new Set(Object.entries(st).filter(([, x]) => x.connected && !x.paused).map(([id]) => id));
  const taken = (org?.seats ?? []).filter((x) => x.holder === "agent").map((x) => x.title);
  return hireMenu(AGENT_PACKS, TOOLS, connected, (id) => (isMcpId(id) ? MCP_SERVERS[id].name : id), taken);
}
