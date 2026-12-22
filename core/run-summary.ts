import "server-only";
// Run summaries (docs/overview.md, clearer run cards slice 2, decided 2026-12-22): when a job run ends, the worker runs one
// `run_summary` job for it. That is one run of the business's hidden Run summary agent through withRun (trigger
// "run_summary"), one model turn with no tools on the business's thinking model (the cheapest of its maker when that is over
// the cap), priced before and after in code inside SUMMARY_CAPS, reading only the run's own steps fenced as data. Code reads
// the reply (core/run-summary-rules.ts readSummary) and keeps it once on the run (job_map_runs.summary) as the model's words.
// It changes nothing else: no step, card, note or level moves because of it.
import { db } from "@/core/db";
import { withRun } from "@/core/runs";
import { asksOf } from "@/core/jobmaps";
import { enqueue, kick } from "@/core/jobs";
import { thinkingNow } from "@/core/thinking";
import { capPick } from "@/core/thinking-rules";
import { modelClient } from "@/integrations/llm";
import { MODEL_LIST, modelDef } from "@/integrations/models";
import { costUsd } from "@/integrations/anthropic";
import { maxOutFor, tokensIn } from "@/core/revise-rules";
import type { JobStep } from "@/core/jobmap-rules";
import { RUN_SUMMARY_TRIGGER, SUMMARIZER_NAME, SUMMARIZER_PREFIX, SUMMARY_CAPS, SUMMARY_SYSTEM, allowedNumbers, readStoredSummary, readSummary, summaryProblem, summaryPrompt, summaryRecord, wantsSummary, type RunSummary, type SummaryInput } from "@/core/run-summary-rules";

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

/** Queues the run's one summary when it ended (done, or stopped by hand). Never throws: a card keeps code's words without it. */
export async function queueRunSummary(runId: string, origin: string | null, byHand = false): Promise<void> {
  if (!isUuid(runId)) return;
  try {
    const id = await enqueue("run_summary", { runId, byHand }, `summary:${runId}`);
    // without an origin the scheduler's next round (every 15 minutes) kicks it
    if (id && origin) await kick(origin, id);
  } catch (e) {
    // before 20270327090000_run_summaries.sql the queue refuses the kind; the run is unchanged
    console.error("[run-summary] queue", e instanceof Error ? e.message : e);
  }
}

/** The worker's payload, read as data. */
export function readSummaryPayload(v: unknown): { runId: string; byHand: boolean } | null {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return isUuid(o.runId) ? { runId: o.runId, byHand: o.byHand === true } : null;
}

/** Summaries written today (UTC day), counted from the run log. */
async function summariesToday(): Promise<number> {
  const since = new Date(); since.setUTCHours(0, 0, 0, 0);
  const { count } = await db().from("agent_runs").select("id", { count: "exact", head: true }).eq("trigger", RUN_SUMMARY_TRIGGER).gte("started_at", since.toISOString());
  return count ?? 0;
}

