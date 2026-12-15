// Who each run was, in words (decided 2026-12-15): a job's step reads as the job and its step, a teammate as itself,
// anything else by its name. Pure: no database, so `npm run check:activity` and `npm run check:ops` can test it.
import { isDoerId, type JobStep } from "@/core/jobmap-rules";

/** Who a run was, in words: the job and its step, a teammate, or an older agent's name. */
export interface Who { name: string; sub: string | null; jobId: string | null; dept: string | null }
export interface WhoJob { id: string; title: string; department: string | null; steps: readonly JobStep[] }

/**
 * Each doer's job and step, from the saved maps (the first job listed wins, so pass the live ones first). A teammate
 * works in several jobs, so it reads as itself; any other id falls back to its name, then the id.
 */
export function whoOf(jobs: readonly WhoJob[], names: Readonly<Record<string, string>>, teammates: ReadonlySet<string>): (id: string) => Who {
  const map = new Map<string, Who>();
  for (const j of jobs) {
    for (const s of j.steps) {
      const ids = [
        "doer" in s && typeof s.doer === "string" ? s.doer : null,
        s.kind === "compare" ? s.doerB ?? null : null,
        s.kind === "claude" ? s.task : null,
      ].filter((x): x is string => !!x && !teammates.has(x));
      for (const id of ids) if (!map.has(id)) map.set(id, { name: j.title, sub: s.title || null, jobId: j.id, dept: j.department || null });
    }
  }
  return (id) => map.get(id) ?? { name: names[id] ?? id, sub: teammates.has(id) ? "Teammate" : isDoerId(id) ? "A step of a job that was changed" : null, jobId: null, dept: null };
}

/** The department labels on jobs, A to Z, for the chips. */
export const deptLabels = (jobs: readonly Pick<WhoJob, "department">[]) =>
  [...new Set(jobs.map((j) => (j.department ?? "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));

/** One line for a run's doer, where there is room for only one: "Restock list · Find what runs out soon". */
export const whoLine = (w: Who) => (w.sub && w.jobId ? `${w.name} · ${w.sub}` : w.name);
