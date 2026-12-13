import "server-only";
// Drafting a job (docs/job-maps.md, jobs slice 4b, decided 2026-12-13). The owner describes a chore in their own words and
// one model call turns it into a draft map; or a member's Claude sends a draft through draft_job (no model call here).
// Either way the draft is cleaned in code (core/job-draft-rules.ts cleanDraft: only catalog tools, read tools the business
// has, actions any agent may be given and are connected, no doers, starts by hand) and kept in job_drafts as data. It
// never runs, never grants a tool and never starts anything: it opens in the editor, and only the owner's Save map makes
// it a job, read again through readMap like any map.
//
// The drafting call is a run of one hidden agent per business, the Job drafter (agents row, id jd_…, shown = false), through
// withRun (trigger "job_draft"), so it is logged, kept to its daily budget and stopped by the plan like any run: one turn,
// no tools, at most JOB_DRAFT_CAPS.usd, and at most JOB_DRAFT_CAPS.perDay a day.
import { db } from "@/core/db";
import { withRun } from "@/core/runs";
import { audit } from "@/core/audit";
import { jobCatalog } from "@/core/jobmaps";
import { maxOutFor, tokensIn } from "@/core/revise-rules";
import { costUsd } from "@/integrations/anthropic";
import { modelClient } from "@/integrations/llm";
import { modelDef } from "@/integrations/models";
import type { JobMap } from "@/core/jobmap-rules";
import { DRAFTER_NAME, DRAFTER_PREFIX, DRAFT_TRIGGER, JOB_DRAFT_CAPS, cleanDraft, drafterPrompt, parseDraftText, readWords, type DraftSource, type DraftTool } from "@/core/job-draft-rules";

const MISSING = "Drafting jobs needs the migration 20270305090000_job_drafts.sql applied first.";
const missing = (m: string) => (/job_drafts|relation .* does not exist/i.test(m) ? MISSING : m);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface DraftRow { id: string; source: DraftSource; words: string; map: JobMap; left: string[]; created_at: string }

