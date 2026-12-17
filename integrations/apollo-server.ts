import "server-only";
// Our own Apollo MCP server (docs/apollo.md, decided 2026-12-17). Apollo's hosted MCP server can send emails, run
// sequences and spend credits, so this one runs in the app over Apollo's REST API. It is the only file that calls
// Apollo, and only integrations/mcp.ts reaches it (lint). One key, limited in Apollo to two free searches: people at
// companies, and the contacts saved in the business's own account. It asks for no email address or phone, and has no
// create, update, delete, enrichment, sequence or email call (check:apollo and check:mcp fail on one).
import { MCP_PROTOCOL, checkedTools } from "@/core/mcp-rules";
import { APOLLO_API, APOLLO_PATHS, CONTACTS_TOOL, PEOPLE_TOOL, WIDE_PROBE, apolloQuery, checkApolloArgs, keyProblem, readContacts, readPeople } from "@/core/apollo-rules";

const TIMEOUT_MS = 25_000;
const DESCRIPTIONS: Record<string, string> = {
  [PEOPLE_TOOL]: "People at companies by website, title, seniority and place: name, title, company and whether Apollo holds an email. No addresses or phones. Free in Apollo.",
  [CONTACTS_TOOL]: "Contacts saved in the business's Apollo account: name, title, company and whether the email is verified. No addresses. Free in Apollo.",
};

async function ap(key: string, path: string, query = ""): Promise<{ status: number; json: unknown }> {
  const res = await fetch(`${APOLLO_API}${path}${query ? `?${query}` : ""}`, {
    method: path === WIDE_PROBE ? "GET" : "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "x-api-key": key.trim(), Accept: "application/json", "Cache-Control": "no-cache", "Content-Type": "application/json" },
  });
  const text = await res.text().catch(() => "");
  let json: unknown = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json };
}
const must = (r: { status: number; json: unknown }, what: string) => {
  if (r.status < 200 || r.status >= 300) {
    const j = r.json as { error?: unknown; message?: unknown } | null;
    throw new Error(`Apollo ${r.status} on ${what}: ${JSON.stringify(j?.error ?? j?.message ?? "").slice(0, 200)}`);
  }
  return r.json;
};

/**
 * Before a key is kept: both searches must answer with it (one result each, free), and a read we never use must be
 * refused, so a master key or one with more endpoints ticked is refused when pasted. Nothing is written.
 */
export async function checkApolloKey(key: string): Promise<{ name: string; workspace: string }> {
  const one = "page=1&per_page=1";
  const [people, contacts, probe] = await Promise.all([
    ap(key, APOLLO_PATHS[PEOPLE_TOOL], `q_organization_domains_list[]=apollo.io&${one}`),
    ap(key, APOLLO_PATHS[CONTACTS_TOOL], one),
    ap(key, WIDE_PROBE),
  ]);
  const problem = keyProblem(people.status, contacts.status, probe.status);
  if (problem) throw new Error(problem);
  const saved = Number((contacts.json as { pagination?: { total_entries?: unknown } } | null)?.pagination?.total_entries);
  return { name: "Apollo", workspace: Number.isFinite(saved) ? `searches only · ${saved} saved contacts` : "searches only" };
}

/** A JSON-RPC handler for one call, serving only the profile's tools, with the key the vault opened. */
export function apolloServer(key: string) {
  const offered = checkedTools("apollo").filter((t) => t in DESCRIPTIONS);
  const reply = (id: unknown, result: unknown) => ({ jsonrpc: "2.0", id, result });
  const toolError = (id: unknown, text: string) => reply(id, { isError: true, content: [{ type: "text", text }] });
  return async function handle(raw: unknown): Promise<unknown> {
    const req = (raw && typeof raw === "object" ? raw : {}) as { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: { name?: unknown; arguments?: unknown } };
    const id = req.id ?? null;
    if (req.jsonrpc !== "2.0" || typeof req.method !== "string") return { jsonrpc: "2.0", id, error: { code: -32600, message: "not a JSON-RPC 2.0 request" } };
    switch (req.method) {
      case "initialize":
        return reply(id, { protocolVersion: MCP_PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: "operator-apollo", version: "1" } });
      case "tools/list":
        return reply(id, { tools: offered.map((name) => ({ name, description: DESCRIPTIONS[name], annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false } })) });
      case "tools/call": {
        const name = typeof req.params?.name === "string" ? req.params.name : "";
        if (!offered.includes(name)) return toolError(id, `${name || "That"} isn't a tool this key serves.`);
        const a = checkApolloArgs(name, req.params?.arguments);
        if ("problem" in a) return toolError(id, `Input refused: ${a.problem}`);
        try {
          const j = must(await ap(key, APOLLO_PATHS[a.tool], apolloQuery(a)), a.tool === PEOPLE_TOOL ? "people search" : "saved contacts");
          const result = a.tool === PEOPLE_TOOL ? readPeople(j, a.page) : readContacts(j, a.page);
          return reply(id, { structuredContent: { result }, content: [{ type: "text", text: "ok" }] });
        } catch (e) {
          return toolError(id, e instanceof Error ? e.message : String(e));
        }
      }
      default:
        return { jsonrpc: "2.0", id, error: { code: -32601, message: `no method ${req.method}` } };
    }
  };
}
