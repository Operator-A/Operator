import "server-only";
// An agent's desk (docs/desk.md, agent desk slice 1): the one reader of what stays with an agent between
// runs, for its Desk tab. Lines and the left-off note live in agent_memory (core/memory.ts writes them);
// past work is its recent runs. Notes, never authority: the gateway and integrations never import this
// file (lint), and nothing here chooses a recipient, URL, product or category.
import { db } from "@/core/db";
import { orgId } from "@/core/tenancy";
import { actor } from "@/core/actor";
import { lessonsFor } from "@/core/lessons";
import { evidenceFor } from "@/core/learning";
import type { Evidence, LessonView } from "@/core/learning-rules";
import {
  agentLines, cleanFileName, cutText, deskFiles, deskPath, howtos, isTextKind, leftOffOf, notebook, pastKeep, pastWork, roomFor, sheetText, sniff, sizeWords,
  DESK_CAPS, FILE_KINDS, WORK_TRIGGERS, HOWTO_CAP, NOTEBOOK_LINES, type DeskFile, type HowTo, type DeskFileRow, type DeskRow, type LeftOff, type NoteLine, type PastRun,
} from "@/core/desk-rules";

/** The private bucket desk files are kept in (migration 20270203090000_desk_files.sql). */
export const DESK_BUCKET = "desk";
const FILE_COLS = "id, name, ext, bytes, source, trust, created_at, removed_at";

export interface DeskView {
  leftOff: LeftOff | null;
  lines: NoteLine[];
  /** Lines the agent wrote, against its cap. */
  agentCount: number;
  cap: number;
  /** How-tos (slice 4): suggestions waiting for Keep first, then kept ones. */
  howtos: HowTo[];
  howtoCap: number;
  past: PastRun[];
  /** Files on the desk (slice 2), newest first; null before the files migration. */
  files: DeskFile[] | null;
  usedBytes: number;
  /** Lessons (docs/learning.md, slice 2): waiting for Keep, then kept ones; null before the migration. */
  lessons: { waiting: LessonView[]; kept: LessonView[] } | null;
  /** What its next work run is handed as "Since your last run", as of now; [] when nothing happened or it can't be read. */
  since: Evidence[];
}

const safeId = (id: string) => { if (!/^[a-z0-9_]{1,60}$/.test(id)) throw new Error("Not an agent id"); return id; };

/** One agent's desk, read in one round (its queries in parallel). */
export async function deskView(agentId: string, agentName: string): Promise<DeskView> {
  safeId(agentId);
  const [mem, runs, files, lessons, since] = await Promise.all([
    db().from("agent_memory").select("id, grp, text, source, source_tag, trust, state, created_at").eq("agent_id", agentId)
      .in("grp", ["standing_order", "note", "working", "left_off", "howto"]).in("state", ["kept", "proposed"])
      .order("created_at", { ascending: false }).limit(200),
    db().from("agent_runs").select("id, started_at, trigger, status, summary").eq("agent_id", agentId)
      .in("trigger", [...WORK_TRIGGERS]).in("status", ["ok", "failed"])
      .order("started_at", { ascending: false }).limit(20),
    db().from("desk_files").select(FILE_COLS).eq("agent_id", agentId).is("removed_at", null).order("created_at", { ascending: false }).limit(DESK_CAPS.files + 10),
    lessonsFor(agentId, agentName).catch(() => null),
    // the same read a work run makes before it starts, so the owner sees what the next run is handed
    evidenceFor(agentId).catch((): Evidence[] => []),
  ]);
  const live = files.error ? null : deskFiles((files.data ?? []) as DeskFileRow[]);
  const rows = (mem.data ?? []) as DeskRow[];
  const lines = notebook(rows, agentName);
  return {
    leftOff: leftOffOf(rows), lines, agentCount: agentLines(lines), cap: NOTEBOOK_LINES, howtos: howtos(rows, agentName), howtoCap: HOWTO_CAP,
    past: pastWork((runs.data ?? []) as { id: string; started_at: string; trigger: string; status: string; summary: string | null }[]),
    files: live, usedBytes: (live ?? []).reduce((n, f) => n + f.bytes, 0), lessons, since,
  };
}

