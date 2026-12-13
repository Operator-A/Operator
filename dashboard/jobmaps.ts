import { teammateChoices, type TeammateChoice } from "@/core/teammates";
import "server-only";
// Jobs (docs/job-maps.md, slice 1): what the Jobs pages show, built on the server from core/jobmaps.ts. The pages read
// in one round each (docs/speed.md): the jobs with their latest runs and steps, or one job with its runs and one run's steps.
import { getHealth, healthNow } from "./data";
import { SETTINGS, builderMenu, builderModelKeys } from "./builder";
import { toolGaps } from "@/core/tool-gap-rules";
import { TOOL_LIST } from "@/core/tools/catalog";
import { MCP_SERVERS, type McpId } from "@/core/mcp-rules";
import { listSites } from "@/core/browser-sites";
import { BROWSER_SUBMIT_GRANT } from "@/core/browser-form-rules";
import type { IntegrationId } from "./crew";
import { controlsOn } from "./session";
import { orgOn } from "@/core/org-switch";
import { modelReady } from "@/core/agent-spec";
import { PROVIDER_BY_ID } from "@/core/model-key-rules";

/** "Needs an OpenAI key", "Needs the AI Gateway key": the words under a model with no key yet. */
const keyName = (name: string) => name.replace(/\s*\(.*\)$/, "");
const keyNeeds = (name: string) => (name === "AI Gateway" ? "Needs the AI Gateway key" : `Needs ${/^[AEIOUX]/i.test(name) ? "an" : "a"} ${name.replace(/\s*\(.*\)$/, "")} key`);
import { MODEL_LIST } from "@/integrations/models";
import { IMAGE_MODELS } from "@/core/image-rules";
import { VIDEO_MODELS, videoCost } from "@/core/video-rules";
import type { ModelKeys } from "@/core/agent-spec";
import type { PreflightFacts, ToolFix } from "@/core/jobmap-rules";
import { claimDueStarts, deptNames, noteStart, startRun } from "@/core/jobmaps";
import { CONN_BY_ID, connHref, connMark, connOf, connOfId, type ConnId } from "./connections";
import type { MarkData } from "@/core/connection-marks";
import { DRAFT_MODELS, type DraftTool } from "@/core/job-draft-rules";

/** What preflight checks against, read now: models with a key, tools whose connection is set up, and real runs on. */
export async function preflightFacts(signedIn = true): Promise<PreflightFacts> {
  const [h, keys, on, sites] = await Promise.all([signedIn ? getHealth() : healthNow(), builderModelKeys(), orgOn().catch(() => false), listSites().catch(() => null)]);
  const menu = builderMenu([], h, { tools: [], conns: [] }, keys);
  return {
    modelsReady: new Set(MODEL_LIST.filter((m) => modelReady(m.id, keys)).map((m) => m.id)),
    picturesReady: new Set(IMAGE_MODELS.filter((m) => keys[m.provider]).map((m) => m.id)),
    videosReady: new Set(VIDEO_MODELS.filter((m) => keys[m.provider]).map((m) => m.id)),
    keyOf: Object.fromEntries(MODEL_LIST.flatMap((m) => (m.provider !== "anthropic" && PROVIDER_BY_ID[m.provider] ? [[m.id, { key: keyName(PROVIDER_BY_ID[m.provider].name), label: m.label }] as const] : []))),
    connected: new Set(menu.tools.filter((t) => t.connected).map((t) => t.id)),
    realRunsOn: on && controlsOn(),
    fixes: toolFixes(h),
    formSites: sites ? sites.filter((x) => x.canSend).length : 0,
    formTools: new Set([BROWSER_SUBMIT_GRANT]),
  };
}

/**
 * For each tool that isn't ready, its first gap and the connection page that fixes it: the sign-in's own connection
 * (the Browser key lives on Web, Klaviyo drafts on Klaviyo), opened on its Sign-ins tab. From code only.
 */