/** The business's Job drafter, made the first time it is needed. It holds no tools and no actions. */
async function drafter(model: string): Promise<string> {
  const { data } = await db().from("agents").select("id").like("id", `${DRAFTER_PREFIX}%`).limit(1);
  const had = (data ?? [])[0]?.id as string | undefined;
  if (had) { await db().from("agents").update({ model }).eq("id", had); return had; }
  const id = `${DRAFTER_PREFIX}${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const a = await db().from("agents").insert({ id, name: DRAFTER_NAME, model, enabled: true, daily_budget_usd: JOB_DRAFT_CAPS.perDay * JOB_DRAFT_CAPS.usd, shown: false });
  if (a.error) throw new Error(a.error.message);
  return id;
}

async function draftsToday(agentId: string): Promise<number> {
  const since = new Date(); since.setUTCHours(0, 0, 0, 0);
  const { count } = await db().from("agent_runs").select("id", { count: "exact", head: true }).eq("agent_id", agentId).eq("trigger", DRAFT_TRIGGER).gte("started_at", since.toISOString());
  return count ?? 0;
}

async function keep(source: DraftSource, words: string, map: JobMap, left: string[], by: string): Promise<{ ok: true; id: string } | { ok: false; text: string }> {
  const { data, error } = await db().from("job_drafts").insert({ source, words, map, left_out: left, made_by: by }).select("id").single();
  if (error || !data) return { ok: false, text: missing(error?.message ?? "The draft wasn’t saved.") };
  await audit({ email: by }, "job.draft", data.id as string, { source, title: map.title, steps: map.steps.length, left: left.length });
  return { ok: true, id: data.id as string };
}

/**
 * Drafts a job from the owner's words: one run of the Job drafter, one model turn with no tools, then cleaned in code
 * against the tools this business has connected (`avail`). The caller checks the owner first.
 */
export async function draftFromWords(p: { words: unknown; tools: readonly DraftTool[]; models: readonly string[]; avail: ReadonlySet<string>; by: string }): Promise<{ ok: true; id: string } | { ok: false; text: string }> {
  const words = readWords(p.words);
  if (words.length < 12) return { ok: false, text: "Say a little more about the chore: what starts it, what you do, and what it ends with." };
  const model = p.models[0];
  const m = model ? modelDef(model) : null;
  if (!model || !m) return { ok: false, text: "No model is ready. Add a model key on Connections first." };
  const ready = await db().from("job_drafts").select("id", { head: true, count: "exact" }).limit(1);
  if (ready.error) return { ok: false, text: missing(ready.error.message) };
  const id = await drafter(model);
  if ((await draftsToday(id)) >= JOB_DRAFT_CAPS.perDay) return { ok: false, text: `That’s ${JOB_DRAFT_CAPS.perDay} drafts today, the most a day. Start from a blank job, or try again tomorrow.` };
  let text: string | null = null;
  const run = await withRun(id, DRAFT_TRIGGER, async () => {
    const prompt = drafterPrompt(words, p.tools, p.models);
    const system = "You draft job maps for a small business's operations tool. Answer with only the JSON asked for.";
    const maxOut = maxOutFor(m, tokensIn(system + prompt), JOB_DRAFT_CAPS.usd, 4000);
    if (maxOut < 400) return { status: "skipped", summary: `The draft would pass the $${JOB_DRAFT_CAPS.usd.toFixed(2)} cap on ${m.label}.` };
    const res = await modelClient(model).turn({ model, maxOut, effort: "low", tools: [], system: [{ type: "text", text: system }], messages: [{ role: "user", content: [{ type: "text", text: prompt }] }] });
    text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim() || null;
    const cost = costUsd(model, res.usage.tokensIn, res.usage.tokensOut, 0, { write: res.usage.cacheWrite, read: res.usage.cacheRead });
    return { status: text ? "ok" : "skipped", summary: text ? "Drafted a job from the owner’s words." : "The model answered with no text.", tokensIn: res.usage.tokensIn, tokensOut: res.usage.tokensOut, costUsd: cost };
  });
  if (run.status !== "ok" || !text) return { ok: false, text: `The draft didn’t come back: ${run.summary.slice(0, 200)}` };
  const raw = parseDraftText(text);
  if (!raw) return { ok: false, text: "The draft came back in a shape OPERATOR can’t read. Try again, or start from a blank job." };
  const { map, left } = cleanDraft(raw, jobCatalog(), p.avail, model);
  if (!map.steps.length) return { ok: false, text: "The draft had no steps OPERATOR can use. Try saying it another way, or start from a blank job." };
  return keep("words", words, map, left, p.by);
}

/** A draft a member's Claude sent through draft_job: no model call here, cleaned the same way. The caller checks the owner. */
export async function draftFromClaude(raw: unknown, fallbackModel: string, by: string): Promise<{ ok: true; id: string; left: string[]; problems: string[] } | { ok: false; text: string }> {
  const { map, left, problems } = cleanDraft(raw, jobCatalog(), null, fallbackModel);
  if (!map.steps.length) return { ok: false, text: "The draft has no steps OPERATOR can use." };
  const res = await keep("claude", "", map, left, by);
  return res.ok ? { ...res, left, problems } : res;
}

/** One draft, while it is offered (JOB_DRAFT_CAPS.days). */
export async function loadDraft(id: string): Promise<DraftRow | null> {
  if (!UUID.test(id)) return null;
  const since = new Date(Date.now() - JOB_DRAFT_CAPS.days * 86_400_000).toISOString();
  const { data, error } = await db().from("job_drafts").select("id, source, words, map, left_out, created_at").eq("id", id).gte("created_at", since).maybeSingle();
  if (error || !data) return null;
  return { id: data.id as string, source: data.source === "claude" ? "claude" : "words", words: String(data.words ?? ""), map: data.map as JobMap, left: (data.left_out as string[]) ?? [], created_at: String(data.created_at) };
}