/**
 * A short read of the desk (agent desk slice 4) for a Claude routine's fire note and OPERATOR MCP's get_agent: where it
 * left off, how many notebook lines and how-tos it has, and its files' names. Never the lines themselves. Read only.
 */
export async function deskSummary(agentId: string): Promise<{ leftOff: LeftOff | null; lines: number; howtos: number; waiting: number; files: string[] }> {
  safeId(agentId);
  const [mem, files] = await Promise.all([
    db().from("agent_memory").select("id, grp, text, source, source_tag, trust, state, created_at").eq("agent_id", agentId)
      .in("grp", ["standing_order", "note", "lesson", "working", "left_off", "howto"]).in("state", ["kept", "proposed"]).limit(200),
    db().from("desk_files").select(FILE_COLS).eq("agent_id", agentId).is("removed_at", null).order("created_at", { ascending: false }).limit(DESK_CAPS.files + 10),
  ]);
  if (mem.error) throw new Error(mem.error.message);
  const rows = (mem.data ?? []) as DeskRow[];
  const hs = howtos(rows, "");
  return {
    leftOff: leftOffOf(rows), lines: notebook(rows, "").length,
    howtos: hs.filter((h) => !h.proposed).length, waiting: hs.filter((h) => h.proposed).length,
    files: files.error ? [] : deskFiles((files.data ?? []) as DeskFileRow[]).map((f) => f.name),
  };
}

// ---- Files (agent desk slice 2). Every write checks the caps in core/desk-rules.ts again here.

const NOT_SET_UP = "Files aren’t set up yet (the desk files migration hasn’t run).";

async function liveFiles(agentId: string): Promise<DeskFileRow[]> {
  const { data, error } = await db().from("desk_files").select(FILE_COLS).eq("agent_id", agentId).is("removed_at", null).limit(DESK_CAPS.files + 10);
  if (error) throw new Error(NOT_SET_UP);
  return (data ?? []) as DeskFileRow[];
}

/** The files on an agent's desk, newest first (desk_files). */
export async function listDeskFiles(agentId: string): Promise<DeskFile[]> {
  safeId(agentId);
  return deskFiles(await liveFiles(agentId));
}

/**
 * The owner's upload, step 1: checks the name, the size they say and the room on the desk, then hands back a signed
 * address the browser puts the file to directly (files are bigger than a server action may carry). Nothing is kept
 * on the desk until step 2 checks what arrived.
 */
export async function startDeskUpload(agentId: string, rawName: string, bytes: number): Promise<{ id: string; name: string; url: string; type: string }> {
  safeId(agentId);
  const n = cleanFileName(rawName);
  if ("problem" in n) throw new Error(n.problem);
  if (!Number.isFinite(bytes) || bytes <= 0) throw new Error("That file is empty.");
  if (bytes > DESK_CAPS.fileBytes) throw new Error(`A desk file can be up to ${sizeWords(DESK_CAPS.fileBytes)} (this is ${sizeWords(bytes)}).`);
  const room = roomFor(await liveFiles(agentId), bytes, n.name);
  if ("problem" in room) throw new Error(room.problem);
  const id = crypto.randomUUID();
  const { data, error } = await db().storage.from(DESK_BUCKET).createSignedUploadUrl(deskPath(await orgId(), agentId, id, n.ext));
  if (error || !data) throw new Error(`The desk couldn’t take a file right now (${(error?.message ?? "no address").slice(0, 100)}).`);
  return { id, name: n.name, url: data.signedUrl, type: FILE_KINDS[n.ext] };
}

/**
 * The owner's upload, step 2: reads what arrived, checks its real size, its kind (by its first bytes) and the room
 * again, then keeps it. A file with the same name the owner added before is replaced (the old one is removed, kept 30
 * days). Anything that fails a check is deleted.
 */
