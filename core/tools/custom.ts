import "server-only";
// Custom-server tools for a run (docs/custom-servers.md, slice 2). A tool the owner turned on, on a
// server added by its address, becomes a read tool an agent can be granted on the builder's Tools
// step. It isn't on the tool list in code: it is built here, from the server's row as accepted,
// for one run at a time, and only after that server's tool check passes right before the run.
//
// What holds for every custom tool:
// - It only reads (the server says so and the owner turned it on); there are no custom reports or actions.
// - Its inputs are checked in code like any tool's, the owner's pins are laid over them, and they
//   weigh at most 2 KB.
// - Its reply is untrusted data, cut to 20,000 characters, with no numbers worked out in code and
//   no rows an action could name, so it can never choose a recipient, URL, product or category.
// - At most 20 custom calls a run (core/runner.ts counts them).
import { callCustomTool, callCustomToolData, callHostedTool, hostedExtras, listCustomServers, mcpStatus, readyCustomServers, sampleCustomNumbers, type HostedExtras } from "@/integrations/mcp";
import { EXTRA_SERVERS, hostedToolId, partsOfHostedId } from "@/core/hosted-tool-rules";
import { MCP_SERVERS, type McpId } from "@/core/mcp-rules";
import { cantTurnOn, customParams, customToolId, serverOfToolId, type CustomServer } from "@/core/custom-mcp-rules";
import { findNumbers, numberFrom, numberSources, unpinned, type NumberSource, type SeenNumber } from "@/core/goal-number-rules";
import type { Reading } from "@/core/goal-rules";
import type { ToolDef } from "./types";

/** The read tools a server's turned-on tools become, exactly as the owner accepted them. */
export function customDefs(c: CustomServer): ToolDef[] {
  return Object.entries(c.toolsOn).flatMap(([name, on]): ToolDef[] => {
    const t = c.tools.find((x) => x.name === name);
    if (!t || cantTurnOn(t) || t.fingerprint !== on.fingerprint) return [];
    return [{
      id: customToolId(c.id, name), label: on.label,
      detail: `${on.line.replace(/[.\s]+$/, "")}. From ${c.name}, a server you added, so what it returns is outside data`,
      kind: "read", group: "custom", params: customParams(t.inputs, on.pins), trusted: false, needs: [], costUsd: 0,
      run: async (input) => ({ data: await callCustomTool(c.id, name, input) }),
    }];
  });
}

/** A hosted server's extra tools the owner turned on (slice 4b), built the same way: read only, untrusted reply. */
export function hostedDefs(server: McpId, x: HostedExtras): ToolDef[] {
  const name0 = MCP_SERVERS[server].name;
  return Object.entries(x.on).flatMap(([name, on]): ToolDef[] => {
    const t = x.listed.find((l) => l.name === name);
    const id = hostedToolId(server, name);
    if (!t || !id || cantTurnOn(t) || t.fingerprint !== on.fingerprint) return [];
    return [{
      id, label: on.label,
      detail: `${on.line.replace(/[.\s]+$/, "")}. One of ${name0}’s own tools that you turned on, so what it returns is outside data`,
      kind: "read", group: "custom", params: customParams(t.inputs, on.pins), trusted: false, needs: [], costUsd: 0,
      run: async (input) => ({ data: await callHostedTool(server, name, input) }),
    }];
  });
}

/** The hosted extra tools a run may use: the server must be connected and not paused; its tool check runs on the call. */
async function loadHostedTools(granted: readonly string[]): Promise<{ tools: Record<string, ToolDef>; notes: string[] }> {
  const tools: Record<string, ToolDef> = {};
  const notes: string[] = [];
  const servers = [...new Set(granted.map((id) => partsOfHostedId(id)?.server).filter((s): s is McpId => !!s))];
  for (const server of servers) {
    const mine = granted.filter((id) => partsOfHostedId(id)?.server === server);
    const [s, x] = await Promise.all([mcpStatus(server).catch(() => null), hostedExtras(server).catch(() => null)]);
    const why = !s?.connected ? "it isn’t connected" : s.paused ? "it is paused" : !x ? "its tool list isn’t saved yet" : null;
    if (why) { notes.push(`${mine.length} of ${MCP_SERVERS[server].name}’s own tool${mine.length === 1 ? "" : "s"}, because ${why}`); continue; }
    const defs = new Map(hostedDefs(server, x!).map((d) => [d.id, d]));
    for (const id of mine) {
      const d = defs.get(id);
      if (d) tools[id] = d; else notes.push(`one of ${MCP_SERVERS[server].name}’s own tools that is turned off now`);
    }
  }
  return { tools, notes };
}

/**
 * The custom tools a run may use, from the ids its spec grants. Each server they're on must be
 * connected, not paused, and pass its tool check now; `notes` says, in words, what isn't offered
 * and why.
 */
export async function loadCustomTools(granted: readonly string[]): Promise<{ tools: Record<string, ToolDef>; notes: string[] }> {
  const hosted = granted.some((id) => partsOfHostedId(id)) ? await loadHostedTools(granted) : { tools: {}, notes: [] };
  const servers = [...new Set(granted.map(serverOfToolId).filter((s): s is string => !!s))];
  if (!servers.length) return hosted;
  const ready = await readyCustomServers(servers);
  const tools: Record<string, ToolDef> = { ...hosted.tools };
  const notes: string[] = [...hosted.notes];
  for (const r of ready) {
    const mine = granted.filter((id) => serverOfToolId(id) === r.id);
    if (!r.ok || !r.server) { notes.push(`${mine.length} tool${mine.length === 1 ? "" : "s"} from a server you added, because ${r.why}`); continue; }
    const defs = new Map(customDefs(r.server).map((d) => [d.id, d]));
    for (const id of mine) {
      const d = defs.get(id);
      if (d) tools[id] = d; else notes.push(`a tool from ${r.server.name} that is turned off now`);
    }
  }
  return { tools, notes };
}

