import "server-only";
// Start a job from another app (docs/live-events.md, job starts slice 2, decided 2026-12-19): a job's start token. The
// rules are in core/start-link-rules.ts. One row per job in job_start_tokens; only the token's SHA-256 hash is kept, never
// the token, which the owner sees once when it is made. A new token replaces the hash and keeps the address; turning From
// another app off and saving forgets the row. Checked with a constant-time compare before the request's body is read.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { db } from "@/core/db";
import { isUuid } from "@/core/job-rules";
import { START_ID, TOKEN, TOKEN_PREFIX } from "@/core/start-link-rules";

const NEEDS = "Making a token needs the migration 20270321090000_job_start_tokens.sql applied first.";
const b64 = (n: number) => randomBytes(n).toString("base64url");
const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

export interface LinkInfo { startId: string; madeAt: string; lastUsed: string | null }

/** The job's start address id and when its token was made and last used; null when it has none (or no table yet). */
export async function linkFor(jobId: string): Promise<LinkInfo | null> {
  if (!isUuid(jobId)) return null;
  const { data, error } = await db().from("job_start_tokens").select("start_id, made_at, last_used_at").eq("job_id", jobId).maybeSingle();
  if (error || !data) return null;
  return { startId: data.start_id as string, madeAt: data.made_at as string, lastUsed: (data.last_used_at as string | null) ?? null };
}

/** Makes a new token for the job (owner; the caller checks the role). Keeps the address if there was one. The token is returned once. */
export async function makeToken(jobId: string, by: string): Promise<{ ok: true; token: string; startId: string } | { ok: false; text: string }> {
  if (!isUuid(jobId)) return { ok: false, text: "That job isn't here." };
  const token = `${TOKEN_PREFIX}${b64(24)}`;
  if (!TOKEN.test(token)) return { ok: false, text: "Try again." };
  const had = await linkFor(jobId);
  const startId = had?.startId ?? `st_${b64(12)}`;
  if (!START_ID.test(startId)) return { ok: false, text: "Try again." };
  const { error } = await db().from("job_start_tokens").upsert({ job_id: jobId, start_id: startId, token_hash: hashOf(token), made_by: by.slice(0, 200), made_at: new Date().toISOString(), last_used_at: null }, { onConflict: "job_id" });
  if (error) return { ok: false, text: /job_start_tokens/.test(error.message) ? NEEDS : error.message };
  return { ok: true, token, startId };
}

/** Whether this token is the job's, at this address. Constant-time on the hashes; marks it used when it is. */
export async function checkToken(jobId: string, startId: string, token: string): Promise<boolean> {
  if (!isUuid(jobId) || !START_ID.test(startId) || !TOKEN.test(token)) return false;
  const { data, error } = await db().from("job_start_tokens").select("id, start_id, token_hash").eq("job_id", jobId).maybeSingle();
  if (error || !data) return false;
  const want = Buffer.from(data.token_hash as string, "hex"), got = Buffer.from(hashOf(token), "hex");
  const ok = want.length === got.length && timingSafeEqual(want, got) && data.start_id === startId;
  if (ok) await db().from("job_start_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
  return ok;
}

/** Forgets the job's token and address (From another app turned off and saved). */
export async function forgetToken(jobId: string): Promise<void> {
  if (!isUuid(jobId)) return;
  await db().from("job_start_tokens").delete().eq("job_id", jobId);
}

/** The log id of a request: the caller's Idempotency-Key for this job (so its retry is a duplicate), or a new random one. */
export function requestId(jobId: string, key: string | null): string {
  return key ? `k_${createHash("sha256").update(`${jobId}|${key}`).digest("hex").slice(0, 40)}` : `r_${b64(18)}`;
}
