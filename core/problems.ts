import "server-only";
// The problems feed (docs/problems.md): reads what core/problem-rules.ts groups, for the current org, through db(). Two
// small rounds: the window's failed runs, refusals, job runs and the Ops check's light read, then the blocked steps of
// those job runs and their jobs' titles. A table it can't read counts as nothing found.
import { db } from "@/core/db";
import { readOps } from "@/core/ops";
import { getRunWho } from "@/core/run-who";
import { whoLine } from "@/core/run-who-rules";
import { DOER_KINDS, type DoerKind } from "@/core/jobmap-rules";
import { problemsOf, type BlockedStep, type FailedRun, type Problem, type RefusedCard } from "@/core/problem-rules";

const DAY = 864e5;
const rows = <T>(x: { data: unknown; error: unknown }): T[] => (x.error ? [] : ((x.data ?? []) as T[]));

/** Everything that stopped work in the last `days` days, grouped and prioritized. */
export async function readProblems(days: number, now = Date.now()): Promise<Problem[]> {
  const since = new Date(now - days * DAY).toISOString();
  const [failed, refused, runs, ops, who] = await Promise.all([
    db().from("agent_runs").select("agent_id, error, started_at").eq("status", "failed").gte("started_at", since).order("started_at", { ascending: false }).limit(1000),
    db().from("agent_actions").select("reason, decided_at, created_at, executed_at").eq("status", "refused").or(`created_at.gte.${since},executed_at.gte.${since}`).order("created_at", { ascending: false }).limit(1000),
    db().from("job_map_runs").select("id, job_id, practice, steps, started_at").gte("started_at", since).order("started_at", { ascending: false }).limit(500),
    readOps(now, { light: true }).then((x) => x.findings, () => []),
    getRunWho().catch(() => null),
  ]);
  const jobRuns = rows<{ id: string; job_id: string; practice: boolean; steps: unknown; started_at: string }>(runs);
  const ids = jobRuns.map((r) => r.id), jobIds = [...new Set(jobRuns.map((r) => r.job_id))];
  const [steps, maps] = ids.length ? await Promise.all([
    db().from("job_map_steps").select("run_id, key, why, started_at, ended_at").eq("state", "blocked").in("run_id", ids).limit(2000),
    db().from("job_maps").select("id, title").in("id", jobIds),
  ]) : [{ data: [], error: null }, { data: [], error: null }];
  const byRun = new Map(jobRuns.map((r) => [r.id, r]));
  const titles = new Map(rows<{ id: string; title: string }>(maps).map((r) => [r.id, r.title]));
  const blocked: BlockedStep[] = rows<{ run_id: string; key: string; why: string | null; started_at: string | null; ended_at: string | null }>(steps).flatMap((s) => {
    const r = byRun.get(s.run_id);
    if (!r) return [];
    const step = (Array.isArray(r.steps) ? (r.steps as { key?: string; title?: string; kind?: string }[]) : []).find((x) => x?.key === s.key);
    const kind = (DOER_KINDS as readonly string[]).includes(step?.kind ?? "") ? (step!.kind as DoerKind) : "model";
    return [{ at: s.ended_at ?? s.started_at ?? r.started_at, why: s.why, kind, runId: r.id, jobId: r.job_id, stepKey: s.key, stepTitle: step?.title || s.key, jobTitle: titles.get(r.job_id) ?? "A job", practice: !!r.practice }];
  });
  const failedRuns: FailedRun[] = rows<{ agent_id: string; error: string | null; started_at: string }>(failed).map((r) => {
    const w = who?.who(r.agent_id);
    return { at: r.started_at, error: r.error, who: w ? whoLine(w) : null, jobId: w?.jobId ?? null };
  });
  const refusedCards: RefusedCard[] = rows<{ reason: string | null; decided_at: string | null; created_at: string; executed_at: string | null }>(refused)
    .map((r) => ({ at: r.executed_at ?? r.created_at, reason: r.reason, approved: !!r.decided_at }));
  return problemsOf({ now, days, failedRuns, blocked, refused: refusedCards, ops });
}