/** Every turned-on custom tool, by server, for the builder: no network, only the rows and whether each server is connected and not paused. */
export async function customMenu(): Promise<{ server: CustomServer; setUp: boolean; why: string | null; tools: ToolDef[] }[]> {
  const servers = await listCustomServers();
  return Promise.all(servers.map(async (c) => {
    const s = await mcpStatus(c.id).catch(() => null);
    const why = !s?.connected ? "Not connected" : s.paused ? `Paused: ${s.lastError ?? "its sign-in stopped working"}` : null;
    return { server: c, setUp: !why, why, tools: customDefs(c) };
  }));
}

/** Every turned-on hosted extra tool, by server, for the builder: no network. */
export async function hostedMenu(): Promise<{ server: McpId; setUp: boolean; why: string | null; tools: ToolDef[] }[]> {
  const rows = await Promise.all(EXTRA_SERVERS.map(async (server) => {
    const [s, x] = await Promise.all([mcpStatus(server).catch(() => null), hostedExtras(server).catch(() => null)]);
    if (!x || !Object.keys(x.on).length) return null;
    const why = !s?.connected ? "Not connected" : s.paused ? `Paused: ${s.lastError ?? "its sign-in stopped working"}` : null;
    return { server, setUp: !why, why, tools: hostedDefs(server, x) };
  }));
  return rows.filter((r): r is NonNullable<typeof r> => !!r);
}

// ---- Goal numbers (card 133, core/goal-number-rules.ts): every number code found in a turned-on tool's reply.

/** How old the numbers found in a tool's reply may get before the daily goal reading finds them again. */
export const SEEN_MAX_AGE_MS = 20 * 3600_000;

/**
 * Finds the numbers for goals again on each server whose turned-on tools haven't been called within SEEN_MAX_AGE_MS
 * (the daily goal reading runs it, core/goal-readings.ts). A server that can't be reached keeps what it had.
 */
export async function refreshOwnNumbers(now = Date.now()): Promise<void> {
  const servers = await listCustomServers();
  await Promise.all(servers.filter((c) => Object.keys(c.toolsOn).some((t) => {
    const at = c.seen?.[t]?.at;
    return !at || now - Date.parse(at) > SEEN_MAX_AGE_MS;
  })).map((c) => sampleCustomNumbers(c.id).catch(() => undefined)));
}

/** Every goal number on the business's servers. No network: the rows only. */
export async function ownNumberSources(): Promise<NumberSource[]> {
  return numberSources(await listCustomServers());
}

/**
 * Reads one goal number: the server must be connected, not paused and pass its tool check now; the
 * tool is called with its pins only (no model, no other input); code reads the field. Anything else
 * reads as an error the goal page shows.
 */
export async function readOwnNumber(s: NumberSource): Promise<Reading> {
  const [r] = await readyCustomServers([s.serverId]);
  if (!r?.ok || !r.server) return { error: r?.why || "the server isn't ready" };
  const on = r.server.toolsOn[s.tool], t = r.server.tools.find((x) => x.name === s.tool);
  if (!on || !t) return { error: `${s.toolLabel} isn't turned on for ${r.server.name} any more` };
  if (cantTurnOn(t) || t.fingerprint !== on.fingerprint) return { error: `${r.server.name} changed ${s.tool}; accept the change on Connections` };
  if (unpinned(t, on).length) return { error: `${s.tool} needs ${unpinned(t, on).join(", ")} pinned` };
  return numberFrom(await callCustomToolData(r.server.id, s.tool, {}), s.number.field);
}

// ---- Hosted extra tools as goal numbers (goals from connector numbers slice 3, core/builtin-numbers.ts keeps them).

/**
 * The hosted extra tools code may call on its own, by grant id, with their labels: turned on, unchanged, read-only, on a
 * connected and unpaused read sign-in, with every required input pinned. No network: the saved rows only.
 */
export async function hostedCallable(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  await Promise.all(EXTRA_SERVERS.map(async (server) => {
    const [st, x] = await Promise.all([mcpStatus(server).catch(() => null), hostedExtras(server).catch(() => null)]);
    if (!st?.connected || st.paused || !x) return;
    for (const [name, on] of Object.entries(x.on)) {
      const t = x.listed.find((l) => l.name === name), id = hostedToolId(server, name);
      if (id && t && !cantTurnOn(t) && t.fingerprint === on.fingerprint && !unpinned(t, on).length) out[id] = on.label;
    }
  }));
  return out;
}

/** Calls one hosted extra tool with its pins only (no model) and finds the numbers in its reply. */
export async function sampleHostedTool(id: string): Promise<SeenNumber[]> {
  const h = partsOfHostedId(id);
  if (!h) return [];
  return findNumbers(await callHostedTool(h.server, h.name, {}));
}

/** Reads one hosted extra tool's goal number now, the same way. */
export async function readHostedNumber(s: NumberSource): Promise<Reading> {
  const h = partsOfHostedId(s.tool);
  if (!h) return { error: "that isn't one of a hosted server's tools" };
  return numberFrom(await callHostedTool(h.server, h.name, {}), s.number.field);
}
