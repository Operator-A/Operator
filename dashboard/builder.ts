import "server-only";
// Data for the agent builder (/build): the agents built in the app, and for one agent everything
// its screens show: the active spec and its versions, the tool list the flow picks from (each tool
// with its connection, docs/builder-flow.md), the models (Claude, and other providers once their key is saved), its standards from the memory
// store, and its latest runs step by step.
import { db } from "@/core/db";
import { BUDGET_CEILING, EFFORTS, NO_MODEL_KEYS, RUN_LIMITS, modelReady, type ModelKeys, readSpec, type AgentSpec} from "@/core/agent-spec";
import { SAFETY } from "@/core/runner";
import { TOOL_LIST } from "@/core/tools/catalog";
import { MODEL_LIST } from "@/integrations/models";
import { modelKeysReady } from "@/integrations/mcp";
import { PROVIDER_BY_ID } from "@/core/model-key-rules";
import { env } from "@/core/env";
import { CONNECTIONS, connOf, isSetUp, type ConnId, type CustomConnId } from "@/dashboard/connections";
import { customMenu, hostedMenu } from "@/core/tools/custom";
import { markOfCustom, type MarkData } from "@/core/connection-marks";
import { CUSTOM_WARNING } from "@/core/custom-mcp-rules";
import { health } from "@/dashboard/data";
import type { IntegrationId } from "@/dashboard/crew";

export interface BuildTool { id: string; label: string; detail: string; kind: string; group: string; conn: ConnId | CustomConnId; trusted: boolean; connected: boolean; needs: string[]; grantable: boolean; agents: string[] | "granted" | null; seat: "team" | "company" | "head" | null }
/** A connection as the flow shows it: plain data, set up or not (no values of keys). */
export interface FlowConn { id: ConnId | CustomConnId; name: string; sub: string; icon: string; builtIn: boolean; about: string; setUp: boolean; custom?: boolean;
  /** A server the owner added: its mark, worked out from its name and address (core/connection-marks.ts), never fetched. */
  mark?: MarkData }
/** Servers the owner added and their turned-on tools, as the builder offers them (docs/custom-servers.md, slice 2). */
export interface CustomMenu { tools: BuildTool[]; conns: FlowConn[] }
/** A model as the builder offers it: `ready` when it can run now (Claude always; another provider once its key is saved). */
export interface BuildModel { id: string; label: string; in: number; out: number; provider: string; providerName: string; ready: boolean; web: boolean }

// a tool is Connected when every setting it needs is present (values are never shown)
const SETTINGS: Record<string, unknown> = {
  SUPABASE_URL: env.supabaseUrl, SUPABASE_SERVICE_ROLE_KEY: env.supabaseServiceKey,
  RESEND_API_KEY: env.resendKey, BRIEF_FROM: env.briefFrom,
};
const GRANTABLE = new Set(["read", "calculate", "report", "action"]);

/**
 * The tools turned on on servers the owner added, each server as a connection of its own. No
 * network: whether a server is ready is its row's state; the tool check runs before every run.
 */
export async function customMenuFor(): Promise<CustomMenu> {
  const [servers, hosted] = await Promise.all([customMenu().catch(() => []), hostedMenu().catch(() => [])]);
  // A hosted server's extra tools the owner turned on sit under that server's own connection (slice 4b).
  const extras = hosted.flatMap(({ server, setUp, tools }) => {
    const conn = CONNECTIONS.find((c) => c.mcp === server)?.id;
    return conn ? tools.map((t): BuildTool => ({ id: t.id, label: t.label, detail: t.detail, kind: "read", group: "custom", conn, trusted: false, needs: [], connected: setUp, grantable: true, agents: null, seat: null })) : [];
  });
  return {
    conns: servers.map(({ server: c, setUp, why }): FlowConn => ({
      id: c.id as CustomConnId, name: c.name, sub: why ?? "A server you added", icon: "plug", builtIn: false, custom: true, setUp, mark: markOfCustom(c.name, c.url),
      about: `${new URL(c.url).host}. ${CUSTOM_WARNING} Only the tools you turned on on Connections show here, and they only read.`,
    })),
    tools: servers.flatMap(({ server: c, setUp, tools }) => tools.map((t): BuildTool => ({
      id: t.id, label: t.label, detail: t.detail, kind: "read", group: "custom", conn: c.id as CustomConnId, trusted: false, needs: [], connected: setUp, grantable: true, agents: null, seat: null,
    }))).concat(extras),
  };
}

