import "server-only";
// The problems feed (docs/problems.md): reads what core/problem-rules.ts groups, for the current org, through db(). Two
// small rounds: the window's failed runs, refusals, job runs and the Ops check's light read, then the blocked steps of
// those job runs and their jobs' titles. A table it can't read counts as nothing found.
import { db } from "@/core/db";
import { readOps } from "@/core/ops";
import { getRunWho } from "@/core/run-who";
import { whoLine } from "@/core/run-who-rules";
import { DOER_KINDS, type DoerKind } from "@/core/jobmap-rules";
import { problemsOf, type BlockedStep, type FailedRun, type Problem, type RefusedCard, type WantedAsk } from "@/core/problem-rules";

const DAY = 864e5;
const rows = <T>(x: { data: unknown; error: unknown }): T[] => (x.error ? [] : ((x.data ?? []) as T[]));

/** Everything that stopped work in the last `days` days, grouped and prioritized. */
export async function readProblems(days: number, now = Date.now()): Promise<Problem[]> {
  const since = new Date(now - days * DAY).toISOString();
  const [failed, refused, runs, ops, who, drafts, asks] = await Promise.all([
    db().from("agent_runs").select("agent_id, error, started_at").eq("status", "failed").gte("started_at", since).order("started_at", { ascending: false }).limit(1000),
    db().from("agent_actions").select("reason, decided_at, created_at, executed_at").eq("status", "refused").or(`created_at.gte.${since},executed_at.gte.${since}`).order("created_at", { ascending: false }).limit(1000),
    db().from("job_map_runs").select("id, job_id, practice, steps, started_at").gte("started_at", since).order("started_at", { ascending: false }).limit(500),
    readOps(now, { light: true }).then((x) => x.findings, () => []),
    getRunWho().catch(() => null),
    // what job drafts wanted that OPERATOR has no tool for (slice 2); before the wanted migration this read fails and counts nothing
    db().from("job_drafts").select("source, wanted, created_at, updated_at").gte("updated_at", since).order("updated_at", { ascending: false }).limit(500),
    // Find a tool asks for a connector OPERATOR doesn't have (docs/custom-servers.md)
    db().from("connector_requests").select("name, notes, asks, last_asked_at").eq("state", "open").gte("last_asked_at", since).limit(200),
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
  const wanted: WantedAsk[] = [
    ...rows<{ source: string; wanted: unknown; created_at: string; updated_at: string | null }>(drafts).flatMap((d) =>
      (Array.isArray(d.wanted) ? (d.wanted as { name?: unknown; step?: unknown }[]) : []).filter((w) => typeof w?.name === "string")
        .map((w): WantedAsk => ({ at: d.updated_at ?? d.created_at, name: w.name as string, from: d.source === "claude" ? "your Claude" : "job chat", where: typeof w.step === "string" && w.step ? w.step : null }))),
    ...rows<{ name: string; notes: unknown; asks: number; last_asked_at: string }>(asks).flatMap((r) => {
      // each ask in the window; a row whose notes can't be read counts once, when it was last asked
      const at = (Array.isArray(r.notes) ? (r.notes as { at?: unknown }[]) : []).map((n) => (typeof n?.at === "string" ? n.at : "")).filter((t) => t >= since);
      return (at.length ? at : [r.last_asked_at]).map((t): WantedAsk => ({ at: t, name: r.name, from: "Find a tool", where: null }));
    }),
  ];
  return problemsOf({ now, days, failedRuns, blocked, refused: refusedCards, ops, wanted });
}
