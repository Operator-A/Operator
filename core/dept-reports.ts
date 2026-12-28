import "server-only";
// Department reports (docs/dept-reports.md, department reports slice 1, decided 2026-12-22). Write a report (an approver and up,
// dashboard/reportActions.ts) keeps a `dept_reports` row and queues one `report` job; the worker (app/api/jobs/[id]) runs it
// here as one run of the business's hidden Department reports agent through withRun (trigger "dept_report"), one model turn
// with no tools on the business's thinking model (the cheapest of its maker when that is over the cap), priced before and after
// in code inside REPORT_CAPS. It reads only that department's own runs, fenced as data; every number is worked out in code and
// the reply is read in code (core/dept-report-rules.ts readReport). The row's stage moves as it goes, so the writing screen and
// the pill can say where it is. It changes nothing else: no job, step, card or level moves because of it.
import { db } from "@/core/db";
import { withRun } from "@/core/runs";
import { enqueue, kick } from "@/core/jobs";
import { audit } from "@/core/audit";
import { thinkingNow } from "@/core/thinking";
import { capPick } from "@/core/thinking-rules";
import { modelClient } from "@/integrations/llm";
import { MODEL_LIST, modelDef } from "@/integrations/models";
import { costUsd } from "@/integrations/anthropic";
import { maxOutFor, tokensIn } from "@/core/revise-rules";
import { numberWords, runNumbers } from "@/core/recap-rules";
import { savedArtifacts } from "@/core/claude-artifact-rules";
import { goalRows, goalViews } from "@/core/dept-goals";
import { goalView, type GoalPick, type GoalView } from "@/core/dept-goal-rules";
import { readStoredSummary } from "@/core/run-summary-rules";
import type { JobStep } from "@/core/jobmap-rules";
import { deptTodos, saveTodos } from "@/core/report-todos";
import { todoPromptLines, todoView, type TodoItem } from "@/core/report-todo-rules";
import { whoOf } from "@/core/overview-rules";
import { RANGES, RANGE_WORDS, REPORTER_NAME, REPORTER_PREFIX, REPORT_CAPS, REPORT_SYSTEM, REPORT_TRIGGER, jobRows, rangeStart, rangeWords, readDays, readDept, readRange, readReport, readSince, readStoredReport, reportNumbers, countSince, reportEnd, reportProblem, reportPrompt, reportRecord, resultNumbers, shownState, withArtifacts, type InJob, type InRun, type PageReport, type PastReport, type RangeChip, type ReportBody, type ReportState } from "@/core/dept-report-rules";

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
const MISSING = "Reports need the migration 20270329090000_dept_reports.sql applied first.";

/** A report as the pages show it. */
export interface ShownReport { id: string; dept: string; days: number; state: ReportState; stage: number; runs: number; body: ReportBody | null; error: string | null; model: string | null; usd: number; at: string; endedAt: string | null }
const COLS = "id, department, days, state, stage, runs, body, error, model, cost_usd, created_at, ended_at";
function shown(x: Record<string, unknown>, now: number): ShownReport {
  const state = shownState({ state: String(x.state), created_at: String(x.created_at) }, now);
  return { id: String(x.id), dept: String(x.department), days: Number(x.days) || REPORT_CAPS.start, state, stage: Number(x.stage) || 0, runs: Number(x.runs) || 0,
    body: state === "ready" ? readStoredReport(x.body) : null,
    error: state === "failed" ? (typeof x.error === "string" && x.error ? x.error : "It stopped before it finished.") : null,
    model: typeof x.model === "string" ? x.model : null, usd: Number(x.cost_usd) || 0, at: String(x.created_at), endedAt: typeof x.ended_at === "string" ? x.ended_at : null };
}

/** Each department's newest report (one read). Empty before the migration. */
export async function latestReports(now: number = Date.now()): Promise<Map<string, ShownReport>> {
  const { data, error } = await db().from("dept_reports").select(COLS).order("created_at", { ascending: false }).limit(100);
  const out = new Map<string, ShownReport>();
  for (const x of error ? [] : (data ?? []) as Record<string, unknown>[]) if (!out.has(String(x.department))) out.set(String(x.department), shown(x, now));
  return out;
}

