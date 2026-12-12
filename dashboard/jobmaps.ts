import "server-only";
// Jobs (docs/job-maps.md, slice 1): what the Jobs pages show, built on the server from core/jobmaps.ts. The pages read
// in one round each (docs/speed.md): the jobs with their latest runs and steps, or one job with its runs and one run's steps.
import { getHealth } from "./data";
import { builderMenu, builderModelKeys } from "./builder";
import { controlsOn } from "./session";
import { orgOn } from "@/core/org-switch";
import { modelReady } from "@/core/agent-spec";
import { MODEL_LIST } from "@/integrations/models";
import type { PreflightFacts } from "@/core/jobmap-rules";

/** What preflight checks against, read now: models with a key, tools whose connection is set up, and real runs on. */
export async function preflightFacts(): Promise<PreflightFacts> {
  const [h, keys, on] = await Promise.all([getHealth(), builderModelKeys(), orgOn().catch(() => false)]);
  const menu = builderMenu([], h, { tools: [], conns: [] }, keys);
  return {
    modelsReady: new Set(MODEL_LIST.filter((m) => modelReady(m.id, keys)).map((m) => m.id)),
    connected: new Set(menu.tools.filter((t) => t.connected).map((t) => t.id)),
    realRunsOn: on && controlsOn(),
  };
}

export interface EditorMenu {
  models: { id: string; label: string; ready: boolean }[];
  reads: { id: string; label: string; detail: string; connected: boolean }[];
  actions: { id: string; label: string; detail: string; connected: boolean }[];
}

/** The pick-lists the map editor offers, all from code: models, tools that only read, and actions any agent may be given. */
export async function editorMenu(): Promise<EditorMenu> {
  const [h, keys] = await Promise.all([getHealth(), builderModelKeys()]);
  const menu = builderMenu([], h, { tools: [], conns: [] }, keys);
  const tool = (t: (typeof menu.tools)[number]) => ({ id: t.id, label: t.label, detail: t.detail, connected: t.connected });
  return {
    models: MODEL_LIST.map((m) => ({ id: m.id, label: m.label, ready: modelReady(m.id, keys) })),
    reads: menu.tools.filter((t) => (t.kind === "read" || t.kind === "calculate") && t.group !== "custom").map(tool),
    actions: menu.tools.filter((t) => t.kind === "action" && t.agents === "granted").map(tool),
  };
}
