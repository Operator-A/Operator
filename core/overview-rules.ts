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
 * Who does a step. A tool step proposes a card, so it is "AI drafts, you check" unless its doer is on Allow for its action
 * (`onAllow`, read from the doer's level, never the map). A model step is "AI does it" unless the owner turned on Check
 * it first for it.
 */
export function whoOf(s: JobStep, onAllow = false): Who {
  if (s.kind === "you") return "you";
  if (s.kind === "code") return "code";
  if (s.kind === "action") return onAllow ? "ai" : "check";
  if (s.kind === "picture" || s.kind === "video") return "ai";
  // two models draft and the person picks one: AI drafts, you check (jobs slice 5b)
  if (s.kind === "compare") return "check";
  // a Claude task works on its own, in Claude (decided 2026-12-14)
  if (s.kind === "claude") return "ai";
  return s.check === true ? "check" : "ai";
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

/** A step's id across jobs: keys repeat from job to job, so the job goes first. */
export const stepId = (jobId: string, key: string) => `${jobId}/${key}`;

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
export function overviewOf(jobs: readonly JobIn[], runs: ReadonlyMap<string, RunIn>, steps: ReadonlyMap<string, readonly StepIn[]>, allow: ReadonlySet<string> = new Set()): Overview {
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
        // a Claude task step holding is working, in Claude, not waiting on the owner (decided 2026-12-14)
        const inClaude = s.kind === "claude" && r?.state === "holding";
        const w = whoOf(s, allow.has(stepId(j.id, s.key))), n = inClaude && !stopped ? "now" : nowOf(r?.state, stopped);
        who[w]++; now[n]++; total++;
        if (w === "ai" || w === "check") byAi++;
        if (n === "now") working = true;
        const note = n === "block" ? oneLine(r?.why ?? null) || "Blocked" : inClaude ? "In Claude" : (r && NOTE[r.state]) || "";
        return { key: s.key, title: s.title, who: w, now: n, note, href, inbox: r?.state === "holding" && !inClaude };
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

// ---- Over time and Ready to hand off (overview map slice 2)

/** How far back the then bar looks. */
export const THEN_DAYS = 28;
export type WhoCounts = Record<Who, number>;
export interface DayRow { day: string; ai: number; check: number; you: number; code: number }
const zero = (): WhoCounts => ({ ai: 0, check: 0, you: 0, code: 0 });
const total = (c: WhoCounts) => c.ai + c.check + c.you + c.code;
/** AI's share: steps AI does on its own plus the ones it drafts for you. */
const byAi = (c: WhoCounts) => c.ai + c.check;

/** Who does every step of the saved maps today, for the day's row. Counts worked out in code. */
export function whoCounts(jobs: readonly { id: string; steps: readonly JobStep[] }[], allow: ReadonlySet<string> = new Set()): WhoCounts {
  const c = zero();
  for (const j of jobs) for (const s of j.steps) c[whoOf(s, allow.has(stepId(j.id, s.key)))]++;
  return c;
}

/** "YYYY-MM-DD" minus whole days, on the calendar (no time zone: the days were already the business's). */
export function minusDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

export interface TimeBar { label: string; counts: WhoCounts; total: number }
export interface ThenNow { then: TimeBar | null; now: TimeBar; line: string }

/**
 * The then and now bars: today's counts against the latest day's row from at least THEN_DAYS ago. Until the rows go back
 * that far, only today's bar shows, with a line saying when the first comparison comes.
 */
export function thenNow(rows: readonly DayRow[], today: WhoCounts, todayDay: string): ThenNow {
  const cut = minusDays(todayDay, THEN_DAYS);
  const back = rows.filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.day) && r.day <= cut).sort((a, b) => b.day.localeCompare(a.day))[0];
  const now: TimeBar = { label: `Today, ${total(today)} steps`, counts: today, total: total(today) };
  if (!back) {
    const first = rows.map((r) => r.day).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()[0] ?? todayDay;
    const on = new Date(`${minusDays(first, -THEN_DAYS)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    return { then: null, now, line: `OPERATOR counts who does each step once a day. The bar from 4 weeks ago shows from ${on}.` };
  }
  const counts: WhoCounts = { ai: back.ai, check: back.check, you: back.you, code: back.code };
  const then: TimeBar = { label: `4 weeks ago, ${total(counts)} steps`, counts, total: total(counts) };
  const d = byAi(today) - byAi(counts);
  const line = d > 0 ? `AI does ${d} more step${d === 1 ? "" : "s"} than 4 weeks ago.` : d < 0 ? `AI does ${-d} fewer step${d === -1 ? "" : "s"} than 4 weeks ago.` : "AI does as many steps as 4 weeks ago.";
  return { then, now, line };
}

export interface ReadyStep { jobId: string; job: string; key: string; title: string; clean: number; of: number }
interface OfferIn { offer: { clean: number } | null }

/**
 * Tool steps OPERATOR suggests handing off: those with an open Allow suggestion (28 of the last 30 approvals went through
 * unedited; kinds it never suggests never get one). Only the owner's tap moves one.
 */
export function readyOf(jobs: readonly { id: string; title: string; steps: readonly JobStep[] }[], offers: ReadonlyMap<string, OfferIn>, window: number): ReadyStep[] {
  const out: ReadyStep[] = [];
  for (const j of jobs) for (const s of j.steps) {
    const o = s.kind === "action" ? offers.get(stepId(j.id, s.key))?.offer : null;
    if (o) out.push({ jobId: j.id, job: j.title, key: s.key, title: s.title, clean: o.clean, of: window });
  }
  return out.sort((a, b) => b.clean - a.clean).slice(0, 5);
}
