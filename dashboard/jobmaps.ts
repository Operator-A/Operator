import { teammateChoices, type TeammateChoice } from "@/core/teammates";
import "server-only";
// Jobs (docs/job-maps.md, slice 1): what the Jobs pages show, built on the server from core/jobmaps.ts. The pages read
// in one round each (docs/speed.md): the jobs with their latest runs and steps, or one job with its runs and one run's steps.
import { getHealth, healthNow } from "./data";
import { SETTINGS, builderMenu, builderModelKeys, customMenuFor, type CustomMenu } from "./builder";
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
import { IMAGE_MODELS, imageModel } from "@/core/image-rules";
import { takesPictures } from "@/core/job-file-rules";
import { VIDEO_MODELS, videoCost } from "@/core/video-rules";
import type { ModelKeys } from "@/core/agent-spec";
import type { PreflightFacts, ToolFix } from "@/core/jobmap-rules";
import { claimDueStarts, deptNames, noteStart, startRun } from "@/core/jobmaps";
import { CONNECTIONS, CONN_BY_ID, connHref, connMark, connOf, connOfId, type ConnId } from "./connections";
import type { MarkData } from "@/core/connection-marks";
import { markOfModel } from "./step-marks";
import { DRAFT_MODELS, type DraftTool } from "@/core/job-draft-rules";
import { thinkingNow, thinkingSetting } from "@/core/thinking";
import { THINKING_START, thinkingModel } from "@/core/thinking-rules";
import { customMenu } from "@/core/tools/custom";
import { hookStates, hostedExtras, type HostedExtras } from "@/integrations/mcp";
import { EVENTS, type EventType } from "@/core/event-rules";
import { EVENT_START_WORDS } from "@/core/job-start-rules";
import { EXTRA_SERVERS, hostedToolId, isAddedToolId, offList } from "@/core/hosted-tool-rules";
import { taskFacts } from "@/core/claude-tasks";
import { isStepReport, type StepPage } from "@/core/job-report-rules";
import { defaultJobPage } from "@/core/job-pages";

/** The named seats a fixed action is held to, in words: "the Bookkeeper and CFO agents". */
const SEAT_WORDS: Readonly<Record<string, string>> = { bookkeeper: "Bookkeeper", cfo: "CFO", wholesale_hunter: "lead finder" };
const seatWords = (a: readonly string[] | string | null | undefined) => {
  const n = (Array.isArray(a) ? a : []).map((x) => SEAT_WORDS[x] ?? x);
  return n.length ? `the ${n.join(" and ")} agent${n.length > 1 ? "s" : ""}` : "no one";
};
const firstSentence = (s: string) => (s.match(/^.*?[.!?](\s|$)/)?.[0] ?? s).trim();

