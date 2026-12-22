// Activity (docs/activity.md): every run and the Ops check on one page. The filters in its address, who each run was
// (a job's step, a teammate, or an older agent by name), the day groups, and the totals line. Pure: no database, no
// network, so `npm run check:activity` can test it.
import type { Who } from "@/core/run-who-rules";
import { dayLabel } from "./dept-feed";

export const ACTIVITY_HREF = "/activity";

export const RESULTS = ["ok", "failed", "skipped"] as const;
/** How a run started (decided 2026-12-15): a job's step, an approved card being applied, or anything else. */
export const STARTS = ["job", "approval", "other"] as const;
export const RESULT_LABEL: Record<(typeof RESULTS)[number] | "all", string> = { all: "Any", ok: "OK", failed: "Failed", skipped: "Skipped" };
export const START_LABEL: Record<(typeof STARTS)[number] | "all", string> = { all: "Any start", job: "Job steps", approval: "Approvals", other: "Other" };
/** Runs of a job's step: real runs ("job"); practice runs ("preview") never reach Activity. */
export const JOB_TRIGGERS: ReadonlySet<string> = new Set(["job"]);
/** The chip for runs that belong to no department label. */
export const NO_DEPT = "none";
export { deptLabels, whoOf, type Who, type WhoJob } from "@/core/run-who-rules";

export interface ActivityQ { dept: string; result: string; start: string; q: string }
type RawQ = { dept?: string; status?: string; trigger?: string; q?: string };

/** The filters from the address. `dept` is a job's department label, or `none`; anything unknown is "all". */
export function activityQ(sp: RawQ, depts: readonly string[]): ActivityQ {
  const dept = (sp.dept ?? "").trim();
  return {
    dept: dept === NO_DEPT || depts.includes(dept) ? dept : "all",
    result: (RESULTS as readonly string[]).includes(sp.status ?? "") ? sp.status! : "all",
    start: (STARTS as readonly string[]).includes(sp.trigger ?? "") ? sp.trigger! : "all",
    q: (sp.q ?? "").trim().slice(0, 100),
  };
}

/** The address for these filters with `patch` applied; filters left at "all" stay out of it. */
export function activityHref(cur: ActivityQ, patch: Partial<ActivityQ> = {}): string {
  const next = { ...cur, ...patch };
  const p = new URLSearchParams();
  if (next.dept !== "all") p.set("dept", next.dept);
  if (next.result !== "all") p.set("status", next.result);
  if (next.start !== "all") p.set("trigger", next.start);
  if (next.q) p.set("q", next.q);
  const s = p.toString();
  return s ? `${ACTIVITY_HREF}?${s}` : ACTIVITY_HREF;
}

export const filtered = (q: ActivityQ) => q.dept !== "all" || q.result !== "all" || q.start !== "all" || !!q.q;

export interface RunIn { id: string; agent_id: string; trigger: string; status: string; started_at: string; summary: string | null; error: string | null; cost_usd: number }

const startOf = (trigger: string) => (JOB_TRIGGERS.has(trigger) ? "job" : trigger === "approval" ? "approval" : "other");

/** The runs that match. Search reads who it was (job, step, name), the summary and the error. */
export function matchRuns<R extends RunIn>(runs: readonly R[], q: ActivityQ, who: (id: string) => Who): R[] {
  const needle = q.q.toLowerCase();
  return runs.filter((r) => {
    const w = who(r.agent_id);
    return (q.dept === "all" || (w.dept ?? NO_DEPT) === q.dept)
      && (q.result === "all" || r.status === q.result)
      && (q.start === "all" || startOf(r.trigger) === q.start)
      && (!needle || `${r.agent_id} ${w.name} ${w.sub ?? ""} ${r.summary ?? ""} ${r.error ?? ""}`.toLowerCase().includes(needle));
  });
}

/** Runs grouped under Today, Yesterday or the date, newest first, keeping the order they came in. */
export function byDay<R extends RunIn>(runs: readonly R[], tz: string, now: number): { day: string; runs: R[] }[] {
  const out: { day: string; runs: R[] }[] = [];
  for (const r of runs) {
    const day = dayLabel(r.started_at, tz, now);
    const last = out[out.length - 1];
    if (last && last.day === day) last.runs.push(r); else out.push({ day, runs: [r] });
  }
  return out;
}

/** The line under the runs: "8 runs · 5 OK · 1 failed · 1 skipped". Money is added by the page (m4). */
export function totalsLine(runs: readonly RunIn[]): string {
  const n = (s: string) => runs.filter((r) => r.status === s).length;
  return `${runs.length} run${runs.length === 1 ? "" : "s"} · ${n("ok")} OK · ${n("failed")} failed · ${n("skipped")} skipped`;
}

/** What started a run, as a run's title says it ("Job step run · Dec 15"), by its trigger. Older triggers keep a word. */
const RUN_TITLES: Readonly<Record<string, [title: string, why: string]>> = {
  job: ["Job step", "A step of a job"],
  preview: ["Practice", "A practice run of a job: nothing sent or saved"],
  approval: ["Approval", "An approver approved a card, and the gateway applied it"],
  job_chat: ["Job chat", "A message on New job, to draft a job with OPERATOR"],
  job_draft: ["Job draft", "A job drafted from your words"],
  revise: ["Revision", "A draft sent back with a note, written again"],
  learn: ["Lesson", "A lesson from an edit or a note on a card"],
  answer: ["Follow-up", "Its question to you was answered, or took its default"],
  interview: ["Brand interview", "A message on a brand interview page"],
  chat: ["Chat", "A message in a chat"],
  setup: ["Setup", "Part of setting up the business"],
  report: ["Report", "A department report from before 2026-12-15 (those are no longer written)"],
  dept_report: ["Department report", "A report on one department's runs, asked for with Write a report"],
  manual: ["Manual", "Someone pressed Run"],
  cron: ["Scheduled", "A schedule that no longer runs"],
  chain: ["Chain", "A step of a chain (chains were removed)"],
  handoff: ["Hand-off", "A hand-off (hand-offs were removed)"],
  rollup: ["Answer", "A team's work coming back (hand-offs were removed)"],
  project: ["Project task", "A project's task (projects were removed)"],
};
export const runTitle = (trigger: string) => RUN_TITLES[trigger]?.[0] ?? "Other";
/** The Trigger line on a run's replay; a chat run quotes what was asked. */
export const runWhy = (trigger: string, asked?: string | null) =>
  trigger === "chat" && asked ? `${RUN_TITLES.chat[1]}: “${asked.slice(0, 200)}”` : RUN_TITLES[trigger]?.[1] ?? trigger;