/** The business's one hidden Run summary agent, made the first time; never a step's doer, never on duty. */
async function summarizer(model: string): Promise<string> {
  const budget = SUMMARY_CAPS.perDay * SUMMARY_CAPS.usd;
  const { data } = await db().from("agents").select("id").like("id", `${SUMMARIZER_PREFIX}%`).limit(1);
  const had = (data ?? [])[0]?.id as string | undefined;
  if (had) { await db().from("agents").update({ model, daily_budget_usd: budget }).eq("id", had); return had; }
  const id = `${SUMMARIZER_PREFIX}${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const a = await db().from("agents").insert({ id, name: SUMMARIZER_NAME, model, enabled: true, daily_budget_usd: budget, shown: false });
  if (a.error) throw new Error(a.error.message);
  return id;
}

/** The run_summary job: writes and keeps one run's summary, once. Returns what the jobs list shows. */
export async function runSummaryJob(p: { runId: string; byHand: boolean }): Promise<{ failed?: boolean; outcome: string; runId?: string }> {
  const r = await db().from("job_map_runs").select("*").eq("id", p.runId).maybeSingle();
  if (r.error) return { failed: true, outcome: r.error.message };
  const run = r.data as { id: string; job_id: string; state: string; practice: boolean; steps: JobStep[]; summary?: unknown } | null;
  if (!run) return { outcome: "That run isn't here." };
  if (!("summary" in run)) return { outcome: "Summaries need the migration 20270327090000_run_summaries.sql applied first." };
  const [s, j, day] = await Promise.all([
    db().from("job_map_steps").select("id, key, idx, state, output, value, why").eq("run_id", run.id).order("idx"),
    db().from("job_maps").select("title").eq("id", run.job_id).maybeSingle(),
    summariesToday(),
  ]);
  if (s.error) return { failed: true, outcome: s.error.message };
  const rows = (s.data ?? []) as { id: string; key: string; idx: number; state: string; output: string | null; value: number | null; why: string | null }[];
  if (run.state === "running" || !wantsSummary(run, rows)) return { outcome: "No summary for this run." };
  const problem = summaryProblem({ had: !!readStoredSummary(run.summary), dayCount: day });
  if (problem) return { outcome: problem };

  const { by } = await asksOf(rows.map((x) => x.id)).catch(() => ({ by: new Map() }));
  const byKey = new Map(rows.map((x) => [x.key, x]));
  const input: SummaryInput = {
    job: (j.data?.title as string | undefined) ?? "A job",
    state: run.state === "done" ? "done" : "stopped",
    practice: run.practice,
    byHand: p.byHand,
    steps: (run.steps ?? []).map((st) => {
      const x = byKey.get(st.key);
      return { title: st.title, kind: st.kind, state: x?.state ?? "waiting", output: x?.output ?? null, why: x?.why ?? null, gaps: x ? by.get(x.id)?.gaps ?? [] : [], value: x?.value ?? null };
    }),
  };
  const record = summaryRecord(input);
  const prompt = summaryPrompt(input, record);

  // the thinking model when it fits the 1¢ cap, else the cheapest of its maker that does (docs/thinking-model.md)
  const now = await thinkingNow();
  if (!now.order.length) return { outcome: "No model is ready for the summary." };
  const inTokens = tokensIn(SUMMARY_SYSTEM + prompt);
  const fits = (id: string) => { const d = modelDef(id); return !!d && maxOutFor(d, inTokens, SUMMARY_CAPS.usd, SUMMARY_CAPS.outMax) >= 150; };
  const chosen = capPick(now.order[0], now.order, MODEL_LIST, fits);
  if (!chosen) return { outcome: `The run is too long to summarize within ${Math.round(SUMMARY_CAPS.usd * 100)}¢.` };
  const model = chosen.model;
  const maxOut = maxOutFor(modelDef(model)!, inTokens, SUMMARY_CAPS.usd, SUMMARY_CAPS.outMax);

  let text = "";
  let usd = 0;
  const agent = await summarizer(model);
  const res = await withRun(agent, RUN_SUMMARY_TRIGGER, async () => {
    const out = await modelClient(model).turn({ model, maxOut, effort: "low", tools: [], system: [{ type: "text", text: SUMMARY_SYSTEM }], messages: [{ role: "user", content: [{ type: "text", text: prompt }] }] });
    text = out.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n");
    usd = costUsd(model, out.usage.tokensIn, out.usage.tokensOut, 0, { write: out.usage.cacheWrite, read: out.usage.cacheRead });
    return { status: text ? "ok" : "skipped", summary: text ? `Summed up a run of “${input.job}”.` : "The model answered with no text.", tokensIn: out.usage.tokensIn, tokensOut: out.usage.tokensOut, costUsd: usd };
  });
  usd = res.costUsd ?? usd;
  if (res.status !== "ok") return { outcome: `No summary: ${res.summary.slice(0, 200)}`, runId: res.runId };
  const read = readSummary(text, allowedNumbers(input, record));
  if (!read) return { outcome: "The summary didn't pass code's checks, so the card keeps code's words.", runId: res.runId };

  const summary: RunSummary = { ...read, model, usd: Math.round(usd * 10000) / 10000, at: new Date().toISOString(), ...(chosen.fell ? { fell: chosen.fell } : {}) };
  // kept once: only while the run has none
  const { error } = await db().from("job_map_runs").update({ summary }).eq("id", run.id).is("summary", null);
  if (error) return { failed: true, outcome: error.message, runId: res.runId };
  return { outcome: "Summed up.", runId: res.runId };
}