export function toolFixes(h: Record<IntegrationId, boolean>): Record<string, ToolFix> {
  const out: Record<string, ToolFix> = {};
  for (const t of TOOL_LIST) {
    const gap = toolGaps(t, h, SETTINGS)[0];
    if (!gap) continue;
    const at = gap.signIn ? connOfId(gap.signIn) : null;
    const id: ConnId = at?.id ?? connOf(t);
    const c = CONN_BY_ID[id];
    if (!c) continue;
    const server = gap.signIn && gap.signIn in MCP_SERVERS ? MCP_SERVERS[gap.signIn as McpId] : null;
    // a sign-in named apart from its connection says which one (the Browser sign-in on Web, Klaviyo campaign drafts on Klaviyo)
    const what = server && server.name !== c.name ? `the ${server.name} sign-in on ${c.name}` : c.name;
    out[t.id] = { conn: c.name, what, href: c.builtIn ? "/connections" : connHref(id, "signins") };
  }
  return out;
}

export interface MenuTool { id: string; label: string; detail: string; connected: boolean }
/** One connected tool (Shopify, Klaviyo…) and what it can really read and write, from the catalog in code. */
export interface ToolGroupView { id: string; name: string; mark: MarkData | null; connected: boolean; href: string; reads: MenuTool[]; writes: MenuTool[] }
export interface EditorMenu {
  /** needs: which key a model with none saved is waiting on, e.g. "Needs an OpenAI key" (jobs slice 5b) */
  models: { id: string; label: string; ready: boolean; needs?: string }[];
  reads: MenuTool[];
  actions: MenuTool[];
  /** reads and writes grouped by the connection they belong to; connected ones first */
  groups: ToolGroupView[];
  /** department names to offer: the old departments' and the labels already on jobs */
  departments: string[];
  /** Teammates the owner may put on a step (jobs slice 3b), each with its how as it holds it now */
  teammates: TeammateChoice[];
  /** Picture models a picture step may pick (jobs slice 5a): ready once their provider's key is saved */
  pictures: PictureChoice[];
  /** Video models a video step may pick (jobs slice 5c): ready once a Runway key is saved */
  videos: VideoChoice[];
}
export interface VideoChoice { id: string; label: string; ready: boolean; needs: string; usd5: number }

/** The video models, each with what a 5-second clip costs and the key it needs. From code only. */
export const videoChoices = (keys: ModelKeys): VideoChoice[] => VIDEO_MODELS.map((m) => ({ id: m.id, label: m.label, ready: !!keys[m.provider], needs: "Needs a Runway key", usd5: videoCost(m.id, 5) ?? 0 }));
export interface PictureChoice { id: string; label: string; maker: string; ready: boolean; needs: string }

/** The picture models, those with a key saved first: each says which key it needs. From code only. */
export function pictureChoices(keys: ModelKeys): PictureChoice[] {
  const all = IMAGE_MODELS.map((m) => ({ id: m.id, label: m.provider === "openai" ? `${m.label} (your OpenAI key)` : m.label, maker: m.maker, ready: !!keys[m.provider], needs: m.provider === "openai" ? "Needs an OpenAI key" : "Needs the AI Gateway key" }));
  return [...all.filter((m) => m.ready), ...all.filter((m) => !m.ready)];
}

/** A calculation belongs to the connection it reads (calc_burn_rate is Mercury's), not to "Math". */
const NEED_CONN: Readonly<Record<string, ConnId>> = { SHOPIFY_CONNECTED: "shopify", MERCURY_CONNECTED: "mercury", ANALYTICS_CONNECTED: "analytics", KLAVIYO_CONNECTED: "klaviyo", STRIPE_CONNECTED: "stripe", QUICKBOOKS_CONNECTED: "quickbooks", SQUARE_CONNECTED: "square", META_CONNECTED: "meta" };
/** Groups a step never reads from in a job: the agents' own tools (agents go in jobs slice 2). */
const NOT_IN_JOBS = new Set(["agents"]);

