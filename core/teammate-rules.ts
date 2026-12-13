// Born teammates (docs/job-maps.md, jobs slice 3b, decided 2026-12-13): a job's model or tool step that came back clean
// TEAMMATE.streak runs in a row is offered to the owner as a teammate. Only the owner's tap makes one, under a name the
// owner types; OPERATOR never names or makes one by itself. A teammate is the step's own hidden doer (the same agents row),
// so its record, lessons and Ask me / Allow carry over and nothing new is granted: its reads and its one action stay what
// the owner's saves gave it. Pure functions here; the rows are in core/teammates.ts.
// Run the checks: npm run check:teammates

export const TEAMMATE = {
  /** Clean runs in a row before OPERATOR offers a step as a teammate. */
  streak: 10,
  /** At most this many teammates per business. */
  max: 30,
  nameMax: 40,
  /** "Tell it about this job": the owner's own words for one job's use of a teammate. */
  briefMax: 600,
  instructionsMax: 4000,
  /** Runs read per doer when working out its record. */
  window: 30,
  /** Squares on a teammate's page. */
  squares: 14,
} as const;

/** One finished step run of a doer, newest first, as code reads it. */
export interface StepOutcome {
  /** done or blocked; other states are still going and don't count yet. */
  state: string;
  attempts: number;
  /** The step's why: a send-back starts with the person's note (SENT_BACK). */
  sentBack: boolean;
  /** A card of this step that an approver edited before it went. */
  edited: boolean;
  costUsd: number;
  at: string;
}

/** Clean: done the first time, never sent back, and no card edited. Anything else breaks the streak. */
export const isClean = (o: StepOutcome) => o.state === "done" && o.attempts === 0 && !o.sentBack && !o.edited;
const finished = (o: StepOutcome) => o.state === "done" || o.state === "blocked";

/** Clean runs in a row, newest first, counting only runs that finished (after `since`, when the owner said Not now). */
export function streakOf(rows: readonly StepOutcome[], since: string | null = null): number {
  let n = 0;
  for (const r of rows) {
    if (!finished(r)) continue;
    if (since && r.at <= since) break;
    if (!isClean(r)) break;
    n++;
  }
  return n;
}

export interface Record_ { runs: number; clean: number; sentBack: number; avgUsd: number; squares: ("clean" | "back" | "other")[] }

/** A teammate's record over its last runs (newest first in, oldest first out for the squares). Numbers worked out in code. */
export function recordOf(rows: readonly StepOutcome[]): Record_ {
  const done = rows.filter(finished).slice(0, TEAMMATE.window);
  const cost = done.reduce((s, r) => s + (Number.isFinite(r.costUsd) ? r.costUsd : 0), 0);
  return {
    runs: done.length,
    clean: done.filter(isClean).length,
    sentBack: done.filter((r) => r.sentBack).length,
    avgUsd: done.length ? Math.round((cost / done.length) * 100) / 100 : 0,
    squares: done.slice(0, TEAMMATE.squares).reverse().map((r) => (isClean(r) ? "clean" : r.sentBack ? "back" : "other")),
  };
}

/** Whether to offer a doer as a teammate: not one already, and the streak reached. */
export const offers = (o: { teammate: boolean; streak: number }) => !o.teammate && o.streak >= TEAMMATE.streak;

/** The owner's name for a teammate: one line, letters, numbers and a little punctuation, no links or addresses. */
export function readName(raw: unknown): string | { problem: string } {
  const s = typeof raw === "string" ? raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim() : "";
  if (!s) return { problem: "Give it a name." };
  if (s.length > TEAMMATE.nameMax) return { problem: `Keep the name under ${TEAMMATE.nameMax + 1} characters.` };
  if (/[@<>{}\\]|https?:|www\./i.test(s)) return { problem: "A name can't hold a link or an address." };
  return s;
}

/** A job's own words for a teammate on one step (optional): cut, control characters out. */
export const readBrief = (raw: unknown) =>
  typeof raw === "string" ? raw.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").trim().slice(0, TEAMMATE.briefMax) : "";

/** Two letters for a teammate's badge. */
export function initials(name: string): string {
  const w = name.trim().split(/\s+/).filter(Boolean);
  const two = w.length >= 2 ? w[0][0] + w[1][0] : (w[0] ?? "?").slice(0, 2);
  return two.toUpperCase();
}

/** "13 of 14 clean", "No runs yet". */
export const recordWords = (r: Pick<Record_, "runs" | "clean">) => (r.runs ? `${r.clean} of ${r.runs} clean` : "No runs yet");

/** Born from: where a teammate came from, kept as data. */
export interface BornFrom { job: string; key: string; title: string; jobTitle: string }
export function readBorn(raw: unknown): BornFrom | null {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!r || typeof r.job !== "string" || typeof r.key !== "string") return null;
  return { job: r.job, key: r.key, title: String(r.title ?? "").slice(0, 120), jobTitle: String(r.jobTitle ?? "").slice(0, 120) };
}
