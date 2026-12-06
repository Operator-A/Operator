// A hosted server's other tools (connections at a glance slice 4b, decided 2026-12-05, docs/connections.md).
// Mercury's and Klaviyo's own servers list far more tools than OPERATOR's profiles name. The Tools tab lists
// every one; the owner may turn on one that the server says only reads, with plain inputs, on the read
// sign-in only (never a write sign-in), and give it to agents like any read tool. Pure, so check:hosted-tools
// can test it. The same limits as a custom server's tools hold (core/custom-mcp-rules.ts): only read-only tools,
// a changed tool is turned off, the reply is untrusted data and never picks a recipient, URL, product or category.
import { MCP_SERVERS, type McpId } from "@/core/mcp-rules";
import { cantTurnOn, isCustomToolId, readToolList, type CustomTool, type ToolOn } from "@/core/custom-mcp-rules";

/** Hosted read sign-ins whose other tools may be turned on: their own page, no write tools on that sign-in. */
export const EXTRA_SERVERS = (Object.keys(MCP_SERVERS) as McpId[]).filter((id) => MCP_SERVERS[id].auth === "oauth" && MCP_SERVERS[id].writeTools.length === 0);
export const isExtraServer = (id: string): id is McpId => (EXTRA_SERVERS as string[]).includes(id);

/** The tools on the server that the profile doesn't name: the ones listed as Off until the owner turns one on. */
export function otherTools(id: McpId, listed: readonly CustomTool[]): CustomTool[] {
  const named = new Set<string>([...MCP_SERVERS[id].readTools, ...MCP_SERVERS[id].writeTools.map((w) => w.tool)]);
  return listed.filter((t) => !named.has(t.name));
}

/** What the tool check keeps of a server's list: every tool read plainly, at most 200. */
export const keepListed = (raw: readonly unknown[]): CustomTool[] => readToolList(raw);

/** Why the owner can't turn this tool on, or null when they can. */
export function cantTurnOnHosted(id: string, t: CustomTool | undefined): string | null {
  if (!isExtraServer(id)) return "Only a hosted server’s read sign-in can have extra tools turned on.";
  if (!t) return "That tool isn’t on the server’s list at its last check.";
  if (otherTools(id, [t]).length === 0) return "That tool is already named in OPERATOR’s code.";
  return cantTurnOn(t);
}

/** A tool's plain name: the server's title, or its name split into words ("listCards" -> "List cards"). */
export function plainName(t: Pick<CustomTool, "name" | "title">): string {
  const raw = t.title || t.name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ");
  const words = raw.replace(/<[^>]*>/g, " ").replace(/[^\p{L}\p{N} ,.'’&()/-]+/gu, " ").replace(/\s+/g, " ").trim().toLowerCase();
  return (words.charAt(0).toUpperCase() + words.slice(1)).slice(0, 60) || t.name.slice(0, 60);
}
const firstLine = (about: string) => (about.match(/^.*?[.!?](\s|$)/)?.[0] ?? about).replace(/https?:\/\/\S+|www\.\S+|[<>]/gi, "").trim().slice(0, 140);

/** One row of the Tools tab's Off list: why it can't be turned on (null when the owner can). */
export interface OffTool { name: string; label: string; line: string; why: string | null }

/** The Off list for a hosted server: every tool the profile doesn't name and the owner hasn't turned on, read-only ones first. */
export function offList(id: McpId, listed: readonly CustomTool[], on: Record<string, ToolOn>): OffTool[] {
  return otherTools(id, listed).filter((t) => !on[t.name])
    .map((t) => ({ name: t.name, label: plainName(t), line: firstLine(t.about) || "No description from the server.", why: cantTurnOnHosted(id, t) }))
    .sort((a, b) => Number(!!a.why) - Number(!!b.why) || a.label.localeCompare(b.label));
}

/** A turned-on tool as the owner's tap saves it: the server's title (or name) and the first line of its description. */
export function turnOn(t: CustomTool): ToolOn {
  return { label: plainName(t), line: firstLine(t.about) || `The ${t.name} tool.`, pins: {}, fingerprint: t.fingerprint };
}

/** After a tool check: the turned-on tools that still match the server, and those turned off (gone, changed, or no longer read-only). */
export function keepOn(on: Record<string, ToolOn>, live: readonly CustomTool[]): { on: Record<string, ToolOn>; turnedOff: string[] } {
  const by = new Map(live.map((t) => [t.name, t]));
  const next: Record<string, ToolOn> = {};
  const turnedOff: string[] = [];
  for (const [name, o] of Object.entries(on)) {
    const t = by.get(name);
    if (!t || t.fingerprint !== o.fingerprint || cantTurnOn(t)) turnedOff.push(name); else next[name] = o;
  }
  return { on: next, turnedOff };
}

// ---- Granting: a turned-on hosted tool's id in an agent's spec

const HOSTED_ID = /^h_([a-z_]{2,20})__([A-Za-z0-9_-]{1,80})$/;
/** A granted hosted tool's id: `h_<server>__<name>`. Tool names that need escaping can't be granted. */
export const hostedToolId = (server: McpId, name: string): string | null => (/^[A-Za-z0-9_-]{1,80}$/.test(name) ? `h_${server}__${name}` : null);
export const isHostedToolId = (id: string) => { const m = HOSTED_ID.exec(id); return !!m && isExtraServer(m[1]); };
export function partsOfHostedId(id: string): { server: McpId; name: string } | null {
  const m = HOSTED_ID.exec(id);
  return m && isExtraServer(m[1]) ? { server: m[1], name: m[2] } : null;
}

/** A granted tool that isn't on the tool list in code: a custom server's, or a hosted server's extra one. Both are read-only and built for each run. */
export const isAddedToolId = (id: string) => isCustomToolId(id) || isHostedToolId(id);