export async function finishDeskUpload(agentId: string, id: string, rawName: string): Promise<DeskFile> {
  safeId(agentId);
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error("Unknown upload.");
  const n = cleanFileName(rawName);
  if ("problem" in n) throw new Error(n.problem);
  const path = deskPath(await orgId(), agentId, id, n.ext);
  const drop = () => db().storage.from(DESK_BUCKET).remove([path]).catch(() => undefined);
  const { data: blob, error } = await db().storage.from(DESK_BUCKET).download(path);
  if (error || !blob) throw new Error("The file didn’t arrive. Try again.");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const fail = async (why: string): Promise<never> => { await drop(); throw new Error(why); };
  if (bytes.length > DESK_CAPS.fileBytes) return fail(`A desk file can be up to ${sizeWords(DESK_CAPS.fileBytes)}.`);
  if (!sniff(n.ext, bytes)) return fail(`That file isn’t really a .${n.ext} file, so it wasn’t kept.`);
  const files = await liveFiles(agentId);
  const room = roomFor(files, bytes.length, n.name);
  if ("problem" in room) return fail(room.problem);
  const { data: row, error: ie } = await db().from("desk_files").insert({
    id, agent_id: agentId, name: n.name, ext: n.ext, path, bytes: bytes.length, source: "owner", trust: "note", added_by: actor(),
  }).select(FILE_COLS).single();
  if (ie || !row) return fail(`The file couldn’t be recorded (${(ie?.message ?? "").slice(0, 100)}).`);
  const old = files.filter((f) => f.name === n.name).map((f) => f.id);
  if (old.length) await db().from("desk_files").update({ removed_at: new Date().toISOString() }).in("id", old);
  return deskFiles([row as DeskFileRow])[0];
}

/** Removes a file from the desk: agents stop seeing it at once; the file itself is deleted after 30 days. */
export async function removeDeskFile(agentId: string, id: string): Promise<string> {
  safeId(agentId);
  const { data, error } = await db().from("desk_files").update({ removed_at: new Date().toISOString() }).eq("agent_id", agentId).eq("id", id).is("removed_at", null).select("name");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error("That file is already gone.");
  return String(data[0].name);
}

/** A short signed link to download one file (the Desk tab), named as it is on the desk. Null when it's gone. */
export async function deskFileLink(agentId: string, id: string, seconds = 120): Promise<string | null> {
  safeId(agentId);
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const { data } = await db().from("desk_files").select("path, name").eq("agent_id", agentId).eq("id", id).is("removed_at", null).maybeSingle();
  if (!data?.path) return null;
  const { data: s } = await db().storage.from(DESK_BUCKET).createSignedUrl(String(data.path), seconds, { download: String(data.name) });
  return s?.signedUrl ?? null;
}

/** Text out of a file's bytes: text kinds as they are, a PDF's text, a spreadsheet's first sheet as CSV. */
async function textOf(ext: string, bytes: Uint8Array): Promise<string> {
  if (isTextKind(ext)) return new TextDecoder("utf-8").decode(bytes);
  if (ext === "pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(bytes);
    return (await extractText(pdf, { mergePages: true })).text;
  }
  if (ext === "xlsx") {
    const { readSheet } = await import("read-excel-file/node");
    return sheetText(await readSheet(Buffer.from(bytes)) as unknown[][]);
  }
  throw new Error(`.${ext} files can't be read.`);
}