/**
 * For the Feed's department card (report card redesign, decided 2026-12-23): how many real runs of each department's jobs have
 * finished since its newest finished report's window ended. Zero means the report is fresh. One read of the jobs, one of runs.
 */
export async function runsSince(reports: ReadonlyMap<string, ShownReport>): Promise<Map<string, number>> {
  const ends = new Map<string, number>();
  for (const [d, r] of reports) { const e = reportEnd({ state: r.state, to: r.body?.to ?? null, endedAt: r.endedAt, at: r.at }); if (e !== null) ends.set(d, e); }
  if (!ends.size) return new Map();
  const j = await db().from("job_maps").select("id, department").eq("state", "ready").in("department", [...ends.keys()]).limit(500);
  const dept = new Map(((j.data ?? []) as { id: string; department: string }[]).map((x) => [String(x.id), String(x.department)]));
  if (j.error || !dept.size) return countSince(ends, []);
  const r = await db().from("job_map_runs").select("job_id, started_at").in("job_id", [...dept.keys()]).eq("practice", false).neq("state", "running")
    .gte("started_at", new Date(Math.min(...ends.values())).toISOString()).limit(2000);
  return countSince(ends, ((r.data ?? []) as { job_id: string; started_at: string }[]).map((x) => ({ dept: dept.get(String(x.job_id)) ?? "", started: Date.parse(x.started_at) })));
}

/** A department's newest finished report (Claude's get_report), or null. */
export async function newestReady(dept: string, now: number = Date.now()): Promise<ShownReport | null> {
  const { data, error } = await db().from("dept_reports").select(COLS).eq("department", dept).eq("state", "ready").order("created_at", { ascending: false }).limit(1);
  return error || !data?.[0] ? null : shown(data[0] as Record<string, unknown>, now);
}

/** Reports started in the last 30 minutes, for the pill that follows you across pages: no words, only where each stands. */
export async function liveReports(now: number = Date.now()): Promise<{ id: string; dept: string; state: ReportState; stage: number; runs: number; sugs: number }[]> {
  const { data, error } = await db().from("dept_reports").select("id, department, days, state, stage, runs, body, created_at").gte("created_at", new Date(now - 30 * 6e4).toISOString()).order("created_at", { ascending: false }).limit(5);
  if (error) return [];
  return ((data ?? []) as Record<string, unknown>[]).map((x) => {
    const s = shown(x, now);
    return { id: s.id, dept: s.dept, state: s.state, stage: s.stage, runs: s.runs, sugs: s.body?.sugs.length ?? 0 };
  });
}

/** A report's time in the business's zone, e.g. "Dec 22, 5:30 PM". */
const timeIn = (iso: string | null, tz: string) => (iso ? new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(Date.parse(iso)) : "");
const withWhen = (b: ReportBody | null, tz: string): ReportBody | null => (b ? { ...b, jobs: b.jobs.map((j) => (j.arts ? { ...j, arts: j.arts.map((a) => ({ ...a, when: timeIn(a.at, tz) })) } : j)) } : b);
const pageOf = (r: ShownReport, tz: string): PageReport => ({ id: r.id, state: r.state, stage: r.stage, runs: r.runs, body: withWhen(r.body, tz), error: r.error, written: timeIn(r.endedAt ?? r.at, tz),
  model: r.model ? modelDef(r.model)?.label ?? r.model : "", cents: `${Math.max(1, Math.round(r.usd * 100))}¢` });

/**
 * One department's report as its page shows it (department reports slice 2): the newest report, or the
 * earlier one `id` names; up to REPORT_CAPS.past earlier finished ones; and each range chip with the runs it would read. One
 * read round: the department's reports beside its jobs, then its real runs of the last 30 days (counted per chip in code).
 */
