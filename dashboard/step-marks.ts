// Each job step's marks (job pages on phone slice 1, decided 2026-12-15): the connections it reads from or acts on, and
// its model's maker, so a step shows which tools it uses at a glance. Server only: the marks come from the profiles in
// code (connection icons epic), never from a server's own address, and go to the page as plain data.
import "server-only";
import { TOOL_LIST } from "@/core/tools/catalog";
import { CONN_BY_ID, connMark, connOf } from "./connections";
import { markOf, markOfMaker, markOfServer, serverOfAction, type MarkData } from "@/core/connection-marks";
import { isHostedToolId } from "@/core/hosted-tool-rules";
import { MODEL_LIST } from "@/integrations/models";
import { imageModel } from "@/core/image-rules";
import { videoModel } from "@/core/video-rules";
import type { JobStep } from "@/core/jobmap-rules";

export interface StepMarks {
  /** The connections the step uses, each once, reads first, then the one it acts on. */
  tools: MarkData[];
  /** Each read's own mark by tool id (null when it has none: a tool on a server the owner added). */
  byTool: Record<string, MarkData | null>;
  /** The model's maker; Claude models show Claude's mark, as the mockup does. */
  model: MarkData | null;
}

const TOOL_BY_ID = new Map(TOOL_LIST.map((t) => [t.id, t]));
const PROVIDER = new Map(MODEL_LIST.map((m) => [m.id, m.provider as string]));

/** A read's connection mark: a catalog tool's connection, or a hosted server's own tool (`h_<server>__<name>`). */
export function markOfTool(id: string): MarkData | null {
  const t = TOOL_BY_ID.get(id);
  if (t) {
    const c = CONN_BY_ID[connOf(t)];
    return c ? connMark(c) : null;
  }
  if (isHostedToolId(id)) return markOfServer(id.slice(2, id.indexOf("__")));
  return null;
}

/** A model's maker mark: Claude for Anthropic's models, else its provider's (OpenAI, xAI, Google, Runway for video). */
export function markOfModel(id: string): MarkData | null {
  const p = PROVIDER.get(id);
  const vm = videoModel(id);
  if (vm) return markOfMaker(vm.provider);
  if (p) return p === "anthropic" ? markOf("claude") : markOfMaker(p);
  const im = imageModel(id);
  if (!im) return null;
  const maker = im.maker.toLowerCase();
  return markOfMaker(maker.startsWith("openai") ? "openai" : maker.startsWith("google") ? "google" : maker.startsWith("xai") ? "xai" : maker);
}

export function stepMarks(s: JobStep): StepMarks {
  const byTool: Record<string, MarkData | null> = {};
  const tools: MarkData[] = [];
  const add = (m: MarkData | null) => { if (m && !tools.some((x) => x.name === m.name)) tools.push(m); };
  if (s.kind === "model" || s.kind === "action") {
    for (const id of s.tools) { byTool[id] = markOfTool(id); add(byTool[id]); }
  }
  // the action is a catalog tool (its connection), or, for an older map, a gateway action type
  if (s.kind === "action") { const sv = serverOfAction(s.action); add(markOfTool(s.action) ?? (sv ? markOfServer(sv) : null)); }
  const model = s.kind === "claude" ? markOf("claude")
    : s.kind === "model" || s.kind === "action" || s.kind === "compare" || s.kind === "picture" || s.kind === "video" ? markOfModel(s.model)
    : null;
  // a picture or video step's maker is the service it uses (an OpenAI or Runway key on Connections), so the step's
  // squares and its job's Uses row show it too
  if (s.kind === "picture" || s.kind === "video") add(model);
  return { tools, byTool, model };
}

/** Every step's marks, by step key. */
export const stepsMarks = (steps: readonly JobStep[]): Record<string, StepMarks> => Object.fromEntries(steps.map((s) => [s.key, stepMarks(s)]));