/** The pick-lists the map editor offers, all from code: models, tools that only read, and actions any agent may be given. */
export async function editorMenu(): Promise<EditorMenu> {
  const [h, keys, departments, teammates] = await Promise.all([getHealth(), builderModelKeys(), deptNames().catch(() => [] as string[]), teammateChoices().catch(() => [] as TeammateChoice[])]);
  const menu = builderMenu([], h, { tools: [], conns: [] }, keys);
  const tool = (t: (typeof menu.tools)[number]) => ({ id: t.id, label: t.label, detail: t.detail, connected: t.connected });
  const readsAll = menu.tools.filter((t) => (t.kind === "read" || t.kind === "calculate") && t.group !== "custom" && !NOT_IN_JOBS.has(t.group));
  const acts = menu.tools.filter((t) => t.kind === "action" && t.agents === "granted");
  const connFor = (t: (typeof menu.tools)[number]): ConnId => (t.kind === "calculate" ? NEED_CONN[t.needs.find((n) => NEED_CONN[n]) ?? ""] ?? (t.conn as ConnId) : (t.conn as ConnId));
  const groups = new Map<ConnId, ToolGroupView>();
  const add = (t: (typeof menu.tools)[number], into: "reads" | "writes") => {
    const id = connFor(t), c = CONN_BY_ID[id];
    if (!c) return;
    const g = groups.get(id) ?? { id, name: c.name, mark: connMark(c), connected: false, href: connHref(id), reads: [], writes: [] };
    g[into].push(tool(t));
    g.connected ||= t.connected;
    groups.set(id, g);
  };
  for (const t of readsAll) add(t, "reads");
  for (const t of acts) add(t, "writes");
  return {
    models: MODEL_LIST.map((m) => ({ id: m.id, label: m.label, ready: modelReady(m.id, keys), ...(m.provider !== "anthropic" && PROVIDER_BY_ID[m.provider] ? { needs: keyNeeds(PROVIDER_BY_ID[m.provider].name) } : {}) })),
    reads: readsAll.map(tool),
    actions: acts.map(tool),
    groups: [...groups.values()].sort((a, b) => Number(b.connected) - Number(a.connected)),
    departments,
    teammates,
    pictures: pictureChoices(keys),
    videos: videoChoices(keys),
  };
}

/** What drafting a job from words may use: this business's connected tools and its ready models, best first (slice 4b). */
export async function draftInputs(): Promise<{ tools: DraftTool[]; models: string[]; avail: Set<string> }> {
  const menu = await editorMenu();
  const tools: DraftTool[] = [
    ...menu.reads.filter((t) => t.connected).map((t) => ({ id: t.id, label: t.label, detail: t.detail, kind: "read" as const })),
    ...menu.actions.filter((t) => t.connected).map((t) => ({ id: t.id, label: t.label, detail: t.detail, kind: "action" as const })),
  ];
  const ready = menu.models.filter((m) => m.ready).map((m) => m.id);
  const models = [...DRAFT_MODELS.filter((m) => ready.includes(m)), ...ready.filter((m) => !DRAFT_MODELS.includes(m))];
  return { tools, models, avail: new Set(tools.map((t) => t.id)) };
}

/**
 * The scheduler's job starts (slice 2, part 2): each job whose schedule came due starts once, as a real run, through the
 * same preflight as a start by hand; only while the business is on (the caller checks). A start that preflight stops is
 * noted on the job's page with its first fix, and nothing runs.
 */
export async function startScheduledJobs(origin: string, now: number, tz: string): Promise<string[]> {
  const due = await claimDueStarts(now, tz);
  if (!due.length) return [];
  const facts = await preflightFacts(false);
  const out: string[] = [];
  for (const j of due) {
    const res = await startRun(j.id, false, facts, { email: "schedule" }, origin).catch((e) => ({ ok: false as const, text: e instanceof Error ? e.message : String(e), problems: undefined }));
    if (res.ok) { await noteStart(j.id, null); out.push(j.title); continue; }
    const first = res.problems?.[0];
    const when = new Date(j.at).toLocaleString("en-US", { timeZone: tz, weekday: "short", hour: "numeric", minute: "2-digit" });
    await noteStart(j.id, `The ${when} start didn't go. ${first ? `Step ${first.step}, ${first.title}: ${first.why}` : res.text}`);
  }
  return out;
}
