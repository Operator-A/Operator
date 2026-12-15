import "server-only";
// The job desk (picture references slice 2, decided 2026-12-15): reference material the owner keeps for one job across runs.
// Reading a job's desk with short signed links, the owner's uploads (the path is code's, the kind told again from the bytes),
// putting a run's file or a step's words on the desk (a copy, kept until taken off), taking a file off, and the desk files a
// picture or video step looks at. The rules are in core/job-desk-rules.ts; the bucket is reached only through core/job-files.ts.
// A desk file is data: it never picks a recipient, URL, product or category, and the gateway and integrations never read it.
import { db } from "@/core/db";
import { orgId } from "@/core/tenancy";
import { fileBytes, fileLinks, copyFile, putFile, removeFiles, uploadSlotAt } from "@/core/job-files";
import { fileName } from "@/core/job-file-rules";
import { DESK_CAPS, deskExt, deskPath, deskRoom, deskSniff, deskUploadProblem, wordsFile, type DeskFile, type DeskKind } from "@/core/job-desk-rules";

export const DESK_MISSING = "The job desk needs the migration 20270312090000_job_desk_files.sql applied first.";
const missing = (m: string) => (/job_desk_files|relation .* does not exist/i.test(m) ? DESK_MISSING : m);

const COLS = "id, job_id, path, name, kind, mime, bytes, made_by, from_run, from_file, step_key, created_at";
type Row = { id: string; job_id: string; path: string; name: string; kind: DeskKind; mime: string; bytes: number; made_by: "you" | "model"; from_run: string | null; from_file: string | null; step_key: string | null; created_at: string };
const asDesk = (r: Row): DeskFile => ({ id: r.id, name: r.name, kind: r.kind, type: r.mime, bytes: Number(r.bytes) || 0, madeBy: r.made_by, fromRun: r.from_run, fromFile: r.from_file, stepKey: r.step_key, createdAt: r.created_at });

/** A desk file with a short signed link to show or download it, made on the server. */
export interface DeskView extends DeskFile { url: string | null }

/** A job's desk, oldest first, with signed links: one read and one batch of links. `missing` before the migration. */
export async function deskOf(jobId: string): Promise<{ files: DeskView[] } | { missing: string }> {
  const { data, error } = await db().from("job_desk_files").select(COLS).eq("job_id", jobId).order("created_at").limit(DESK_CAPS.perJob);
  if (error) return { missing: missing(error.message) };
  const rows = (data ?? []) as Row[];
  const url = await fileLinks(rows.map((r) => r.path));
  return { files: rows.map((r) => ({ ...asDesk(r), url: url.get(r.path) ?? null })) };
}

/** Each desk file's kind by id for one job, for preflight; null before the migration (no check). */
export async function deskKinds(jobId: string): Promise<Map<string, string> | null> {
  const { data, error } = await db().from("job_desk_files").select("id, kind").eq("job_id", jobId).limit(DESK_CAPS.perJob);
  if (error) return null;
  return new Map((data ?? []).map((r) => [r.id as string, r.kind as string]));
}

/** Some of one job's desk files by id, in the order asked, with their paths (for the step that looks at them). */
export async function deskFilesById(jobId: string, ids: readonly string[]): Promise<(DeskFile & { path: string })[]> {
  if (!ids.length) return [];
  const { data, error } = await db().from("job_desk_files").select(COLS).eq("job_id", jobId).in("id", [...ids]);
  if (error || !data) return [];
  const by = new Map((data as Row[]).map((r) => [r.id, { ...asDesk(r), path: r.path }]));
  return ids.flatMap((id) => (by.has(id) ? [by.get(id)!] : []));
}

/** The bytes of a desk file (a picture a picture model looks at). */
export const deskBytes = (path: string) => fileBytes(path);

