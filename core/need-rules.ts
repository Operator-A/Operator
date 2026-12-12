// What a run named as a tool it lacked (agent_runs.needs), read back for the run page. Asking for a tool went with
// projects (jobs slice 2, decided 2026-12-12): a job's preflight names a missing tool before the run starts
// (docs/job-maps.md), so nothing offers need_tool any more; old runs still show what they asked for. Pure: no database,
// so `npm run check:needs` tests it.

export const NEED_CAPS = { perRun: 3, whyChars: 140 } as const;

export interface Need { tool: string; why: string }

/** The why line: a model's words, one line, cut to NEED_CAPS.whyChars. */
export const cleanWhy = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, NEED_CAPS.whyChars);

/** Needs read back from a stored row (agent_runs.needs): only well-formed ones, at most the cap. */
export function readNeeds(v: unknown): Need[] {
  if (!Array.isArray(v)) return [];
  const out: Need[] = [];
  for (const x of v) {
    const o = x as { tool?: unknown; why?: unknown } | null;
    const tool = typeof o?.tool === "string" ? o.tool.trim().toLowerCase() : "";
    if (!/^[a-z0-9_]{1,60}$/.test(tool) || out.some((n) => n.tool === tool)) continue;
    out.push({ tool, why: cleanWhy(o?.why) });
    if (out.length >= NEED_CAPS.perRun) break;
  }
  return out;
}

/** A `back` link the connection page may show: only a job page of this app (docs/job-maps.md). */
export const safeBack = (v: unknown): string | null => {
  const s = typeof v === "string" ? v : "";
  return /^\/jobs\/[0-9a-f-]{36}$/.test(s) ? s : null;
};
