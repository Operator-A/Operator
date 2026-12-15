import "server-only";
// Files between job steps (jobs slice 5a, docs/job-maps.md): keeping a picture a step made or a file the owner uploaded,
// reading a run's files with short signed links to show or download them, and deleting files past their 90 days. The rules
// are in core/job-file-rules.ts. Files are kept in the private job-files bucket, under the business's id and the run's,
// named by their own id; a file is data and never picks a recipient, URL, product or category.
import { db } from "@/core/db";
import { orgId } from "@/core/tenancy";
import { FILE_CAPS, JOB_FILES_BUCKET, fileExpires, filePath, type FileKind, type JobFile, type Sniffed } from "@/core/job-file-rules";

export const FILES_MISSING = "Pictures and uploads need the migration 20270306090000_job_files.sql applied first.";
// a clip refused by the old kind or mime check means the job_videos change (jobs slice 5c) isn't applied yet
const missing = (m: string) => (/job_files_(kind|mime)_check/.test(m) ? "videos can't be kept yet: the job_videos change isn't applied." : /job_files|relation .* does not exist|bucket/i.test(m) ? FILES_MISSING : m);
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

const COLS = "id, run_id, step_key, path, name, kind, mime, bytes, made_by, model, cost_usd";
type Row = { id: string; run_id: string; step_key: string; path: string; name: string; kind: FileKind; mime: string; bytes: number; made_by: "you" | "model"; model: string | null; cost_usd: number };
const asFile = (r: Row): JobFile => ({ id: r.id, stepKey: r.step_key, name: r.name, kind: r.kind, type: r.mime, bytes: num(r.bytes), madeBy: r.made_by, model: r.model, costUsd: num(r.cost_usd) });

/** A file with a short signed link to show or download it (FILE_CAPS.linkMinutes), made on the server. */
export interface FileView extends JobFile { url: string | null }

/** Every file of a run, by step key, with signed links: one read and one batch of links. Empty before the migration. */
export async function runFiles(runId: string): Promise<Record<string, FileView[]>> {
  const { data, error } = await db().from("job_files").select(COLS).eq("run_id", runId).order("created_at").limit(FILE_CAPS.perRun * 2);
  if (error || !data?.length) return {};
  const rows = data as Row[];
  const links = await db().storage.from(JOB_FILES_BUCKET).createSignedUrls([...new Set(rows.map((r) => r.path))], FILE_CAPS.linkMinutes * 60);
  const url = new Map((links.data ?? []).map((l) => [l.path ?? "", l.signedUrl ?? null]));
  const out: Record<string, FileView[]> = {};
  for (const r of rows) (out[r.step_key] ??= []).push({ ...asFile(r), url: url.get(r.path) ?? null });
  return out;
}

/** The files some steps of a run handed on (no links), for the next step. */
export async function stepFiles(runId: string, keys: readonly string[]): Promise<(JobFile & { path: string })[]> {
  if (!keys.length) return [];
  const { data, error } = await db().from("job_files").select(COLS).eq("run_id", runId).in("step_key", [...keys]).order("created_at").limit(FILE_CAPS.perRun);
  if (error) return [];
  return (data as Row[]).map((r) => ({ ...asFile(r), path: r.path }));
}

/** One file of a run by id, or null. */
export async function oneFile(runId: string, id: string): Promise<(JobFile & { path: string; expiresAt: string }) | null> {
  const { data } = await db().from("job_files").select(`${COLS}, expires_at`).eq("run_id", runId).eq("id", id).maybeSingle();
  return data ? { ...asFile(data as Row), path: (data as Row).path, expiresAt: String((data as { expires_at: string }).expires_at) } : null;
}

/** How many files a run holds, to keep it under FILE_CAPS.perRun. */
export async function filesInRun(runId: string): Promise<number | string> {
  const { count, error } = await db().from("job_files").select("id", { head: true, count: "exact" }).eq("run_id", runId);
  return error ? missing(error.message) : count ?? 0;
}

/** A short signed link to one kept file (a large picture handed to Runway, jobs slice 5c); null when it can't be made. */
export async function fileLink(path: string, seconds: number): Promise<string | null> {
  const { data, error } = await db().storage.from(JOB_FILES_BUCKET).createSignedUrl(path, Math.min(seconds, FILE_CAPS.linkMinutes * 60));
  return error || !data?.signedUrl ? null : data.signedUrl;
}

/** The bytes of a kept file (an earlier picture a picture model looks at). */
export async function fileBytes(path: string): Promise<Uint8Array | null> {
  const { data, error } = await db().storage.from(JOB_FILES_BUCKET).download(path);
  return error || !data ? null : new Uint8Array(await data.arrayBuffer());
}

/** Keeps bytes code already checked (a picture a model made) under a new id; returns the file or why not. */
export async function keepFile(runId: string, stepKey: string, bytes: Uint8Array, kind: Sniffed, meta: { name: string; madeBy: "you" | "model"; model?: string | null; costUsd?: number }): Promise<JobFile | string> {
  const id = crypto.randomUUID();
  const path = filePath(await orgId(), runId, id, kind.ext);
  const up = await db().storage.from(JOB_FILES_BUCKET).upload(path, bytes, { contentType: kind.type, upsert: false });
  if (up.error) return missing(up.error.message);
  const row = { id, run_id: runId, step_key: stepKey, path, name: meta.name, kind: kind.kind, mime: kind.type, bytes: bytes.length, made_by: meta.madeBy, model: meta.model ?? null, cost_usd: meta.costUsd ?? 0, expires_at: fileExpires(Date.now()) };
  const { error } = await db().from("job_files").insert(row);
  if (error) { await db().storage.from(JOB_FILES_BUCKET).remove([path]).catch(() => undefined); return missing(error.message); }
  return asFile(row as Row);
}