export async function reportView(dept: string, id: string | null, tz: string, me: string, now: number = Date.now()): Promise<{ report: PageReport | null; newest: boolean; past: PastReport[]; ranges: RangeChip[]; jobs: number; titles: string[]; goals: GoalView[]; numbers: GoalPick[]; waiting: number; todos: { open: TodoItem[]; closed: TodoItem[] } | null; missing?: string }> {
  const [r, j, g, w, t] = await Promise.all([
    db().from("dept_reports").select(COLS).eq("department", dept).order("created_at", { ascending: false }).limit(REPORT_CAPS.past + 4),
    db().from("job_maps").select("id, title, steps").eq("state", "ready").eq("department", dept).order("updated_at", { ascending: false }).limit(100),
    goalRows(dept),
    db().from("approvals").select("id", { count: "exact", head: true }).eq("status", "pending"),
    deptTodos(dept),
  ]);
  const ids = (j.data ?? []).map((x) => x.id as string);
  const c = ids.length ? await db().from("job_map_runs").select("started_at").in("job_id", ids).eq("practice", false).neq("state", "running").gte("started_at", new Date(now - 30 * 864e5).toISOString()).limit(1000) : { data: [] };
  const list = r.error ? [] : ((r.data ?? []) as Record<string, unknown>[]).map((x) => shown(x, now));
  const picked = (id && isUuid(id) ? list.find((x) => x.id === id) : null) ?? (id && isUuid(id) ? await one(id, dept, now) : null);
  const report = picked ?? list[0] ?? null;
  const lastTo = list.find((x) => x.state === "ready" && x.body?.to)?.body?.to ?? null;
  // goals are measured against the newest finished report's numbers, the ones the owner picks a new goal from (slice 3)
  const saved = list.find((x) => x.state === "ready" && x.body)?.body?.numbers ?? [];
  const goals = g.map((x) => goalView(x, saved, now));
  const numbers = saved.map((n) => ({ value: `${n.jobId}|${n.key}`, label: n.label, job: n.job, now: numberWords(n.now, n.unit) }));
  const starts = ((c.data ?? []) as { started_at: string }[]).map((x) => Date.parse(x.started_at));
  const ranges = RANGES.map((range) => { const s = rangeStart(range, lastTo, now); return { range, label: RANGE_WORDS[range], runs: Math.min(starts.filter((t) => t >= s.since).length, REPORT_CAPS.runs) }; });
  const past = list.filter((x) => x.state === "ready" && x.body && x.id !== report?.id).slice(0, REPORT_CAPS.past)
    .map((x) => ({ id: x.id, written: timeIn(x.endedAt ?? x.at, tz), range: rangeWords(x.body!.from, x.body!.to), headline: x.body!.headline }));
  const newest = !report || report.id === list[0]?.id;
  // the to-dos it shows (report to-dos slice 1): a report written before them has none, and shows its suggestions as before
  const todoIds = (report?.body?.sugs ?? []).flatMap((s) => (s.todo ? [s.todo] : []));
  // the department's saved jobs, so a merge to-do names both jobs again, a carried-over one too
  const ends = ((j.data ?? []) as { id: string; title: string | null; steps: JobStep[] | null }[]).map((x) => ({ id: x.id, title: x.title || "A job", squares: (Array.isArray(x.steps) ? x.steps : []).map((s) => whoOf(s)) }));
  const todos = t && report?.body && todoIds.length ? todoView(t, { reportId: report.id, ids: todoIds, newest, me, tz, now, jobs: ends }) : null;
  return { report: report ? pageOf(report, tz) : null, newest, past, ranges, jobs: ids.length,
    titles: (j.data ?? []).slice(0, 4).map((x) => String(x.title ?? "")), goals, numbers, waiting: w.error ? 0 : w.count ?? 0, todos, ...(r.error ? { missing: MISSING } : {}) };
}
async function one(id: string, dept: string, now: number): Promise<ShownReport | null> {
  const { data, error } = await db().from("dept_reports").select(COLS).eq("id", id).eq("department", dept).maybeSingle();
  return error || !data ? null : shown(data as Record<string, unknown>, now);
}

