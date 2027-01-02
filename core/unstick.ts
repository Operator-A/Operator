import "server-only";
// The facts a stuck job step's fix is worked out from (docs/job-maps.md, jobs unblock slice 1): which connections are
// paused now, by the name their errors use, and the business's sites with their sign-ins. One read round; the words and
// the choice are in core/unstick-rules.ts. Reads no secret.
import { listSites } from "@/core/browser-sites";
import { MCP_SERVERS, isMcpId } from "@/core/mcp-rules";
import { mcpStatuses } from "@/integrations/mcp";
import type { SiteRow } from "@/core/browser-site-rules";
import type { ConnFact } from "@/core/unstick-rules";

export async function unstickFacts(): Promise<{ conns: ConnFact[]; sites: SiteRow[] }> {
  const [st, sites] = await Promise.all([mcpStatuses().catch(() => ({})), listSites().catch(() => null)]);
  const conns = Object.entries(st as Record<string, { paused: boolean; toolsOff?: Record<string, string> }>)
    .filter(([id]) => isMcpId(id))
    .map(([id, s]) => ({ id, name: MCP_SERVERS[id as keyof typeof MCP_SERVERS].name, paused: !!s.paused, off: Object.keys(s.toolsOff ?? {}) }));
  return { conns, sites: sites ?? [] };
}