/** One file by its exact name, as text for desk_read, at most 12,000 characters. */
export async function readDeskFile(agentId: string, rawName: string): Promise<{ name: string; from: "owner" | "agent"; data: boolean; text: string; cut: boolean } | { problem: string }> {
  safeId(agentId);
  const name = String(rawName ?? "").replace(/\s+/g, " ").trim();
  const files = await liveFiles(agentId);
  const f = files.find((x) => x.name === name) ?? files.find((x) => x.name.toLowerCase() === name.toLowerCase());
  if (!f) return { problem: `No file named "${name.slice(0, 120)}" on your desk. desk_files lists them.` };
  const { data: p } = await db().from("desk_files").select("path").eq("id", f.id).maybeSingle();
  const { data: blob, error } = await db().storage.from(DESK_BUCKET).download(String(p?.path ?? ""));
  if (error || !blob) return { problem: `${f.name} couldn't be opened right now.` };
  try {
    const out = cutText(await textOf(f.ext, new Uint8Array(await blob.arrayBuffer())));
    return { name: f.name, from: f.source === "owner" ? "owner" : "agent", data: f.trust === "data", ...out };
  } catch (e) {
    return { problem: `${f.name} couldn't be read (${(e instanceof Error ? e.message : String(e)).slice(0, 100)}).` };
  }
}

/**
 * A run's own file (desk_save), saved after the run finishes: a text kind only, at most 1 MB, never over a file the
 * owner added (the run saves under another name), replacing its own file of the same name. Stored as data when the run
 * read anything from outside the business. Returns a short note for the run's summary.
 */
export async function saveDeskFile(agentId: string, runId: string | null, rawName: string, text: string, outside: boolean): Promise<string> {
  safeId(agentId);
  const n = cleanFileName(rawName, true);
  if ("problem" in n) return `Desk file not saved: ${n.problem}`;
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > DESK_CAPS.saveBytes) return `Desk file not saved: ${n.name} is over ${sizeWords(DESK_CAPS.saveBytes)}.`;
  let files: DeskFileRow[];
  try { files = await liveFiles(agentId); } catch (e) { return `Desk file not saved: ${e instanceof Error ? e.message : String(e)}`; }
  const same = files.filter((f) => f.name === n.name);
  if (same.some((f) => f.source === "owner")) return `Desk file not saved: ${n.name} is the owner's file; save yours under another name.`;
  const room = roomFor(files, bytes.length, n.name);
  if ("problem" in room) return `Desk file not saved: ${room.problem}`;
  const id = crypto.randomUUID();
  const path = deskPath(await orgId(), agentId, id, n.ext);
  const { error: up } = await db().storage.from(DESK_BUCKET).upload(path, bytes, { contentType: `${FILE_KINDS[n.ext]}; charset=utf-8`, upsert: false });
  if (up) return `Desk file not saved: ${up.message.slice(0, 100)}.`;
  const { error } = await db().from("desk_files").insert({
    id, agent_id: agentId, name: n.name, ext: n.ext, path, bytes: bytes.length, source: "agent", trust: outside ? "data" : "note", run_id: runId, added_by: `agent run ${runId ?? ""}`.trim(),
  });
  if (error) { await db().storage.from(DESK_BUCKET).remove([path]).catch(() => undefined); return `Desk file not saved: ${error.message.slice(0, 100)}.`; }
  if (same.length) await db().from("desk_files").update({ removed_at: new Date().toISOString() }).in("id", same.map((f) => f.id));
  return `Saved ${n.name} on its desk (${sizeWords(bytes.length)}).`;
}

/** Deletes files removed more than 30 days ago, files first (the scheduler, every 15 minutes). Returns how many. */
export async function pruneDeskFiles(now = Date.now(), limit = 100): Promise<number> {
  const before = new Date(now - DESK_CAPS.keepRemovedDays * 864e5).toISOString();
  const { data, error } = await db().from("desk_files").select("id, path, removed_at").not("removed_at", "is", null).lte("removed_at", before).limit(limit);
  if (error) return 0; // before the files migration there is nothing to prune
  const gone = pastKeep((data ?? []) as { id: string; path: string; removed_at: string }[], now);
  if (!gone.length) return 0;
  const { error: rm } = await db().storage.from(DESK_BUCKET).remove(gone.map((r) => r.path));
  if (rm) throw new Error(rm.message);
  const { error: del } = await db().from("desk_files").delete().in("id", gone.map((r) => r.id));
  if (del) throw new Error(del.message);
  return gone.length;
}
