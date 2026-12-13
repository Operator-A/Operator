import "server-only";
// An agent's desk (docs/desk.md, agent desk slice 1): the one reader of what stays with an agent between
// runs, for its Desk tab. Lines and the left-off note live in agent_memory (core/memory.ts writes them);
// past work is its recent runs. Notes, never authority: the gateway and integrations never import this
// file (lint), and nothing here chooses a recipient, URL, product or category.
import { db } from "@/core/db";
import { orgId } from "@/core/tenancy";
import type { EffectView, LessonView } from "@/core/learning-rules";
import {
  cleanFileName, cutText, deskFiles, deskPath, isTextKind, leftOffOf, notebook, pastKeep, roomFor, sheetText, sizeWords,
  DESK_CAPS, FILE_KINDS, type DeskFile, type DeskFileRow, type DeskRow, type LeftOff, type NoteLine, type PastRun,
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
  past: PastRun[];
  /** Files on the desk (slice 2), newest first; null before the files migration. */
  files: DeskFile[] | null;
  usedBytes: number;
  /** Lessons (docs/learning.md, slice 2): waiting for Keep, then kept ones; null before the migration. */
  lessons: { waiting: LessonView[]; kept: (LessonView & { effect: EffectView | null })[] } | null;
}

const safeId = (id: string) => { if (!/^[a-z0-9_]{1,60}$/.test(id)) throw new Error("Not an agent id"); return id; };

/**
 * A short read of the desk (agent desk slice 4) for a Claude routine's fire note and OPERATOR MCP's get_agent: where it
 * left off, how many notebook lines it has, how many skills are on for it (docs/skills.md) and its files' names. Never the lines themselves. Read only.
 */
export async function deskSummary(agentId: string): Promise<{ leftOff: LeftOff | null; lines: number; skills: number; files: string[] }> {
  safeId(agentId);
  const [mem, files, skills] = await Promise.all([
    db().from("agent_memory").select("id, grp, text, source, source_tag, trust, state, created_at").eq("agent_id", agentId)
      .in("grp", ["standing_order", "note", "working", "left_off"]).in("state", ["kept", "proposed"]).limit(200),
    db().from("desk_files").select(FILE_COLS).eq("agent_id", agentId).is("removed_at", null).order("created_at", { ascending: false }).limit(DESK_CAPS.files + 10),
    db().from("agent_skills").select("skill_id", { count: "exact", head: true }).eq("agent_id", agentId).eq("enabled", true),
  ]);
  if (mem.error) throw new Error(mem.error.message);
  const rows = (mem.data ?? []) as DeskRow[];
  return {
    leftOff: leftOffOf(rows), lines: notebook(rows, "").length, skills: skills.error ? 0 : skills.count ?? 0,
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
