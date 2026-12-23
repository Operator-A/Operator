// The thinking model switcher's view (docs/thinking-model.md): plain data the server works out and the client draws.
import type { Effort } from "@/core/thinking-rules";

export interface ThinkingRow { id: string; label: string; short: string; files: string; cost: Record<Effort, string> }
export interface ThinkingGroup { maker: string; keyed: boolean; href: string; rows: ThinkingRow[] }
export interface ThinkingView {
  /** The model OPERATOR thinks with now (the pick when ready, else its own order); null when no model is ready. */
  model: string | null;
  /** The owner's saved pick, if any. */
  picked: string | null;
  effort: Effort;
  canEdit: boolean;
  groups: ThinkingGroup[];
}

/** Pages whose phone pill shows the thinking model and opens the switcher (decided 2026-12-21): the Overview, New job and a
 *  job's page (its run feed and its chat). */
export function thinkingPill(path: string): boolean {
  const p = (path.split(/[?#]/)[0] || "/").replace(/\/+$/, "") || "/";
  if (p === "/" || p === "/jobs" || p === "/jobs/new") return true;
  return /^\/jobs\/(?!library$|new$)[^/]+$/.test(p);
}
