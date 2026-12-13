// A department's chat feed (docs/department-pages.md, slice 3): the conversation with the head and every
// run of the department's agents, in time order. A run shows as a checklist built only from its logged
// steps (run_steps: which tool ran and whether it worked), never from what the model wrote, then its
// result, then its drafts as approval cards. Pure: no database, no network, so `npm run check:dept` can test it.

/** One logged step, as run_steps keeps it. */
export interface StepRow { kind: string; tool: string | null; ok: boolean }
export type CheckState = "done" | "failed" | "now";
export interface CheckLine { label: string; state: CheckState }
export type RunStatus = "running" | "ok" | "failed" | "skipped";

/**
 * The checklist: one line per tool the run used, in order, labelled by code (the tool's own label), with
 * repeats of the same tool folded into one line ("· 3 times"). A failed call marks its line failed; a stop
 * adds "Stopped". While the run is going, one more line says it is still working.
 */
export function checklist(steps: readonly StepRow[], label: (tool: string) => string, running: boolean): CheckLine[] {
  const out: (CheckLine & { tool: string; n: number })[] = [];
  for (const s of steps) {
    if (s.kind === "stop") { out.push({ tool: "", n: 1, label: "Stopped before it finished", state: "failed" }); continue; }
    if (s.kind !== "tool" || !s.tool) continue;
    const last = out.at(-1);
    if (last && last.tool === s.tool) { last.n++; if (!s.ok) last.state = "failed"; continue; }
    out.push({ tool: s.tool, n: 1, label: label(s.tool), state: s.ok ? "done" : "failed" });
  }
  const lines: CheckLine[] = out.map((l) => ({ label: l.n > 1 ? `${l.label} · ${l.n} times` : l.label, state: l.state }));
  if (running) lines.push({ label: lines.length ? "Working on the next step" : "Starting", state: "now" });
  return lines;
}

/** The line a run in Claude shows until its session posts a result. */
export const CLAUDE_WAITING = "Working in Claude. Its result shows here when the session finishes.";

const ymd = (ms: number, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
/** The divider above a day's messages: Today, Yesterday, or the date. */
export function dayLabel(at: string, tz: string, now: number): string {
  const d = ymd(Date.parse(at), tz);
  if (d === ymd(now, tz)) return "Today";
  if (d === ymd(now - 864e5, tz)) return "Yesterday";
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric" }).format(Date.parse(at));
}
/** "7:30 AM" in the business's time zone. */
export const clock = (at: string, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(Date.parse(at));
