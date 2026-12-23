import "server-only";
// Ask about this run (docs/job-maps.md, run feed slice 3, decided 2026-12-20): one answer is one run of the business's
// hidden Run questions agent through withRun (trigger "run_ask"), one model turn with no tools, on the business's thinking model
// (docs/thinking-model.md, the cheapest of its maker when it is over the cap), priced before and after in code inside FEED_TALK_CAPS. It reads only this run's own feed (feedOf, the same lines the page
// shows) fenced as data. The answer is saved on the run (job_map_runs.asks) as the model's words; it changes nothing else.
import { db } from "@/core/db";
import { withRun } from "@/core/runs";
import { audit } from "@/core/audit";
import { getJob } from "@/core/jobmaps";
import { coordsOf } from "@/core/coordinator";
import { feedCalls } from "@/core/run-feed";
import { feedOf } from "@/core/run-feed-rules";
import { modelClient } from "@/integrations/llm";
import { MODEL_LIST, modelDef } from "@/integrations/models";
import { capPick } from "@/core/thinking-rules";
import { costUsd } from "@/integrations/anthropic";
import { maxOutFor, tokensIn } from "@/core/revise-rules";
import { ASKER_NAME, ASKER_PREFIX, ASK_SYSTEM, FEED_TALK_CAPS, RUN_ASK_TRIGGER, askModel, askProblem, askPrompt, cleanQuestion, feedText, readAnswer, readAsks, type RunAsk } from "@/core/run-ask-rules";

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

/** The run's questions so far; `ok` is false before the migration 20270323090000_run_asks.sql (then the box stays hidden). */
export async function runAsksOf(runId: string): Promise<{ ok: boolean; asks: RunAsk[] }> {
  if (!isUuid(runId)) return { ok: false, asks: [] };
  const { data, error } = await db().from("job_map_runs").select("asks").eq("id", runId).maybeSingle();
  if (error) return { ok: false, asks: [] };
  return { ok: true, asks: readAsks((data as { asks?: unknown } | null)?.asks) };
}

/** Questions the business had answered today (UTC day), counted from the run log. */
async function asksToday(): Promise<number> {
  const since = new Date(); since.setUTCHours(0, 0, 0, 0);
  const { count } = await db().from("agent_runs").select("id", { count: "exact", head: true }).eq("trigger", RUN_ASK_TRIGGER).gte("started_at", since.toISOString());
  return count ?? 0;
}

