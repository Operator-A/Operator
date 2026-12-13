// The Overview map (docs/overview.md, decided 2026-12-13): every department's jobs as a bundle of steps, one square per step,
// coloured by who does it or by where it stands now. Pure: the page hands in the jobs, their latest runs and those runs'
// steps (core/jobmaps.ts listJobs), and code works out every square, word and count here. No model is asked anything.
import { byDept, startWords, type JobStart, type JobStep, type StepState } from "./jobmap-rules";

/** Who does a step: AI does it, AI drafts and you check, you, or code works it out. */
export type Who = "ai" | "check" | "you" | "code";
/** Where a step stands now. */
export type Now = "now" | "you" | "block" | "done" | "todo";
export type Lens = "who" | "now";

export const WHO_ORDER: readonly Who[] = ["ai", "check", "you", "code"];
export const NOW_ORDER: readonly Now[] = ["now", "you", "block", "done", "todo"];
export const WHO_WORDS: Readonly<Record<Who, string>> = { ai: "AI does it", check: "AI drafts, you check", you: "You do it", code: "Code works it out" };
/** The longer words on a tapped step, with its hand-off level. */
export const WHO_LONG: Readonly<Record<Who, string>> = { ai: "AI does it (Allow)", check: "AI drafts, you check (Ask me)", you: "You do it", code: "Code works it out" };
export const NOW_WORDS: Readonly<Record<Now, string>> = { now: "Working", you: "Waiting on you", block: "Blocked", done: "Done", todo: "Not yet" };
export const LENS_KEY = "ov-lens";
/** First visit shows where things stand; after that the person's last pick (decided 2026-12-13). */
export const FIRST_LENS: Lens = "now";
export const readLens = (v: unknown): Lens => (v === "who" || v === "now" ? v : FIRST_LENS);

/**
 * Who does a step. A tool step proposes a card, so it is "AI drafts, you check" unless its doer may act without asking
 * (`allow` holds the step keys at Allow, filled once hand-off levels exist). A model step is "AI does it" unless the
 * owner turned on Check it first for it.
 */
export function whoOf(s: JobStep, allow?: ReadonlySet<string>): Who {
  if (s.kind === "you") return "you";
  if (s.kind === "code") return "code";
  if (s.kind === "action") return allow?.has(s.key) ? "ai" : "check";
  return (s as { check?: unknown }).check === true ? "check" : "ai";
}

/** Where a step stands, from its row in the job's latest run. No run, or a stopped run's unfinished step: not yet. */
export function nowOf(state: StepState | undefined, stopped = false): Now {
  if (!state) return "todo";
  if (state === "done") return "done";
  if (stopped) return "todo";
  if (state === "doing" || state === "queued") return "now";
  if (state === "yours" || state === "holding") return "you";
  if (state === "blocked") return "block";
  return "todo";
}

const NOTE: Partial<Record<StepState, string>> = { holding: "A card waits for you in the Inbox", yours: "It waits for you", doing: "Working", queued: "Starting" };

export interface OvStep { key: string; title: string; who: Who; now: Now; note: string; href: string; inbox: boolean }
export type JobChip = "running" | "yours" | "blocked" | "done" | "practice" | "stopped" | "new";
export const CHIP_WORDS: Readonly<Record<JobChip, string>> = { running: "Running", yours: "Waiting on you", blocked: "Blocked", done: "Done", practice: "Practice", stopped: "Stopped", new: "Not started" };
export interface OvJob { id: string; title: string; when: string; chip: JobChip; href: string; steps: OvStep[] }
export interface OvDept { name: string; jobs: OvJob[]; byAi: number; total: number }
export interface Overview { depts: OvDept[]; who: Record<Who, number>; now: Record<Now, number>; working: boolean; sig: string }

interface JobIn { id: string; title: string; steps: JobStep[]; start?: JobStart; department?: string | null }
interface RunIn { id: string; job_id: string; practice: boolean; state: "running" | "done" | "stopped"; steps: JobStep[] }
interface StepIn { run_id: string; key: string; state: StepState; why: string | null }

/** A short why for a blocked step, in one line; the run's words, shown as data. */
const oneLine = (s: string | null, max = 90) => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** The signature of what is moving: the steps of every running run, so a poll redraws only when one changed. */
export function overviewSig(rows: readonly { run_id: string; key: string; state: string }[]): string {
  return rows.map((r) => `${r.run_id}/${r.key}:${r.state}`).sort().join(",");
}

/** Every department's jobs and their steps as squares, with the counts the legend shows. */
export function overviewOf(jobs: readonly JobIn[], runs: ReadonlyMap<string, RunIn>, steps: ReadonlyMap<string, readonly StepIn[]>, allow?: ReadonlySet<string>): Overview {
  const who: Record<Who, number> = { ai: 0, check: 0, you: 0, code: 0 };
  const now: Record<Now, number> = { now: 0, you: 0, block: 0, done: 0, todo: 0 };
  const live: StepIn[] = [];
  let working = false;
  const depts = byDept(jobs).map((g) => {
    let byAi = 0, total = 0;
    const out = g.jobs.map((j): OvJob => {
      const run = runs.get(j.id) ?? null;
      const rows = run ? steps.get(run.id) ?? [] : [];
      if (run?.state === "running") live.push(...rows);
      const stopped = run?.state === "stopped";
      // a run's own copy of the map, so the squares match the steps it ran
      const map = run ? run.steps : j.steps;
      const href = run ? `/jobs/${j.id}?run=${run.id}` : `/jobs/${j.id}`;
      const sq = map.map((s): OvStep => {
        const r = rows.find((x) => x.key === s.key);
        const w = whoOf(s, allow), n = nowOf(r?.state, stopped);
        who[w]++; now[n]++; total++;
        if (w === "ai" || w === "check") byAi++;
        if (n === "now") working = true;
        const note = n === "block" ? oneLine(r?.why ?? null) || "Blocked" : (r && NOTE[r.state]) || "";
        return { key: s.key, title: s.title, who: w, now: n, note, href, inbox: r?.state === "holding" };
      });
      const ns = sq.map((s) => s.now);
      const chip: JobChip = !run ? "new" : stopped ? "stopped" : ns.includes("block") ? "blocked" : ns.includes("you") ? "yours"
        : run.state === "done" || (ns.length > 0 && ns.every((n) => n === "done")) ? "done" : run.practice ? "practice" : "running";
      return { id: j.id, title: j.title, when: startWords(j.start), chip, href, steps: sq };
    });
    return { name: g.name ?? "No department", jobs: out, byAi, total };
  }).filter((d) => d.jobs.length > 0);
  return { depts, who, now, working, sig: overviewSig(live) };
}