/** Why one more file can't go on this job's desk, or null. */
async function room(jobId: string): Promise<string | null> {
  const [j, o] = await Promise.all([
    db().from("job_desk_files").select("id", { head: true, count: "exact" }).eq("job_id", jobId),
    db().from("job_desk_files").select("id", { head: true, count: "exact" }),
  ]);
  if (j.error || o.error) return missing((j.error ?? o.error)!.message);
  return deskRoom(j.count ?? 0, o.count ?? 0);
}

/** The job, when it is this business's (a desk only goes on a real job). */
async function jobHere(jobId: string): Promise<boolean> {
  const { data } = await db().from("job_maps").select("id").eq("id", jobId).maybeSingle();
  return !!data;
}

/** Where to send an upload for the desk: checked first (size, type, room), at a path code picks; checked again on arrival. */
export async function deskUploadSlot(jobId: string, size: unknown, type: unknown, name: unknown): Promise<{ ok: true; id: string; ext: string; url: string } | { ok: false; text: string }> {
  const bad = deskUploadProblem(size, type, name);
  if (bad) return { ok: false, text: bad };
  if (!(await jobHere(jobId))) return { ok: false, text: "That job isn't here." };
  const full = await room(jobId);
  if (full) return { ok: false, text: full };
  const id = crypto.randomUUID();
  const ext = deskExt(String(type ?? ""), String(name ?? ""));
  const url = await uploadSlotAt(deskPath(await orgId(), jobId, id, ext));
  return url ? { ok: true, id, ext, url } : { ok: false, text: "No upload link. Try again." };
}

/** Takes a desk upload in after it arrived: its bytes are read and checked again before a row is kept; a bad one is deleted. */
export async function takeDeskUpload(jobId: string, id: string, ext: string, rawName: unknown): Promise<{ ok: true; file: DeskFile } | { ok: false; text: string }> {
  if (!/^[a-z0-9]{2,5}$/.test(ext)) return { ok: false, text: "That file can't go on the desk." };
  const path = deskPath(await orgId(), jobId, id, ext);
  const bytes = await fileBytes(path);
  if (!bytes) return { ok: false, text: "The file didn't arrive. Try the upload again." };
  const name = fileName(rawName, ext);
  const kind = deskSniff(bytes, name);
  const why = !kind ? "That isn't a picture, PDF or text file." : bytes.length > DESK_CAPS.bytes ? `That file is over ${DESK_CAPS.bytes / 1024 / 1024} MB.` : kind.ext !== ext && !(kind.kind === "text" && ext === "txt") ? "That file isn't what its name says." : await room(jobId);
  if (why || !kind) { await removeFiles([path]); return { ok: false, text: why ?? "That file can't go on the desk." }; }
  const row = { id, job_id: jobId, path, name, kind: kind.kind, mime: kind.type, bytes: bytes.length, made_by: "you" as const, from_run: null, from_file: null, step_key: null };
  const { data, error } = await db().from("job_desk_files").insert(row).select(COLS).single();
  if (error || !data) { await removeFiles([path]); return { ok: false, text: missing(error?.message ?? "Not saved.") }; }
  return { ok: true, file: asDesk(data as Row) };
}

/** Puts one of a run's kept files on its job's desk: a copy under the desk, so the run's 90-day clean-up never removes it. */
export async function putRunFileOnDesk(jobId: string, runId: string, fileId: string): Promise<{ ok: true } | { ok: false; text: string }> {
  const { data: run } = await db().from("job_map_runs").select("id").eq("id", runId).eq("job_id", jobId).maybeSingle();
  if (!run) return { ok: false, text: "That run isn't this job's." };
  const { data: f } = await db().from("job_files").select("id, step_key, path, name, kind, mime, bytes, made_by").eq("run_id", runId).eq("id", fileId).maybeSingle();
  if (!f) return { ok: false, text: "That file isn't kept any more." };
  const { data: on } = await db().from("job_desk_files").select("id").eq("job_id", jobId).eq("from_file", fileId).limit(1);
  if (on?.length) return { ok: true };
  const full = await room(jobId);
  if (full) return { ok: false, text: full };
  const ext = String(f.path).split(".").pop() ?? "bin";
  const id = crypto.randomUUID();
  const path = deskPath(await orgId(), jobId, id, ext);
  const cp = await copyFile(String(f.path), path);
  if (cp) return { ok: false, text: "The file couldn't be copied to the desk. Try again." };
  const row = { id, job_id: jobId, path, name: f.name, kind: f.kind, mime: f.mime, bytes: f.bytes, made_by: f.made_by, from_run: runId, from_file: fileId, step_key: f.step_key };
  const { error } = await db().from("job_desk_files").insert(row);
  if (error) { await removeFiles([path]); return { ok: false, text: missing(error.message) }; }
  return { ok: true };
}