/** The business's one hidden Run questions agent, made the first time; never a step's doer, never on duty. */
async function asker(model: string): Promise<string> {
  const budget = FEED_TALK_CAPS.perDay * FEED_TALK_CAPS.usd;
  const { data } = await db().from("agents").select("id").like("id", `${ASKER_PREFIX}%`).limit(1);
  const had = (data ?? [])[0]?.id as string | undefined;
  if (had) { await db().from("agents").update({ model, daily_budget_usd: budget }).eq("id", had); return had; }
  const id = `${ASKER_PREFIX}${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const a = await db().from("agents").insert({ id, name: ASKER_NAME, model, enabled: true, daily_budget_usd: budget, shown: false });
  if (a.error) throw new Error(a.error.message);
  return id;
}

/**
 * One question about one run, answered and kept. `ready` is the business's ready models, the thinking model first
 * (draftInputs); answers stay at low effort inside the 2¢ cap. The caller checked
 * the approver role first. The answer never changes the run: no step, card, note or level moves because of it.
 */
export async function askAboutRun(jobId: string, runId: string, raw: unknown, me: { email: string }, ready: readonly string[]): Promise<{ ok: boolean; text: string; ask?: RunAsk }> {
  if (!isUuid(jobId) || !isUuid(runId)) return { ok: false, text: "That run isn't here." };
  const q = cleanQuestion(raw);
  if ("problem" in q) return { ok: false, text: q.problem };
  const [got, had, day] = await Promise.all([getJob(jobId, runId), runAsksOf(runId), asksToday()]);
  if (!got || "missing" in got || !got.run || got.run.id !== runId) return { ok: false, text: "That run isn't here." };
  if (!had.ok) return { ok: false, text: "Questions need the migration 20270323090000_run_asks.sql applied first." };
  const problem = askProblem({ runAsks: had.asks.length, dayAsks: day });
  if (problem) return { ok: false, text: problem };
  if (!ready.length) return { ok: false, text: "No model is ready. Add a model key on Connections first." };

  // the run's record: the same feed the page shows, made in code from the run's own rows
  const { run, steps } = got;
  const [calls, coordBy] = await Promise.all([
    feedCalls(steps.flatMap((r) => (r.agent_run_id && r.state !== "waiting" ? [r.agent_run_id] : []))).catch(() => ({})),
    coordsOf(steps.map((r) => r.id)).catch(() => new Map()),
  ]);
  const coords = Object.fromEntries(steps.flatMap((r) => (coordBy.has(r.id) ? [[r.key, coordBy.get(r.id)!] as const] : [])));
  const items = feedOf({ run, rows: steps, calls, coords, tz: "UTC" });
  const prompt = askPrompt({ job: got.job.title, steps: run.steps, record: feedText(items), question: q.text, earlier: had.asks });
  // the thinking model (ready[0], docs/thinking-model.md) when it fits the 2¢ cap, else the cheapest of its maker that does
  const inTokens = tokensIn(ASK_SYSTEM + prompt);
  const fits = (id: string) => { const d = modelDef(id); return !!d && maxOutFor(d, inTokens, FEED_TALK_CAPS.usd, FEED_TALK_CAPS.outMax) >= 150; };
  const chosen = capPick(ready[0], ready, MODEL_LIST, fits);
  const cheapest = askModel(ready, MODEL_LIST);
  if (!chosen) return { ok: false, text: `This run is too long to answer within ${Math.round(FEED_TALK_CAPS.usd * 100)}¢ on ${modelDef(cheapest ?? "")?.label ?? "any ready model"}.` };
  const model = chosen.model;
  const m = modelDef(model)!;
  const maxOut = maxOutFor(m, inTokens, FEED_TALK_CAPS.usd, FEED_TALK_CAPS.outMax);

  let text = "";
  let usd = 0;
  const agent = await asker(model);
  const res = await withRun(agent, RUN_ASK_TRIGGER, async () => {
    const out = await modelClient(model).turn({ model, maxOut, effort: "low", tools: [], system: [{ type: "text", text: ASK_SYSTEM }], messages: [{ role: "user", content: [{ type: "text", text: prompt }] }] });
    text = out.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n");
    usd = costUsd(model, out.usage.tokensIn, out.usage.tokensOut, 0, { write: out.usage.cacheWrite, read: out.usage.cacheRead });
    return { status: text ? "ok" : "skipped", summary: text ? `Answered a question about a run of “${got.job.title}”.` : "The model answered with no text.", tokensIn: out.usage.tokensIn, tokensOut: out.usage.tokensOut, costUsd: usd };
  });
  usd = res.costUsd ?? usd;
  if (res.status !== "ok") return { ok: false, text: `The answer didn't come back: ${res.summary.slice(0, 200)}` };
  const read = readAnswer(text, { steps: run.steps.length, running: run.state === "running" });
  if (!read) return { ok: false, text: "The answer came back in a shape OPERATOR can't read. Ask again." };

  const ask: RunAsk = { id: crypto.randomUUID(), q: q.text, ...read, model, usd: Math.round(usd * 10000) / 10000, at: new Date().toISOString(), by: me.email, ...(chosen.fell ? { fell: chosen.fell } : {}) };
  // read again right before the write, so two questions at once both stay
  const now = await runAsksOf(runId);
  const asks = [...now.asks, ask].slice(-FEED_TALK_CAPS.perRun);
  const { error } = await db().from("job_map_runs").update({ asks }).eq("id", runId);
  if (error) return { ok: false, text: error.message };
  await audit(me, "ask_job_run", jobId, { run: runId, usd: ask.usd });
  return { ok: true, text: "Answered.", ask };
}