/** A place for one upload: the path code picked (the business, the run, a new id) and a one-time signed link to send it to. */
export async function uploadSlot(runId: string, ext: string): Promise<{ id: string; url: string } | string> {
  const id = crypto.randomUUID();
  const { data, error } = await db().storage.from(JOB_FILES_BUCKET).createSignedUploadUrl(filePath(await orgId(), runId, id, ext));
  if (error || !data) return missing(error?.message ?? "No upload link.");
  return { id, url: data.signedUrl };
}

/** Takes an upload in after it arrived: its bytes are read again and checked (kind, size) before a row is kept. */
export async function takeUpload(runId: string, stepKey: string, id: string, ext: string, name: string, check: (b: Uint8Array) => Sniffed | string): Promise<JobFile | string> {
  const path = filePath(await orgId(), runId, id, ext);
  const bytes = await fileBytes(path);
  if (!bytes) return "The file didn't arrive. Try the upload again.";
  const kind = check(bytes);
  if (typeof kind === "string") { await db().storage.from(JOB_FILES_BUCKET).remove([path]).catch(() => undefined); return kind; }
  const row = { id, run_id: runId, step_key: stepKey, path, name, kind: kind.kind, mime: kind.type, bytes: bytes.length, made_by: "you" as const, model: null, cost_usd: 0, expires_at: fileExpires(Date.now()) };
  const { error } = await db().from("job_files").insert(row);
  if (error) return missing(error.message);
  return asFile(row as Row);
}

/** The owner's pick of an earlier step's picture: the same kept file, handed on by the picking step (a second row). */
export async function pickFile(runId: string, stepKey: string, f: JobFile & { path: string; expiresAt: string }): Promise<JobFile | string> {
  const row = { run_id: runId, step_key: stepKey, path: f.path, name: f.name, kind: f.kind, mime: f.type, bytes: f.bytes, made_by: "you" as const, model: null, cost_usd: 0, expires_at: f.expiresAt };
  const { data, error } = await db().from("job_files").insert(row).select("id").single();
  if (error || !data) return missing(error?.message ?? "Not saved.");
  return asFile({ ...row, id: data.id as string } as Row);
}

/** Deletes files past their 90 days, files first (the scheduler, every 15 minutes). Returns how many rows went. */
export async function pruneJobFiles(now = Date.now(), limit = 200): Promise<number> {
  const { data, error } = await db().from("job_files").select("id, path").lte("expires_at", new Date(now).toISOString()).limit(limit);
  if (error || !data?.length) return 0; // before the migration there is nothing to prune
  const rows = data as { id: string; path: string }[];
  // a picked picture shares its kept file with the step that made it: the file goes once no row still names it
  const paths = [...new Set(rows.map((r) => r.path))];
  const { data: still } = await db().from("job_files").select("path").in("path", paths).gt("expires_at", new Date(now).toISOString());
  const keep = new Set((still ?? []).map((r) => r.path as string));
  const gone = paths.filter((p) => !keep.has(p));
  if (gone.length) { const { error: rm } = await db().storage.from(JOB_FILES_BUCKET).remove(gone); if (rm) throw new Error(rm.message); }
  const { error: del } = await db().from("job_files").delete().in("id", rows.map((r) => r.id));
  if (del) throw new Error(del.message);
  return rows.length;
}

// ---- The job desk's files (picture references slice 2): the same private bucket, under <org>/desk/<job>/, kept until the
// owner takes them off. Paths come only from core/job-desk.ts (deskPath, code's own); these only touch the bucket.

/** Short signed links to show or download kept files, by path (FILE_CAPS.linkMinutes). */
export async function fileLinks(paths: readonly string[]): Promise<Map<string, string | null>> {
  if (!paths.length) return new Map();
  const links = await db().storage.from(JOB_FILES_BUCKET).createSignedUrls([...new Set(paths)], FILE_CAPS.linkMinutes * 60);
  return new Map((links.data ?? []).map((l) => [l.path ?? "", l.signedUrl ?? null]));
}

/** A one-time signed link to send one upload to, at a path code picked. */
export async function uploadSlotAt(path: string): Promise<string | null> {
  const { data, error } = await db().storage.from(JOB_FILES_BUCKET).createSignedUploadUrl(path);
  return error || !data ? null : data.signedUrl;
}

/** Copies a kept file to a new path (a run's file put on a desk), so the run's 90-day clean-up never removes the copy. */
export async function copyFile(from: string, to: string): Promise<string | null> {
  const { error } = await db().storage.from(JOB_FILES_BUCKET).copy(from, to);
  return error ? error.message : null;
}

/** Keeps bytes code wrote (a step's words as a Markdown file) at a path code picked. */
export async function putFile(path: string, bytes: Uint8Array, type: string): Promise<string | null> {
  const { error } = await db().storage.from(JOB_FILES_BUCKET).upload(path, bytes, { contentType: type, upsert: false });
  return error ? error.message : null;
}

/** Removes kept files by path (a desk file taken off, or an upload that failed its check). */
export async function removeFiles(paths: readonly string[]): Promise<void> {
  if (paths.length) await db().storage.from(JOB_FILES_BUCKET).remove([...paths]).catch(() => undefined);
}