/** Puts a done step's words on its job's desk as a Markdown file named after the step and the run's day. Code writes the file. */
export async function putWordsOnDesk(jobId: string, runId: string, stepKey: string): Promise<{ ok: true } | { ok: false; text: string }> {
  const { data: run } = await db().from("job_map_runs").select("id, steps, started_at").eq("id", runId).eq("job_id", jobId).maybeSingle();
  if (!run) return { ok: false, text: "That run isn't this job's." };
  const { data: row } = await db().from("job_map_steps").select("state, output").eq("run_id", runId).eq("key", stepKey).maybeSingle();
  const out = typeof row?.output === "string" ? row.output.trim() : "";
  if (row?.state !== "done" || !out) return { ok: false, text: "That step has no words to keep yet." };
  const { data: on } = await db().from("job_desk_files").select("id").eq("job_id", jobId).eq("from_run", runId).eq("step_key", stepKey).eq("kind", "text").limit(1);
  if (on?.length) return { ok: true };
  const full = await room(jobId);
  if (full) return { ok: false, text: full };
  const steps = Array.isArray(run.steps) ? (run.steps as { key?: string; title?: string }[]) : [];
  const title = steps.find((x) => x.key === stepKey)?.title ?? "Step";
  const file = wordsFile(title, String(run.started_at ?? "").slice(0, 10), out);
  const bytes = new TextEncoder().encode(file.body);
  const id = crypto.randomUUID();
  const path = deskPath(await orgId(), jobId, id, "md");
  const put = await putFile(path, bytes, "text/markdown");
  if (put) return { ok: false, text: "The words couldn't be kept. Try again." };
  const rec = { id, job_id: jobId, path, name: fileName(file.name, "md"), kind: "text", mime: "text/markdown", bytes: bytes.length, made_by: "model" as const, from_run: runId, from_file: null, step_key: stepKey };
  const { error } = await db().from("job_desk_files").insert(rec);
  if (error) { await removeFiles([path]); return { ok: false, text: missing(error.message) }; }
  return { ok: true };
}

/** Takes a file off the desk: the row and its kept copy go. A step that still looks at it is stopped by preflight. */
export async function takeOffDesk(jobId: string, id: string): Promise<{ ok: true } | { ok: false; text: string }> {
  const { data } = await db().from("job_desk_files").select("id, path").eq("job_id", jobId).eq("id", id).maybeSingle();
  if (!data) return { ok: true };
  const { error } = await db().from("job_desk_files").delete().eq("id", id).eq("job_id", jobId);
  if (error) return { ok: false, text: missing(error.message) };
  await removeFiles([String(data.path)]);
  return { ok: true };
}

/** What of one run is already on its job's desk: the files copied (by run file id) and the steps whose words were kept. */
export async function onDeskFrom(runId: string): Promise<{ files: string[]; words: Record<string, string> }> {
  const { data, error } = await db().from("job_desk_files").select("from_file, step_key, kind, name").eq("from_run", runId).limit(DESK_CAPS.perJob);
  if (error || !data) return { files: [], words: {} };
  return { files: data.flatMap((r) => (r.from_file ? [r.from_file as string] : [])), words: Object.fromEntries(data.flatMap((r) => (r.kind === "text" && !r.from_file && r.step_key ? [[r.step_key as string, r.name as string]] : []))) };
}