/** Starts a report: keeps its row and queues the job. An approver's tap (the action checks the role). */
export async function startReport(rawDept: unknown, rawRange: unknown, me: { email: string }, origin: string | null): Promise<{ ok: boolean; text: string; id?: string }> {
  const dept = readDept(rawDept), range = readRange(rawRange);
  if (!dept) return { ok: false, text: "That department isn't one OPERATOR knows." };
  const now = Date.now();
  const midnight = new Date(now).setUTCHours(0, 0, 0, 0);
  const [jobs, last, writing, today] = await Promise.all([
    db().from("job_maps").select("id").eq("state", "ready").eq("department", dept).limit(100),
    db().from("dept_reports").select("body").eq("department", dept).eq("state", "ready").order("created_at", { ascending: false }).limit(1),
    db().from("dept_reports").select("id").eq("department", dept).eq("state", "writing").gte("created_at", new Date(now - REPORT_CAPS.staleMs).toISOString()).limit(1),
    db().from("dept_reports").select("id", { count: "exact", head: true }).gte("created_at", new Date(midnight).toISOString()),
  ]);
  if (jobs.error || last.error || writing.error) return { ok: false, text: MISSING };
  const r = rangeStart(range, readStoredReport(last.data?.[0]?.body)?.to ?? null, now);
  const ids = (jobs.data ?? []).map((x) => x.id as string);
  const c = ids.length ? await db().from("job_map_runs").select("id", { count: "exact", head: true }).in("job_id", ids).eq("practice", false).neq("state", "running").gte("started_at", new Date(r.since).toISOString()) : { count: 0 };
  const runs = Math.min(c.count ?? 0, REPORT_CAPS.runs);
  const problem = reportProblem({ dept, jobs: ids.length, runs, when: r.words, writing: !!writing.data?.length, dayCount: today.count ?? 0 });
  if (problem) return { ok: false, text: problem };
  const ins = await db().from("dept_reports").insert({ department: dept, days: r.days, runs, started_by: me.email.slice(0, 200) }).select("id").single();
  if (ins.error) return { ok: false, text: ins.error.message };
  const id = ins.data.id as string;
  try {
    const job = await enqueue("report", { reportId: id, since: new Date(r.since).toISOString() }, `report:${id}`);
    if (job && origin) await kick(origin, job);
  } catch (e) {
    await db().from("dept_reports").update({ state: "failed", error: "It couldn't be queued.", ended_at: new Date().toISOString() }).eq("id", id);
    return { ok: false, text: e instanceof Error ? e.message.slice(0, 200) : "It couldn't be queued." };
  }
  await audit(me, "write_report", null, { department: dept, range, report: id });
  return { ok: true, text: "Writing.", id };
}

/** The worker's payload, read as data. */
export function readReportPayload(v: unknown): { reportId: string; since: string | null } | null {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return isUuid(o.reportId) ? { reportId: o.reportId, since: typeof o.since === "string" ? o.since.slice(0, 40) : null } : null;
}