/** What preflight checks against, read now: models with a key, tools whose connection is set up, and real runs on. */
export async function preflightFacts(signedIn = true): Promise<PreflightFacts> {
  const [h, keys, on, sites, custom, tasks] = await Promise.all([signedIn ? getHealth() : healthNow(), builderModelKeys(), orgOn().catch(() => false), listSites().catch(() => null), customMenuFor().catch((): CustomMenu => ({ tools: [], conns: [] })), taskFacts().catch(() => ({}))]);
  // a turned-on server tool is connected while its server is connected and not paused; its tool check runs on the call
  const menu = builderMenu([], h, custom, keys);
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
    tasks,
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

/** `after`: a report tool code delivers once the step finishes (every connector tool in jobs slice 2), ticked with the reads. */
export interface MenuTool { id: string; label: string; detail: string; connected: boolean; after?: true }
/** A tool the connection has that a step can't pick now, and why: off on its server, or one only code may hold. */
export interface UnusableTool { name: string; label: string; line: string; why: string }
/**
 * One connection (Shopify, Mercury, a server you added…) and every tool it has, as on its Connections page: what a step
 * can read and write now, the server's own tools that are off (a read-only one the owner may turn on right here), and
 * the ones a step can never pick, each with why. From code and the saved rows; nothing is hidden.
 */
export interface ToolGroupView {
  id: string; name: string; mark: MarkData | null; connected: boolean; href: string; reads: MenuTool[]; writes: MenuTool[];
  /** A hosted server's own tools that only read and are off: the owner may turn one on (then a step may pick it). */
  offReads: { server: string; tools: { name: string; id: string; label: string; line: string }[] } | null;
  /** Writes no step may pick: a server tool that changes things (never turned on), or a write only named seats may hold. */
  cantWrite: UnusableTool[];
  /** Tools on a server you added that are off: turned on on its Connections page. */
  offElsewhere: number;
}
export interface EditorMenu {
  /** needs: which key a model with none saved is waiting on, e.g. "Needs an OpenAI key" (jobs slice 5b) */
  models: { id: string; label: string; ready: boolean; needs?: string }[];
  reads: MenuTool[];
  actions: MenuTool[];
  /** reads and writes grouped by the connection they belong to; connected ones first */
  groups: ToolGroupView[];
  /** The default page for job pages on Connections › Notion (every connector tool in jobs slice 2), or null. */
  notionDefault: StepPage | null;
  /** department names to offer: the old departments' and the labels already on jobs */
  departments: string[];
  /** Teammates the owner may put on a step (jobs slice 3b), each with its how as it holds it now */
  teammates: TeammateChoice[];
  /** Picture models a picture step may pick (jobs slice 5a): ready once their provider's key is saved */
  pictures: PictureChoice[];
  /** Video models a video step may pick (jobs slice 5c): ready once a Runway key is saved */
  videos: VideoChoice[];
  /** The business's Claude tasks a step may pick (decided 2026-12-14): ready while connected and not paused */
  tasks?: { id: string; name: string; ready: boolean }[];
  /** Events a job may start on (job starts slice 1): listening once the tool's signing secret is saved on Live events */
  events?: EventChoice[];
  /** The model a new model step starts on: the business's thinking model (docs/thinking-model.md) */
  thinking?: string | null;
}
export interface EventChoice { type: EventType; tool: string; name: string; min: string; gets: string; listening: boolean; href: string }
/** The events a job may start on, from code, each with whether this business's tool is listening. */
export const eventChoices = (hooks: readonly { source: string; connected: boolean }[]): EventChoice[] =>
  EVENTS.map((e) => ({ type: e.type, ...EVENT_START_WORDS[e.type], listening: !!hooks.find((h) => h.source === e.source)?.connected, href: "/connections/ai/events" }));

/** mark: the maker's mark (Runway), so a video step's row in the editor shows it */
export interface VideoChoice { id: string; label: string; ready: boolean; needs: string; usd5: number; mark: MarkData | null }

/** The video models, each with what a 5-second clip costs and the key it needs. From code only. */
export const videoChoices = (keys: ModelKeys): VideoChoice[] => VIDEO_MODELS.map((m) => ({ id: m.id, label: m.label, ready: !!keys[m.provider], needs: "Needs a Runway key", usd5: videoCost(m.id, 5) ?? 0, mark: markOfModel(m.id) }));
/** mark: the maker's mark (OpenAI, Google), null for a maker with none, so a picture step's row in the editor shows it */
export interface PictureChoice { id: string; label: string; maker: string; ready: boolean; needs: string; mark: MarkData | null }

/** The picture models, those with a key saved first: each says which key it needs. From code only. */
export function pictureChoices(keys: ModelKeys): PictureChoice[] {
  const all = IMAGE_MODELS.map((m) => ({ id: m.id, label: m.provider === "openai" ? `${m.label} (your OpenAI key)` : m.label, maker: m.maker, ready: !!keys[m.provider], needs: m.provider === "openai" ? "Needs an OpenAI key" : "Needs the AI Gateway key", mark: markOfModel(m.id) }));
  return [...all.filter((m) => m.ready), ...all.filter((m) => !m.ready)];
}

/** A calculation belongs to the connection it reads (calc_burn_rate is Mercury's), not to "Math". */
const NEED_CONN: Readonly<Record<string, ConnId>> = { SHOPIFY_CONNECTED: "shopify", MERCURY_CONNECTED: "mercury", ANALYTICS_CONNECTED: "analytics", KLAVIYO_CONNECTED: "klaviyo", STRIPE_CONNECTED: "stripe", QUICKBOOKS_CONNECTED: "quickbooks", SQUARE_CONNECTED: "square", META_CONNECTED: "meta" };
/** Groups a step never reads from in a job: the agents' own tools (agents go in jobs slice 2). */
const NOT_IN_JOBS = new Set(["agents"]);

/** The hosted servers' saved tool lists (Mercury's, Klaviyo's own servers), read from their rows: no network. */
async function hostedLists(): Promise<Map<McpId, HostedExtras>> {
  const rows = await Promise.all(EXTRA_SERVERS.map(async (id) => [id, await hostedExtras(id).catch(() => null)] as const));
  return new Map(rows.filter((r): r is readonly [McpId, HostedExtras] => !!r[1]));
}

/**
 * The pick-lists the map editor offers: models, and every connection's tools as its Connections page lists them. A step
 * may pick a catalog read, a read the owner turned on (a hosted server's own tool, or a tool on a server they added) and
 * an action any step may be given; the rest of each connection's tools show with why a step can't pick them.
 */
export async function editorMenu(): Promise<EditorMenu> {
  const [h, keys, departments, teammates, custom, lists, tasks, hooks, thinking, notionDefault] = await Promise.all([getHealth(), builderModelKeys(), deptNames().catch(() => [] as string[]), teammateChoices().catch(() => [] as TeammateChoice[]), customMenuFor().catch((): CustomMenu => ({ tools: [], conns: [] })), hostedLists().catch(() => new Map<McpId, HostedExtras>()), taskFacts().catch(() => ({})), hookStates().catch(() => []), thinkingSetting().catch(() => THINKING_START), defaultJobPage().catch(() => null)]);
  const menu = builderMenu([], h, custom, keys);
  const tool = (t: (typeof menu.tools)[number]): MenuTool => ({ id: t.id, label: t.label, detail: t.detail, connected: t.connected, ...(t.kind === "report" ? { after: true as const } : {}) });
  // reads, then the report tools a step may tick: code delivers those after the step, with no approval card
  const readsAll = menu.tools.filter((t) => ((t.kind === "read" || t.kind === "calculate") && !NOT_IN_JOBS.has(t.group)) || (t.kind === "report" && isStepReport(t.id)));
  const acts = menu.tools.filter((t) => t.kind === "action" && t.agents === "granted");
  const fixed = menu.tools.filter((t) => t.kind === "action" && t.agents !== "granted");
  const connFor = (t: (typeof menu.tools)[number]): string => (t.kind === "calculate" ? NEED_CONN[t.needs.find((n) => NEED_CONN[n]) ?? ""] ?? t.conn : t.conn);
  const groups = new Map<string, ToolGroupView>();
  const customConns = new Map(custom.conns.map((c) => [c.id as string, c]));
  const groupOf = (id: string): ToolGroupView | null => {
    const had = groups.get(id);
    if (had) return had;
    const c = CONN_BY_ID[id as ConnId], cc = customConns.get(id);
    if (!c && !cc) return null;
    const g: ToolGroupView = { id, name: c?.name ?? cc!.name, mark: c ? connMark(c) : cc?.mark ?? null, connected: false, href: `/connections/${id}`, reads: [], writes: [], offReads: null, cantWrite: [], offElsewhere: 0 };
    groups.set(id, g);
    return g;
  };
  const add = (t: (typeof menu.tools)[number], into: "reads" | "writes") => {
    const g = groupOf(connFor(t));
    if (!g) return;
    g[into].push(tool(t));
    g.connected ||= t.connected;
  };
  for (const t of readsAll) add(t, "reads");
  for (const t of acts) add(t, "writes");
  // a write only named seats may hold (a rule in code): shown, never pickable
  for (const t of fixed) groupOf(connFor(t))?.cantWrite.push({ name: t.id, label: t.label, line: firstSentence(t.detail), why: `A rule in code lets only ${seatWords(t.agents)} hold it, so no job step can.` });
  // a hosted server's own tools: the read-only ones the owner may turn on, the rest never
  for (const [server, x] of lists) {
    const conn = CONNECTIONS.find((c) => c.mcp === server)?.id;
    const g = conn ? groupOf(conn) : null;
    if (!g) continue;
    const off = offList(server, x.listed, x.on);
    const reads = off.filter((t) => !t.why).flatMap((t) => { const id = hostedToolId(server, t.name); return id ? [{ name: t.name, id, label: t.label, line: t.line }] : []; });
    if (reads.length) g.offReads = { server, tools: reads };
    for (const t of off.filter((o) => o.why)) g.cantWrite.push({ name: t.name, label: t.label, line: t.line, why: t.why! });
  }
  // a server you added: its tools that aren't turned on yet, counted (turned on on its own page)
  for (const s of await customMenu().catch(() => [])) {
    const g = groupOf(s.server.id);
    if (g) g.offElsewhere = s.server.tools.filter((t) => !s.server.toolsOn[t.name]).length;
  }
  return {
    models: MODEL_LIST.map((m) => ({ id: m.id, label: m.label, ready: modelReady(m.id, keys), ...(m.provider !== "anthropic" && PROVIDER_BY_ID[m.provider] ? { needs: keyNeeds(PROVIDER_BY_ID[m.provider].name) } : {}) })),
    reads: readsAll.map(tool),
    actions: acts.map(tool),
    groups: [...groups.values()].sort((a, b) => Number(b.connected) - Number(a.connected)),
    notionDefault,
    departments,
    teammates,
    pictures: pictureChoices(keys),
    videos: videoChoices(keys),
    tasks: Object.entries(tasks).map(([id, t]) => ({ id, name: t.name, ready: t.connected && !t.paused })).sort((a, b) => a.name.localeCompare(b.name)),
    events: eventChoices(hooks),
    thinking: thinkingModel(thinking, MODEL_LIST.filter((m) => modelReady(m.id, keys)).map((m) => m.id), DRAFT_MODELS),
  };
}

/** What drafting a job from words may use: this business's connected tools and its ready models, best first (slice 4b). */
export async function draftInputs(): Promise<{ tools: DraftTool[]; models: string[]; avail: Set<string>; pictures: string[]; effort: "low" | "medium" | "high" }> {
  const menu = await editorMenu();
  const tools: DraftTool[] = [
    // a draft holds catalog tools only (docs/job-maps.md): a turned-on server tool is picked by the owner in the editor
    ...menu.reads.filter((t) => t.connected && !t.after && !isAddedToolId(t.id)).map((t) => ({ id: t.id, label: t.label, detail: t.detail, kind: "read" as const })),
    ...menu.actions.filter((t) => t.connected).map((t) => ({ id: t.id, label: t.label, detail: t.detail, kind: "action" as const })),
  ];
  // the business's thinking model first (docs/thinking-model.md), then OPERATOR's own order
  const now = await thinkingNow(menu.models.filter((m) => m.ready).map((m) => m.id));
  const models = now.order;
  // picture models with a key (the job chat writes picture steps, decided 2026-12-20): one that sees the pictures it looks at first
  const seen = (id: string) => { const m = imageModel(id); return m && takesPictures(m) ? 0 : 1; };
  const pictures = menu.pictures.filter((m) => m.ready).map((m) => m.id).sort((a, b) => seen(a) - seen(b));
  return { tools, models, avail: new Set(tools.map((t) => t.id)), pictures, effort: now.wire };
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
