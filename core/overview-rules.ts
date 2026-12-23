// The Overview map (docs/overview.md, decided 2026-12-13): every department's jobs as a bundle of steps, one square per step,
// coloured by who does it, with where it stands now drawn on top (one view, decided 2026-12-21). Pure: the page hands in the jobs, their latest runs and those runs'
// steps (core/jobmaps.ts listJobs), and code works out every square, word and count here. No model is asked anything.
import { byDept, nextStart, scheduleWords, type JobStart, type JobStep, type StepState } from "./jobmap-rules";
import { DEFAULT_TZ, localDate } from "./time";
import { EVENT_WHEN } from "./job-start-rules";

/** Who does a step: AI does it, AI drafts and you check, you, or code works it out. */
export type Who = "ai" | "check" | "you" | "code";
/** Where a step stands now. */
export type Now = "now" | "you" | "block" | "done" | "todo";

export const WHO_ORDER: readonly Who[] = ["ai", "check", "you", "code"];
export const NOW_ORDER: readonly Now[] = ["now", "you", "block", "done", "todo"];
export const WHO_WORDS: Readonly<Record<Who, string>> = { ai: "AI does it", check: "AI drafts, you check", you: "You do it", code: "Code works it out" };
/** The longer words on a tapped step, with its hand-off level. */
export const WHO_LONG: Readonly<Record<Who, string>> = { ai: "AI does it (Allow)", check: "AI drafts, you check (Ask me)", you: "You do it", code: "Code works it out" };
export const NOW_WORDS: Readonly<Record<Now, string>> = { now: "Working", you: "Waiting on you", block: "Blocked", done: "Done", todo: "Not yet" };
/** The key's states after the who counts (decided 2026-12-21): the two that need the person, in their short words. */
export const KEY_NOW: readonly Now[] = ["you", "block"];
export const KEY_WORDS: Readonly<Partial<Record<Now, string>>> = { you: "Needs you", block: "Blocked" };
/** The who colours the key lists: code steps only once a job has one. */
export const keyWho = (who: Readonly<Record<Who, number>>): Who[] => WHO_ORDER.filter((w) => w !== "code" || who[w] > 0);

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
export interface OvJob { id: string; title: string; chip: JobChip; href: string; steps: OvStep[]; line: JobLine }

// ---- When a job last ran, when it runs next, and whether Run shows (decided 2026-12-19)

/**
 * How a job starts: by hand, on its schedule, on a connector event or from another app (its start link). The line under
 * its name opens with the first of them (a clock, bolt or link icon) and "+N more" for the rest (decided 2026-12-19).
 */
export type StartKind = "hand" | "schedule" | "event" | "app";
/** A job's starts in the order the line names them; just By hand when it has none of its own. */
export function startsOf(s: JobStart | undefined): { kind: StartKind; words: string }[] {
  const out: { kind: StartKind; words: string }[] = [];
  if (s?.type === "schedule") out.push({ kind: "schedule", words: scheduleWords(s) });
  if (s?.on) out.push({ kind: "event", words: EVENT_WHEN[s.on.event] });
  if (s?.link) out.push({ kind: "app", words: "From another app" });
  return out.length ? out : [{ kind: "hand", words: "By hand" }];
}
/**
 * What started a run, for a job that can start on its own in more than one way: code's line for the event ("order #1042"),
 * "from another app", "on its schedule", "by you" for the member looking, else "by hand". Null for a job only started by hand.
 */
export function ranBy(run: { start_label?: string | null; started_by?: string | null }, starts: readonly { kind: StartKind }[], me: string): string | null {
  if (!starts.some((x) => x.kind === "event" || x.kind === "app")) return null;
  const l = (run.start_label ?? "").trim();
  if (l) {
    if (/^from another app/i.test(l)) return "from another app";
    const what = l.split(" · ")[0].replace(/^[^:]*:\s*/, "").replace(/^new /, "");
    return what || "from an event";
  }
  if (run.started_by === "schedule") return "on its schedule";
  return me && run.started_by?.toLowerCase() === me.toLowerCase() ? "by you" : "by hand";
}
/** The line under a job's name: how it starts, when it last ran (linking to that run), when it runs next, and Run. */
export interface JobLine { start: string; kind: StartKind; ran: { words: string; href: string } | null; next: string | null; waiting: number; open: boolean; canRun: boolean }
/** The clock the words are worked out on: now, and the business's time zone; `me` is the member looking (for "by you"). */
export interface Clock { now: number; tz: string; me?: string }

const DAY_MS = 864e5;
const timeOf = (at: number, tz: string, short = false) => {
  const t = new Date(at).toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" });
  return short ? t.replace(":00 ", " ") : t;
};
/**
 * A time as a person says it, in the business's time zone: "today 8:01 AM", "yesterday 4:12 PM", "tomorrow 9 AM",
 * "Thu 3:40 PM" within six days either way, else the date ("Dec 1", with the year when it isn't this year's).
 * `short` drops ":00" (a schedule's next start reads "Tue 9 AM").
 */