/** The pick-lists the builder offers, all from code, plus the tools turned on on servers the owner added (`custom`). */
/** What the builder offers. `crew` names the agents (the Floor's roster) where a rule names one by id. */
export function builderMenu(crew: readonly { id: string; name: string }[] = [], h: Record<IntegrationId, boolean> = health(), custom: CustomMenu = { tools: [], conns: [] }, keys: ModelKeys = NO_MODEL_KEYS) {
  const SETTING: Record<string, unknown> = { ...SETTINGS, OWNER_EMAIL: h.email, SHOPIFY_CONNECTED: h.shopify, KLAVIYO_CONNECTED: h.klaviyo, NOTION_CONNECTED: h.notion, MERCURY_CONNECTED: h.mercury, GMAIL_CONNECTED: h.gmail, ANALYTICS_CONNECTED: h.ga4, CALENDAR_CONNECTED: h.calendar, CALENDAR_HOLDS_CONNECTED: h.calendar_holds, STRIPE_CONNECTED: h.stripe, MAILCHIMP_CONNECTED: h.mailchimp, MAILCHIMP_DRAFTS_CONNECTED: h.mailchimp_drafts, WOO_CONNECTED: h.woo, WOO_NOTES_CONNECTED: h.woo_notes, HUBSPOT_CONNECTED: h.hubspot, HUBSPOT_DEALS_CONNECTED: h.hubspot_deals, META_CONNECTED: h.meta, META_PAUSES_CONNECTED: h.meta_pauses, QUICKBOOKS_CONNECTED: h.quickbooks, SQUARE_CONNECTED: h.square, GITHUB_CONNECTED: h.github };
  return {
    // the desk's own tools come with the desk (docs/desk.md), never offered on Can do
    tools: [...TOOL_LIST.filter((t) => t.group !== "desk").map((t): BuildTool => ({ id: t.id, label: t.label, detail: t.detail, kind: t.kind, group: t.group, conn: connOf(t), trusted: t.trusted, needs: [...t.needs], connected: t.needs.every((k) => !!SETTING[k]), grantable: GRANTABLE.has(t.kind), agents: t.agents === "granted" ? "granted" : t.agents ? [...t.agents] : null, seat: t.seat ?? null })), ...custom.tools],
    agentNames: Object.fromEntries(crew.map((a) => [a.id, `${a.name} (${a.id})`])) as Record<string, string>,
    models: MODEL_LIST.map((m): BuildModel => ({
      id: m.id, label: m.label, in: m.in, out: m.out, provider: m.provider, providerName: m.provider === "anthropic" ? "Claude" : PROVIDER_BY_ID[m.provider].name,
      ready: modelReady(m.id, keys), web: m.caps.includes("anthropic-web-search"),
    })),
    efforts: [...EFFORTS],
    limits: RUN_LIMITS,
    budgetCeiling: BUDGET_CEILING,
    safety: SAFETY,
    conns: [...CONNECTIONS.map((c): FlowConn => ({ id: c.id, name: c.name, sub: c.sub, icon: c.icon ?? "plug", builtIn: c.builtIn, about: c.does, setUp: isSetUp(c, h) })), ...custom.conns],
  };
}
export type BuilderMenu = ReturnType<typeof builderMenu>;

type DefRow = { agent_id: unknown; spec: unknown };
/** Agents whose saved spec reads this one's result (agent_output with it picked), for the map's Used by column. */
const usedByOf = (agentId: string, defs: DefRow[]) => defs.filter((d) => d.agent_id !== agentId).flatMap((d) => {
  const { spec } = readSpec(d.spec, d.agent_id as string);
  return spec.tools.includes("agent_output") && spec.readsFrom.some((r) => r.agentId === agentId) ? [{ id: d.agent_id as string, name: spec.name }] : [];
}).sort((x, y) => x.name.localeCompare(y.name));

/** What the agent map needs from the database: the active spec and which agents use its result. Null without a saved spec. */
export async function mapFor(agentId: string): Promise<{ spec: AgentSpec; usedBy: { id: string; name: string }[] } | null> {
  const { data, error } = await db().from("agent_defs").select("agent_id, spec").eq("active", true);
  if (error) return null;
  const mine = (data ?? []).find((d) => d.agent_id === agentId);
  return mine ? { spec: readSpec(mine.spec, agentId).spec, usedBy: usedByOf(agentId, data ?? []) } : null;
}

/** One run's tool calls, for laying the run over the map. Empty for runs from before the engine (an agent's old code logged none). */
export async function mapSteps(runId: string): Promise<{ kind: string; tool: string | null; ok: boolean; ms: number }[]> {
  const { data, error } = await db().from("run_steps").select("kind, tool, ok, ms").eq("run_id", runId).order("idx");
  return error ? [] : (data ?? []).map((s) => ({ kind: s.kind, tool: s.tool, ok: !!s.ok, ms: Number(s.ms ?? 0) }));
}

/** Provider keys for the builder's model picker; none when the vault can't be read, so only Claude is offered. */
export const builderModelKeys = (): Promise<ModelKeys> => modelKeysReady().catch(() => NO_MODEL_KEYS);
