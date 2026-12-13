import "server-only";
// Jobs (docs/job-maps.md, slice 1): what the Jobs pages show, built on the server from core/jobmaps.ts. The pages read
// in one round each (docs/speed.md): the jobs with their latest runs and steps, or one job with its runs and one run's steps.
import { getHealth, healthNow } from "./data";
import { builderMenu, builderModelKeys } from "./builder";
import { controlsOn } from "./session";
import { orgOn } from "@/core/org-switch";
import { modelReady } from "@/core/agent-spec";
import { MODEL_LIST } from "@/integrations/models";
import type { PreflightFacts } from "@/core/jobmap-rules";
import { claimDueStarts, deptNames, noteStart, startRun } from "@/core/jobmaps";
import { CONN_BY_ID, connHref, connMark, type ConnId } from "./connections";
import type { MarkData } from "@/core/connection-marks";

/** What preflight checks against, read now: models with a key, tools whose connection is set up, and real runs on. */
export async function preflightFacts(signedIn = true): Promise<PreflightFacts> {
  const [h, keys, on] = await Promise.all([signedIn ? getHealth() : healthNow(), builderModelKeys(), orgOn().catch(() => false)]);
  const menu = builderMenu([], h, { tools: [], conns: [] }, keys);
  return {
    modelsReady: new Set(MODEL_LIST.filter((m) => modelReady(m.id, keys)).map((m) => m.id)),
    connected: new Set(menu.tools.filter((t) => t.connected).map((t) => t.id)),
    realRunsOn: on && controlsOn(),
  };
}

export interface MenuTool { id: string; label: string; detail: string; connected: boolean }
/** One connected tool (Shopify, Klaviyo…) and what it can really read and write, from the catalog in code. */
export interface ToolGroupView { id: string; name: string; mark: MarkData | null; connected: boolean; href: string; reads: MenuTool[]; writes: MenuTool[] }
export interface EditorMenu {
  models: { id: string; label: string; ready: boolean }[];
  reads: MenuTool[];
  actions: MenuTool[];
  /** reads and writes grouped by the connection they belong to; connected ones first */
  groups: ToolGroupView[];
  /** department names to offer: the old departments' and the labels already on jobs */
  departments: string[];
}

/** A calculation belongs to the connection it reads (calc_burn_rate is Mercury's), not to "Math". */
const NEED_CONN: Readonly<Record<string, ConnId>> = { SHOPIFY_CONNECTED: "shopify", MERCURY_CONNECTED: "mercury", ANALYTICS_CONNECTED: "analytics", KLAVIYO_CONNECTED: "klaviyo", STRIPE_CONNECTED: "stripe", QUICKBOOKS_CONNECTED: "quickbooks", SQUARE_CONNECTED: "square", META_CONNECTED: "meta" };
/** Groups a step never reads from in a job: the agents' own tools (agents go in jobs slice 2). */
const NOT_IN_JOBS = new Set(["agents"]);

/** The pick-lists the map editor offers, all from code: models, tools that only read, and actions any agent may be given. */
export async function editorMenu(): Promise<EditorMenu> {
  const [h, keys, departments] = await Promise.all([getHealth(), builderModelKeys(), deptNames().catch(() => [] as string[])]);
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
    models: MODEL_LIST.map((m) => ({ id: m.id, label: m.label, ready: modelReady(m.id, keys) })),
    reads: readsAll.map(tool),
    actions: acts.map(tool),
    groups: [...groups.values()].sort((a, b) => Number(b.connected) - Number(a.connected)),
    departments,
  };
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
