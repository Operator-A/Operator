// Goal numbers from built-in connectors (goals from connector numbers slice 3, docs/company-mode.md). A built-in read or
// calculate tool (core/tools/catalog.ts) already returns the numbers it worked out in code under `numbers`. Code calls
// each one an agent holds, that takes no input it must be given and costs nothing, with its default inputs only (no
// model), keeps those numbers (policies key `builtin_numbers`), and offers each as a goal number under its connector,
// like a number from a server you added. A hosted server's extra tool the owner turned on (Mercury's or Klaviyo's own,
// core/hosted-tool-rules.ts) is looked at the same way when it needs no input, and its reply read like a custom tool's
// (`findNumbers`); it is kept under its grant id. Pure, so check:builtin-numbers can test it.
import { MAX_NUMBER, MAX_SEEN, FIELD, labelOfField, numberKey, readSeen, unitOfField, type NumberSource, type SeenNumber, type SeenTool } from "./goal-number-rules";
import { MCP_SERVERS, type McpId } from "./mcp-rules";
import { partsOfHostedId } from "./hosted-tool-rules";
import { onClaudeSide, type Param, type ToolDef } from "./tools/types";

/** The policies key the found numbers are kept under. */
export const BUILTIN_KEY = "builtin_numbers";
/** At most this many tools are called in one look. */
export const MAX_BUILTIN_TOOLS = 24;

/** A tool's `needs` setting (core/tools/shared.ts) and the built-in server it means. A tool that needs anything else isn't sampled. */
export const NEED_SERVER: Readonly<Record<string, McpId>> = {
  SHOPIFY_CONNECTED: "shopify", MERCURY_CONNECTED: "mercury", KLAVIYO_CONNECTED: "klaviyo", ANALYTICS_CONNECTED: "ga4", STRIPE_CONNECTED: "stripe",
  QUICKBOOKS_CONNECTED: "quickbooks", SQUARE_CONNECTED: "square", MAILCHIMP_CONNECTED: "mailchimp", WOO_CONNECTED: "woo", HUBSPOT_CONNECTED: "hubspot",
  META_CONNECTED: "meta", CALENDAR_CONNECTED: "calendar", GITHUB_CONNECTED: "github", GMAIL_CONNECTED: "gmail_read",
};

/** The server a tool reads, when every setting it needs is a connection to that one server. */
export function serverOfTool(t: Pick<ToolDef, "needs">): McpId | null {
  const s = [...new Set(t.needs.map((n) => NEED_SERVER[n] ?? null))];
  return s.length === 1 && s[0] ? s[0] : null;
}

/** Every input has a default or may be left out, so code can call it with nothing typed. */
const callableAlone = (params: readonly Param[]) => params.every((p) => p.type === "int" || ((p.type === "enum" || p.type === "text" || p.type === "number" || p.type === "bool" || p.type === "pick" || p.type === "url" || p.type === "email") && (p.optional || (p.type === "enum" && p.default != null))));

/**
 * Whether code may call a tool on its own to find its numbers: a read or calculate tool with code to run, on one built-in
 * connection, free, called with defaults only, and not one that depends on the agent's seat, pages or other agents.
 */
export function sampleable(t: ToolDef): boolean {
  return (t.kind === "read" || t.kind === "calculate") && !!t.run && !onClaudeSide(t) && !t.paramsFor && !t.seat && !t.codeOnly && t.costUsd === 0 && !!serverOfTool(t) && callableAlone(t.params);
}

/** The default input a sampled tool is called with: each int's default and each enum's default, nothing else. */
export function defaultInput(params: readonly Param[]): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const p of params) { if (p.type === "int") out[p.name] = p.default; else if (p.type === "enum" && p.default != null) out[p.name] = p.default; }
  return out;
}

/** The numbers a tool returned, kept like a custom tool's: plain finite fields, at most MAX_SEEN, in order. */
export function keepNumbers(numbers: unknown): SeenNumber[] {
  if (!numbers || typeof numbers !== "object" || Array.isArray(numbers)) return [];
  return Object.entries(numbers as Record<string, unknown>)
    .filter(([k, v]) => FIELD.test(k) && !k.includes(".") && typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= MAX_NUMBER)
    .slice(0, MAX_SEEN).map(([field, value]) => ({ field, value: value as number }));
}

/** Reads the saved policies value: a tool id to what code found. Anything else is dropped. */
export function readBuiltinSeen(raw: unknown): Record<string, SeenTool> {
  const tools = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>).tools : null;
  return readSeen(tools);
}

/** The measure key for a built-in tool's number: its own namespace, so it can't meet a custom server's. */
export const builtinKey = (server: McpId, tool: string, field: string) => numberKey(`builtin:${server}`, tool, field);

/**
 * Every number found in built-in tools, as goal number sources under their connector. `tools` gives each catalog tool's
 * label and server; `extras` each hosted extra tool still turned on and callable alone, by grant id, with its label.
 */
export function builtinSources(seen: Record<string, SeenTool>, tools: Readonly<Record<string, ToolDef>>, extras: Readonly<Record<string, string>> = {}): NumberSource[] {
  const out: NumberSource[] = [];
  for (const [id, s] of Object.entries(seen)) {
    const h = partsOfHostedId(id);
    const t = h ? null : tools[id];
    const server = h ? (id in extras ? h.server : null) : t && sampleable(t) ? serverOfTool(t) : null;
    if (!server) continue;
    const label = h ? extras[id] : t!.label;
    for (const n of s.numbers) {
      out.push({ key: builtinKey(server, id, n.field), serverId: server, server: MCP_SERVERS[server].name, tool: id, toolLabel: label, builtin: true,
        number: { field: n.field, label: labelOfField(n.field), unit: unitOfField(n.field), shape: "floor" }, value: n.value, at: s.at });
    }
  }
  return out;
}

/**
 * The tools to look at now: held by an agent, sampleable (a hosted extra: in `extras`), on a connected server, not looked
 * at in `maxAgeMs`, at most MAX_BUILTIN_TOOLS.
 */
export function toolsToSample(held: Iterable<string>, tools: Readonly<Record<string, ToolDef>>, connected: (s: McpId) => boolean, seen: Record<string, SeenTool>, now: number, maxAgeMs: number, extras: Readonly<Record<string, string>> = {}): string[] {
  const out: string[] = [];
  for (const id of new Set(held)) {
    const h = partsOfHostedId(id);
    const t = h ? null : tools[id];
    const server = h ? (id in extras ? h.server : null) : t && sampleable(t) ? serverOfTool(t) : null;
    if (!server || !connected(server)) continue;
    const at = seen[id]?.at;
    if (at && now - Date.parse(at) < maxAgeMs) continue;
    out.push(id);
    if (out.length >= MAX_BUILTIN_TOOLS) break;
  }
  return out;
}