export function whenWords(at: number, c: Clock, short = false): string {
  const day = localDate(c.tz, 0, new Date(at)), today = localDate(c.tz, 0, new Date(c.now));
  const diff = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / DAY_MS);
  const t = timeOf(at, c.tz, short);
  if (diff === 0) return `today ${t}`;
  if (diff === 1) return `yesterday ${t}`;
  if (diff === -1) return `tomorrow ${t}`;
  if (Math.abs(diff) <= 6) return `${new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })} ${t}`;
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC", ...(day.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" } : {}) });
}

/**
 * A job's line from its saved start and its latest run (either kind). A run still open says when it started; a practice
 * run says so. Run shows only on a job started by hand, to a member who may start runs, while no run of it is open (the
 * job page holds one going run, and its Run it stays there for every job). Worked out in code.
 */
export function jobLine(job: { id: string; start?: JobStart }, run: { id: string; practice: boolean; state: string; started_at: string; start_label?: string | null; started_by?: string | null } | null, c: Clock, mayRun: boolean, waiting = 0): JobLine {
  const starts = startsOf(job.start), kind = starts[0].kind;
  const open = run?.state === "running";
  const at = run ? Date.parse(run.started_at) : NaN;
  const w = Number.isFinite(at) ? whenWords(at, c) : null;
  const by = run ? ranBy(run, starts, c.me ?? "") : null;
  const ran = run && w ? { words: `${open ? `${run.practice ? "Practice run started" : "Started"}` : run.practice ? "Practice run" : "Last ran"} ${w}${by ? `, ${by}` : ""}`, href: `/jobs/${job.id}?run=${run.id}` } : null;
  const n = nextStart(job.start, c.now, c.tz);
  const start = `${starts[0].words}${starts.length > 1 ? ` +${starts.length - 1} more` : ""}`;
  // Run only on a job with no start of its own: the others start themselves (the job page's Run it stays for every job)
  return { start, kind, ran, next: n === null ? null : whenWords(n, c, true), waiting: Math.max(0, waiting), open, canRun: mayRun && kind === "hand" && !open };
}
/** The line as one string, for a screen reader and the List view: "By hand · Last ran Thu 3:40 PM". */
export const lineWords = (l: JobLine) => `${l.start} · ${l.ran ? l.ran.words : "Never run"}${l.next ? ` · Next ${l.next}` : ""}${l.waiting ? ` · ${l.waiting} waiting` : ""}`;
export interface OvDept { name: string; jobs: OvJob[]; byAi: number; total: number }
export interface Overview { depts: OvDept[]; who: Record<Who, number>; now: Record<Now, number>; working: boolean; sig: string }

interface JobIn { id: string; title: string; steps: JobStep[]; start?: JobStart; department?: string | null; version?: number }
interface RunIn { id: string; job_id: string; practice: boolean; state: "running" | "done" | "stopped"; steps: JobStep[]; version?: number; started_at: string; started_by?: string | null; start_label?: string | null }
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

/** Whether a job was saved after its run started: a newer version, or (before versions are handed in) other steps. */
export function changedSince(j: Pick<JobIn, "steps" | "version">, run: Pick<RunIn, "steps" | "version">): boolean {
  if (typeof j.version === "number" && typeof run.version === "number") return j.version !== run.version;
  const keys = (m: readonly JobStep[]) => m.map((s) => `${s.key}:${s.kind}:${s.title}`).join("|");
  return keys(j.steps) !== keys(run.steps);
}

/** The group of jobs saved with no department (it has no report). */
export const NO_DEPT = "No department";

/** Every department's jobs and their steps as squares, with the counts the legend shows. */
/** `clock`, `mayRun` and `waiting` (starts in line per job) work out each job's line (when it last ran, Run): the business's time zone, and whether the member may start runs. */
export function overviewOf(jobs: readonly JobIn[], runs: ReadonlyMap<string, RunIn>, steps: ReadonlyMap<string, readonly StepIn[]>, allow: ReadonlySet<string> = new Set(), clock: Clock = { now: Date.now(), tz: DEFAULT_TZ }, mayRun = false, waiting: ReadonlyMap<string, number> = new Map()): Overview {
  const who: Record<Who, number> = { ai: 0, check: 0, you: 0, code: 0 };
  const now: Record<Now, number> = { now: 0, you: 0, block: 0, done: 0, todo: 0 };
  const live: StepIn[] = [];
  let working = false;
  const depts = byDept(jobs).map((g) => {
    let byAi = 0, total = 0;
    const out = g.jobs.map((j): OvJob => {
      const run = runs.get(j.id) ?? null;
      // a run's own copy of the map, so the squares match the steps it ran; once it has ended and the job was saved since
      // (fix 2026-12-21), the job as saved now, so a changed map shows its new steps before the next run
      const ranOld = !!run && run.state !== "running" && changedSince(j, run);
      const rows = run && !ranOld ? steps.get(run.id) ?? [] : [];
      if (run?.state === "running") live.push(...rows);
      const stopped = run?.state === "stopped";
      const map = run && !ranOld ? run.steps : j.steps;
      const href = run && !ranOld ? `/jobs/${j.id}?run=${run.id}` : `/jobs/${j.id}`;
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
      return { id: j.id, title: j.title, chip, href, steps: sq, line: jobLine(j, run, clock, mayRun, waiting.get(j.id) ?? 0) };
    });
    return { name: g.name ?? NO_DEPT, jobs: out, byAi, total };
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
