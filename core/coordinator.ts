import "server-only";
// The job coordinator's one look (docs/job-maps.md, jobs unblock slice 3, decided 2026-12-17): one model turn with no tools,
// run as the stuck step's own hidden doer through withRun (trigger "coordinator", inside its daily budget), on the job's
// picked model, else the business's thinking model when it fits (docs/thinking-model.md), else the cheapest of the step's own
// provider, priced before and after in code inside COORD_CAPS.turnUsd and
// the job's budget left. It returns one move, read in code (core/coordinator-rules.ts); runJobStep carries it out.
import { db } from "@/core/db";
import { withRun } from "@/core/runs";
import { modelClient } from "@/integrations/llm";
import { thinkingNow } from "@/core/thinking";
import { MODEL_LIST, modelDef } from "@/integrations/models";
import { costUsd } from "@/integrations/anthropic";
import { maxOutFor, tokensIn } from "@/core/revise-rules";
import { COORD_CAPS, COORD_SYSTEM, coordModel, coordPrompt, lookWords, mayLook, readCoord, readCoordSetting, readMove, type CoordCase, type CoordLook, type LookCall, type Move, type StepCoord } from "@/core/coordinator-rules";

export const COORD_TRIGGER = "coordinator";

/** The job's coordinator setting, read from the saved map; before the migration it is the start value. */
export async function coordSettingOf(jobId: string) {
  const { data, error } = await db().from("job_maps").select("coordinator").eq("id", jobId).maybeSingle();
  return { ok: !error, setting: readCoordSetting(error ? null : data?.coordinator, new Set(MODEL_LIST.map((m) => m.id))) };
}

/** A step's coord record and the run's looks so far; `ok` is false before the migration (then no look runs). */
async function looksSoFar(runId: string, stepId: string): Promise<{ ok: boolean; mine: StepCoord | null; run: number }> {
  const { data, error } = await db().from("job_map_steps").select("id, coord").eq("run_id", runId);
  if (error) return { ok: false, mine: null, run: 0 };
  let run = 0;
  let mine: StepCoord | null = null;
  for (const r of data ?? []) {
    const c = readCoord(r.coord);
    run += c?.looks.length ?? 0;
    if (r.id === stepId) mine = c;
  }
  return { ok: true, mine, run };
}

/** Looks the business had today (UTC day), counted from the run log. */
async function looksToday(): Promise<number> {
  const since = new Date(); since.setUTCHours(0, 0, 0, 0);
  const { count } = await db().from("agent_runs").select("id", { count: "exact", head: true }).eq("trigger", COORD_TRIGGER).gte("started_at", since.toISOString());
  return count ?? 0;
}

export interface LookIn {
  jobId: string; job: string; runId: string; stepId: string; doer: string; stepModel: string; cap: number;
  step: { title: string; instructions: string; kind: string }; n: number; of: number;
  case: CoordCase; said: string; calls: readonly LookCall[]; refused: readonly { title: string; why: string }[];
  canAsk: boolean; canGaps: boolean;
}

/**
 * One look at a stuck step, or null when none may run (switched off, out of looks, no room in the budget, before the
 * migration, or the turn failed): the step then goes on as it would without a coordinator. The look is saved on the
 * step's coord record before the move is carried out.
 */
