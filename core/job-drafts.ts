import "server-only";
// Drafting a job (docs/job-maps.md, jobs slice 4b, decided 2026-12-13; talked out since 2026-12-14). The owner talks the job
// through with OPERATOR on New job (core/job-chat.ts), each reply handing back the whole draft map; or a member's Claude
// sends a draft through draft_job (no model call here).
// Either way the draft is cleaned in code (core/job-draft-rules.ts cleanDraft: only catalog tools, read tools the business
// has, actions any agent may be given and are connected, no doers, starts by hand) and kept in job_drafts as data. It
// never runs, never grants a tool and never starts anything: it opens in the editor, and only the owner's Save map makes
// it a job, read again through readMap like any map.
//
// Each reply in that talk is a run of one hidden agent per business, the Job drafter (agents row, id jd_…, shown = false),
// through withRun (core/job-chat.ts), so it is logged, kept to its daily budget and stopped by the plan like any run.
import { db } from "@/core/db";
import { audit } from "@/core/audit";
import { jobCatalog } from "@/core/jobmaps";
import type { JobMap } from "@/core/jobmap-rules";
import { JOB_CHAT_CAPS } from "@/core/job-chat-rules";
import { DRAFTER_NAME, DRAFTER_PREFIX, JOB_DRAFT_CAPS, cleanDraft, wantedAfter, type DraftSource, type Wanted } from "@/core/job-draft-rules";

const MISSING = "Drafting jobs needs the migration 20270305090000_job_drafts.sql applied first.";
export const missing = (m: string) => (/job_drafts|relation .* does not exist/i.test(m) ? MISSING : m);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface DraftRow { id: string; source: DraftSource; words: string; map: JobMap; left: string[]; created_at: string; jobId?: string | null; savedAt?: string | null; updatedAt?: string | null }

/** The business's Job drafter, made the first time it is needed. It holds no tools and no actions. */
export async function drafter(model: string): Promise<string> {
  const { data } = await db().from("agents").select("id").like("id", `${DRAFTER_PREFIX}%`).limit(1);
  const had = (data ?? [])[0]?.id as string | undefined;
  if (had) { await db().from("agents").update({ model, daily_budget_usd: JOB_CHAT_CAPS.perDay * JOB_CHAT_CAPS.usd }).eq("id", had); return had; }
  const id = `${DRAFTER_PREFIX}${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const a = await db().from("agents").insert({ id, name: DRAFTER_NAME, model, enabled: true, daily_budget_usd: JOB_CHAT_CAPS.perDay * JOB_CHAT_CAPS.usd, shown: false });
  if (a.error) throw new Error(a.error.message);
  return id;
}

/**
 * Keeps what a draft wants that OPERATOR has no tool for (docs/problems.md) in step with the map a reply handed back. Best
 * effort: before the job_drafts.wanted migration, or on any error, nothing is kept and the draft is unchanged.
 */
export async function keepWanted(id: string, add: readonly Wanted[], steps: readonly { key: string; title: string }[]): Promise<void> {
  const had = await db().from("job_drafts").select("wanted").eq("id", id).maybeSingle();
  if (had.error) return;
  const was = (had.data as { wanted?: unknown } | null)?.wanted;
  if (!add.length && !(Array.isArray(was) && was.length)) return;
  await db().from("job_drafts").update({ wanted: wantedAfter(was, add, steps) }).eq("id", id).then(() => undefined, () => undefined);
}

async function keep(source: DraftSource, words: string, map: JobMap, left: string[], by: string, wanted: readonly Wanted[] = []): Promise<{ ok: true; id: string } | { ok: false; text: string }> {
  const row = { source, words, map, left_out: left, made_by: by };
  const withWanted: Record<string, unknown> = wanted.length ? { ...row, wanted: [...wanted] } : row;
  let { data, error } = await db().from("job_drafts").insert(withWanted).select("id").single();
  // before the wanted migration the draft is kept without it
  if (error && wanted.length && /wanted/.test(error.message)) ({ data, error } = await db().from("job_drafts").insert(row).select("id").single());
  if (error || !data) return { ok: false, text: missing(error?.message ?? "The draft wasn’t saved.") };
  await audit({ email: by }, "job_draft", data.id as string, { source, title: map.title, steps: map.steps.length, left: left.length });
  return { ok: true, id: data.id as string };
}

/** A draft a member's Claude sent through draft_job: no model call here, cleaned the same way. The caller checks the owner. */
export async function draftFromClaude(raw: unknown, fallbackModel: string, by: string): Promise<{ ok: true; id: string; left: string[]; problems: string[] } | { ok: false; text: string }> {
  const { map, left, problems, wanted } = cleanDraft(raw, jobCatalog(), null, fallbackModel);
  if (!map.steps.length) return { ok: false, text: "The draft has no steps OPERATOR can use." };
  const res = await keep("claude", "", map, left, by, wanted);
  return res.ok ? { ...res, left, problems } : res;
}

/** One draft, while it is offered (JOB_DRAFT_CAPS.days). */
export async function loadDraft(id: string): Promise<DraftRow | null> {
  if (!UUID.test(id)) return null;
  const since = new Date(Date.now() - JOB_DRAFT_CAPS.days * 86_400_000).toISOString();
  // a chat is offered while it changed in the last JOB_DRAFT_CAPS.days, or for as long as it belongs to a saved job
  // (decided 2026-12-14); before that migration is applied, the old window on when it was made
  let res = await db().from("job_drafts").select("id, source, words, map, left_out, created_at, job_id, saved_at, updated_at").eq("id", id).or(`updated_at.gte.${since},job_id.not.is.null`).maybeSingle();
  if (res.error && /job_id|saved_at|updated_at/.test(res.error.message)) res = await db().from("job_drafts").select("id, source, words, map, left_out, created_at").eq("id", id).gte("created_at", since).maybeSingle();
  const data = res.data as Record<string, unknown> | null;
  if (res.error || !data) return null;
  return { id: data.id as string, source: data.source === "claude" ? "claude" : "words", words: String(data.words ?? ""), map: data.map as JobMap, left: (data.left_out as string[]) ?? [], created_at: String(data.created_at),
    jobId: (data.job_id as string | null) ?? null, savedAt: (data.saved_at as string | null) ?? null, updatedAt: (data.updated_at as string | null) ?? null };
}