/** The business's one hidden Department reports agent, made the first time; never a step's doer, never on duty. */
async function reporter(model: string): Promise<string> {
  const budget = REPORT_CAPS.perDay * REPORT_CAPS.usd;
  const { data } = await db().from("agents").select("id").like("id", `${REPORTER_PREFIX}%`).limit(1);
  const had = (data ?? [])[0]?.id as string | undefined;
  if (had) { await db().from("agents").update({ model, daily_budget_usd: budget }).eq("id", had); return had; }
  const id = `${REPORTER_PREFIX}${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const a = await db().from("agents").insert({ id, name: REPORTER_NAME, model, enabled: true, daily_budget_usd: budget, shown: false });
  if (a.error) throw new Error(a.error.message);
  return id;
}

/** What the department's runs hold: its jobs, its real runs in the range (newest, at most REPORT_CAPS.runs) and their numbers. */
async function reportInput(dept: string, since: number): Promise<{ jobs: InJob[]; runs: InRun[] } | { failed: string }> {
  const j = await db().from("job_maps").select("id, title, why, steps").eq("state", "ready").eq("department", dept).order("title").limit(100);
  if (j.error) return { failed: j.error.message };
  // who does each step rides along for a merge card's squares (merge jobs, decided 2026-12-27); the prompt never holds them
  const jobs = ((j.data ?? []) as { id: string; title: string | null; why: string | null; steps: JobStep[] | null }[]).map((x) => ({ id: x.id, title: x.title || "A job", why: x.why ?? "", squares: (Array.isArray(x.steps) ? x.steps : []).map((st) => whoOf(st)) }));
  if (!jobs.length) return { jobs, runs: [] };
  const r = await db().from("job_map_runs").select("id, job_id, state, steps, started_at, summary").in("job_id", jobs.map((x) => x.id)).eq("practice", false).neq("state", "running")
    .gte("started_at", new Date(since).toISOString()).order("started_at", { ascending: false }).limit(REPORT_CAPS.runs);
  if (r.error) return { failed: r.error.message };
  const list = (r.data ?? []) as { id: string; job_id: string; state: string; steps: JobStep[]; started_at: string; summary: unknown }[];
  if (!list.length) return { jobs, runs: [] };
  const s = await db().from("job_map_steps").select("run_id, key, idx, state, value, agent_run_id, why").in("run_id", list.map((x) => x.id)).order("idx");
  if (s.error) return { failed: s.error.message };
  const steps = (s.data ?? []) as { run_id: string; key: string; idx: number; state: string; value: number | null; agent_run_id: string | null; why: string | null }[];
  const agentIds = [...new Set(steps.flatMap((x) => (x.agent_run_id && isUuid(x.agent_run_id) ? [x.agent_run_id] : [])))];
  // the same read also brings each step's Claude artifacts and when its run ended, for the job rows (decided 2026-12-25)
  const m = agentIds.length ? await db().from("agent_runs").select("id, metrics, ended_at, started_at, artifacts:claude_session->artifacts").in("id", agentIds) : { data: [], error: null };
  const agentRows = (m.error ? [] : m.data ?? []) as { id: string; metrics: unknown; ended_at: string | null; started_at: string | null; artifacts: unknown }[];
  const metrics: Record<string, unknown> = Object.fromEntries(agentRows.map((x) => [x.id, x.metrics]));
  const made = new Map(agentRows.map((x) => [x.id, savedArtifacts(x.artifacts).map((a) => ({ ...a, at: x.ended_at ?? x.started_at ?? "" })).filter((a) => a.at)]));
  const runs: InRun[] = list.map((x) => {
    const mine = steps.filter((y) => y.run_id === x.id);
    const sum = readStoredSummary(x.summary);
    const stuck = mine.find((y) => y.state === "blocked" && y.why && y.why !== "The run was stopped.");
    return { id: x.id, jobId: x.job_id, state: x.state === "done" ? "done" : "stopped", startedAt: x.started_at,
      headline: sum?.headline ?? null, lines: sum?.lines.map((l) => `${l.mark === "did" ? "did" : l.mark === "not" ? "didn't" : "gap"}: ${l.text}`) ?? [],
      stop: x.state === "stopped" ? (stuck?.why ?? "Stopped by hand.") : null,
      numbers: runNumbers(Array.isArray(x.steps) ? x.steps : [], mine, metrics),
      arts: mine.flatMap((y) => (y.agent_run_id ? made.get(y.agent_run_id) ?? [] : [])) };
  });
  return { jobs, runs };
}

/** The report job: writes one report, moving its stage as it goes. Returns what the jobs list shows. */
export async function runReportJob(p: { reportId: string; since?: string | null }): Promise<{ failed?: boolean; outcome: string; runId?: string }> {
  const row = await db().from("dept_reports").select("id, department, days, state, created_at").eq("id", p.reportId).maybeSingle();
  if (row.error) return { failed: true, outcome: row.error.message };
  if (!row.data || row.data.state !== "writing") return { outcome: "That report isn't waiting to be written." };
  const dept = String(row.data.department), now = Date.now();
  // the range the tap picked (the payload's start, slice 2); an older job without one covers the row's 7 or 30 days
  const picked = readSince(p.since, now), rowDays = readDays(row.data.days);
  const since = picked ?? now - rowDays * 864e5;
  const days = Math.max(1, Math.ceil((now - since) / 864e5));
  const when = picked === null ? `the last ${rowDays} days` : `since ${new Date(since).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })} (${days} ${days === 1 ? "day" : "days"})`;
  const stage = (n: number) => db().from("dept_reports").update({ stage: n }).eq("id", p.reportId).eq("state", "writing");
  const fail = async (why: string, runId?: string) => {
    await db().from("dept_reports").update({ state: "failed", error: why.slice(0, 400), ended_at: new Date().toISOString(), ...(runId ? { run_id: runId } : {}) }).eq("id", p.reportId);
    return { outcome: why, runId };
  };

  const input = await reportInput(dept, since);
  if ("failed" in input) return fail(input.failed);
  if (!input.runs.length) return fail(`No ${dept} job ran ${picked === null ? `in the last ${rowDays} days` : `since ${new Date(since).toISOString().slice(0, 10)}`}.`);
  await stage(1);
  const nums = resultNumbers(input.jobs, input.runs);
  const { rows, idle } = jobRows(input.jobs, input.runs);
  const record = reportRecord(input.jobs, input.runs);
  // the owner's goals, measured in code against these runs' numbers (slice 3)
  // and the department's to-do list from earlier reports, so the writer doesn't suggest one again (report to-dos slice 1)
  const [goals, todos] = await Promise.all([goalViews(dept, nums.map((n) => ({ key: n.key, jobId: n.jobId, job: n.job, label: n.label, unit: n.unit, now: n.now, first: n.first })), now), deptTodos(dept)]);
  await stage(2);
  const prompt = reportPrompt({ dept, days, when, jobs: input.jobs, rows, idle, nums, record, goals, todos: todos ? todoPromptLines(todos, now) : [] });
  const ok = reportNumbers({ days, jobs: input.jobs, runs: input.runs, nums, rows, record, goals });

  // the thinking model when it fits the 10¢ cap, else the cheapest of its maker that does (docs/thinking-model.md)
  const think = await thinkingNow();
  if (!think.order.length) return fail("No model is ready to write the report.");
  const inTokens = tokensIn(REPORT_SYSTEM + prompt);
  const fits = (id: string) => { const d = modelDef(id); return !!d && maxOutFor(d, inTokens, REPORT_CAPS.usd, REPORT_CAPS.outMax) >= REPORT_CAPS.outMin; };
  const chosen = capPick(think.order[0], think.order, MODEL_LIST, fits);
  if (!chosen) return fail(`These runs are too long to report on within ${Math.round(REPORT_CAPS.usd * 100)}¢.`);
  const model = chosen.model;
  const maxOut = maxOutFor(modelDef(model)!, inTokens, REPORT_CAPS.usd, REPORT_CAPS.outMax);
  await stage(3);

  let text = "", usd = 0;
  const agent = await reporter(model);
  const res = await withRun(agent, REPORT_TRIGGER, async () => {
    const out = await modelClient(model).turn({ model, maxOut, effort: "low", tools: [], system: [{ type: "text", text: REPORT_SYSTEM }], messages: [{ role: "user", content: [{ type: "text", text: prompt }] }] });
    text = out.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n");
    usd = costUsd(model, out.usage.tokensIn, out.usage.tokensOut, 0, { write: out.usage.cacheWrite, read: out.usage.cacheRead });
    return { status: text ? "ok" : "skipped", summary: text ? `Wrote the ${dept} report.` : "The model answered with no text.", tokensIn: out.usage.tokensIn, tokensOut: out.usage.tokensOut, costUsd: usd };
  });
  usd = res.costUsd ?? usd;
  if (res.status !== "ok") return fail(`No report: ${res.summary.slice(0, 200)}`, res.runId);
  const body = readReport(text, { dept, days, jobs: input.jobs, rows, idle, nums, ok, goals, from: new Date(since).toISOString(), to: new Date(now).toISOString() });
  if (!body) return fail("The report didn't pass code's checks (a number the runs don't hold, or a link), so it wasn't kept.", res.runId);
  // code adds each job's Claude artifacts after the model wrote it; the model never saw them (decided 2026-12-25)
  body.jobs = withArtifacts(body.jobs, input.runs);
  // each suggestion kept as a to-do: one already on the list is that to-do, or dropped when it was done or skipped
  body.sugs = await saveTodos(dept, p.reportId, body.sugs, todos);
  const { error } = await db().from("dept_reports").update({ state: "ready", stage: 4, body, model, cost_usd: Math.round(usd * 10000) / 10000, run_id: res.runId, ended_at: new Date().toISOString() })
    .eq("id", p.reportId).eq("state", "writing");
  if (error) return { failed: true, outcome: error.message, runId: res.runId };
  return { outcome: `Wrote the ${dept} report.`, runId: res.runId };
}