export async function lookAt(p: LookIn): Promise<{ move: Move; coord: StepCoord; usd: number } | null> {
  const [{ ok, setting }, so, day] = await Promise.all([coordSettingOf(p.jobId), looksSoFar(p.runId, p.stepId), looksToday()]);
  if (!ok || !so.ok) return null;
  if (!mayLook({ setting, stepLooks: so.mine?.looks.length ?? 0, runLooks: so.run, dayLooks: day })) return null;
  const prompt = coordPrompt({ job: p.job, step: p.step, n: p.n, of: p.of, case: p.case, said: p.said, calls: p.calls, refused: p.refused, earlier: so.mine?.looks ?? [], canAsk: p.canAsk, canGaps: p.canGaps });
  const budget = Math.min(COORD_CAPS.turnUsd, p.cap);
  const inTokens = tokensIn(COORD_SYSTEM + prompt);
  const fits = (id: string) => { const d = modelDef(id); return !!d && maxOutFor(d, inTokens, budget, COORD_CAPS.maxOut) >= 150; };
  // the job's own pick, else the business's thinking model when it fits the look's cap (docs/thinking-model.md), else the
  // cheapest model of the step's maker
  const thinking = setting.model ? null : await thinkingNow().then((t) => t.model).catch(() => null);
  const model = !setting.model && thinking && fits(thinking) ? thinking : coordModel(setting, p.stepModel, MODEL_LIST);
  const m = modelDef(model);
  if (!m) return null;
  const maxOut = maxOutFor(m, inTokens, budget, COORD_CAPS.maxOut);
  if (maxOut < 150) return null;
  let text = "";
  let usd = 0;
  try {
    const res = await withRun(p.doer, COORD_TRIGGER, async () => {
      const got = await modelClient(model).turn({ model, maxOut, effort: "low", tools: [], system: [{ type: "text", text: COORD_SYSTEM }], messages: [{ role: "user", content: [{ type: "text", text: prompt }] }] });
      text = got.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n");
      usd = costUsd(model, got.usage.tokensIn, got.usage.tokensOut, 0, { write: got.usage.cacheWrite, read: got.usage.cacheRead });
      return { status: text ? "ok" : "skipped", summary: text ? `Coordinator looked at “${p.step.title}”.` : "The coordinator answered with no text.", tokensIn: got.usage.tokensIn, tokensOut: got.usage.tokensOut, costUsd: usd };
    });
    usd = res.costUsd ?? usd;
    if (res.status !== "ok" || !text) return null;
  } catch {
    return null;
  }
  const move = readMove(text, { case: p.case, canAsk: p.canAsk, canGaps: p.canGaps });
  const look: CoordLook = { at: new Date().toISOString(), case: p.case, move: move.move, words: lookWords(move), model, usd };
  const coord: StepCoord = { looks: [...(so.mine?.looks ?? []), look].slice(-COORD_CAPS.perRun), ...(move.move === "change" ? { suggest: { directions: move.directions, why: move.why } } : so.mine?.suggest ? { suggest: so.mine.suggest } : {}) };
  const { error } = await db().from("job_map_steps").update({ coord }).eq("id", p.stepId);
  if (error) return null;
  return { move, coord, usd };
}

/** Suggested directions waiting on the owner, per step key, from the job's last runs (shown on Edit map with Use this). */
export async function suggestedDirections(jobId: string): Promise<Record<string, { directions: string; why: string }>> {
  const runs = await db().from("job_map_runs").select("id").eq("job_id", jobId).order("started_at", { ascending: false }).limit(10);
  const ids = (runs.data ?? []).map((r) => r.id as string);
  if (!ids.length) return {};
  const { data, error } = await db().from("job_map_steps").select("key, coord").in("run_id", ids).not("coord", "is", null).limit(50);
  if (error) return {};
  const out: Record<string, { directions: string; why: string }> = {};
  for (const r of data ?? []) {
    const s = readCoord(r.coord)?.suggest;
    if (s && !out[r.key as string]) out[r.key as string] = s;
  }
  return out;
}

/** The coord records of the given step rows, for the job page (empty before the migration). */
export async function coordsOf(ids: readonly string[]): Promise<Map<string, StepCoord>> {
  const by = new Map<string, StepCoord>();
  if (!ids.length) return by;
  const { data, error } = await db().from("job_map_steps").select("id, coord").in("id", [...ids].slice(0, 500)).not("coord", "is", null);
  if (error) return by;
  for (const r of data ?? []) { const c = readCoord(r.coord); if (c?.looks.length) by.set(r.id as string, c); }
  return by;
}
