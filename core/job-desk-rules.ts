// The job desk (picture references slice 2, decided 2026-12-15, mockup "Picture references and job desk"): reference material
// the owner keeps for one job across runs. What the desk takes, its caps, where a file is kept, and what a step that looks at
// desk files is checked against. Pure: no database, no network, so `npm run check:job-desk` tests it.
//
// A desk file is data. Its name, its words and the picture itself never pick a recipient, URL, product or category, and the
// gateway and integrations never read the desk (lint). Only the owner puts a file on the desk or takes one off, and only the
// owner's save of the map picks which desk files a step looks at; a model never picks a file.
import { FILE_CAPS, sniff, type Sniffed } from "@/core/job-file-rules";

export const DESK_CAPS = {
  /** Files one job's desk holds. */
  perJob: 30,
  /** Desk files one business holds, every job together. */
  perOrg: 300,
  /** The largest file, in bytes (20 MB, like any job file). */
  bytes: FILE_CAPS.bytes,
  /** Pictures a picture step sends its model to look at, from the desk and earlier steps together. */
  refs: FILE_CAPS.refs,
  /** Bytes of a text file read to check it is text. */
  textCheck: 64 * 1024,
} as const;

/** What a desk file is: a picture, a PDF, a clip a video step made, or a text file (TXT, Markdown, CSV). */
export type DeskKind = "picture" | "file" | "video" | "text";
export interface DeskSniffed { kind: DeskKind; type: string; ext: string }
/** What the owner may upload to a desk, by the browser's word for it; checked again from the bytes. */
export const DESK_UPLOAD_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf", "text/plain", "text/markdown", "text/x-markdown", "text/csv"] as const;
export const DESK_UPLOAD_WORDS = "Picture, PDF, TXT, MD or CSV";
const TEXT_EXT: Readonly<Record<string, { type: string; ext: string }>> = { txt: { type: "text/plain", ext: "txt" }, md: { type: "text/markdown", ext: "md" }, markdown: { type: "text/markdown", ext: "md" }, csv: { type: "text/csv", ext: "csv" } };

/** The file's ending from its name, lower case ("" when it has none). */
export const extOf = (name: string) => { const m = /\.([a-z0-9]{1,10})$/i.exec(name.trim()); return m ? m[1].toLowerCase() : ""; };

/**
 * Whether bytes are plain text: UTF-8 that decodes cleanly, with no NUL and few control characters, read from the first
 * DESK_CAPS.textCheck bytes. A cut in the middle of a character at that edge is allowed.
 */
export function isText(b: Uint8Array): boolean {
  if (!b.length) return false;
  const head = b.subarray(0, DESK_CAPS.textCheck);
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(head); }
  catch {
    if (b.length <= DESK_CAPS.textCheck) return false;
    // the check may have cut a character in two: drop up to 3 trailing bytes and try again
    let ok = false;
    for (let cut = 1; cut <= 3 && !ok; cut++) { try { text = new TextDecoder("utf-8", { fatal: true }).decode(head.subarray(0, head.length - cut)); ok = true; } catch { /* try a shorter cut */ } }
    if (!ok) return false;
  }
  let odd = 0;
  for (const ch of text!) {
    const c = ch.codePointAt(0)!;
    if (c === 0) return false;
    if (c < 32 && c !== 9 && c !== 10 && c !== 13 && c !== 12) odd++;
  }
  return odd <= text!.length / 100;
}

/**
 * What a file put on a desk is, told from its bytes: a picture or PDF by their first bytes, a clip only when it came from a
 * run (`clip`), and text by its bytes being text, then TXT, Markdown or CSV by its name's ending. Null when it is none.
 */
export function deskSniff(b: Uint8Array, name: string, clip = false): DeskSniffed | null {
  const k: Sniffed | null = sniff(b);
  if (k) return k.kind === "video" && !clip ? null : k;
  if (!isText(b)) return null;
  const t = TEXT_EXT[extOf(name)] ?? TEXT_EXT.txt;
  return { kind: "text", type: t.type, ext: t.ext };
}

/** Why an upload can't go on the desk before it is sent (size, the browser's type or the name's ending), or null. */
export function deskUploadProblem(size: unknown, type: unknown, name: unknown): string | null {
  const n = Number(size);
  if (!Number.isFinite(n) || n <= 0) return "That file is empty.";
  if (n > DESK_CAPS.bytes) return `That file is over ${DESK_CAPS.bytes / 1024 / 1024} MB.`;
  const t = String(type ?? "");
  // browsers often give a Markdown or CSV file no type, or a spreadsheet's: its ending decides, and the bytes are checked again
  const byName = TEXT_EXT[extOf(String(name ?? ""))];
  if (!DESK_UPLOAD_TYPES.includes(t as (typeof DESK_UPLOAD_TYPES)[number]) && !byName) return `Upload a ${DESK_UPLOAD_WORDS} file.`;
  return null;
}

/** The ending a desk upload is kept under, from the browser's type and its name (checked again from the bytes). */
export function deskExt(type: string, name: string): string {
  if (type === "image/jpeg") return "jpg";
  if (type === "image/png") return "png";
  if (type === "image/webp") return "webp";
  if (type === "application/pdf") return "pdf";
  return TEXT_EXT[extOf(name)]?.ext ?? "txt";
}

/** Where a desk file is kept: under its business, the desk folder and its job, named by its own id (never by a person's name for it). */
export const deskPath = (org: string, jobId: string, fileId: string, ext: string) => `${org}/desk/${jobId}/${fileId}.${ext}`;

/** Why one more file can't go on the desk (its job's and the business's caps), or null. */
export function deskRoom(onJob: number, onOrg: number, more = 1): string | null {
  if (onJob + more > DESK_CAPS.perJob) return `This job's desk holds at most ${DESK_CAPS.perJob} files. Take one off first.`;
  if (onOrg + more > DESK_CAPS.perOrg) return `Your desks hold at most ${DESK_CAPS.perOrg} files across every job. Take some off first.`;
  return null;
}

/** The Markdown file a step's words are kept as on the desk: its title, the run's day, then the words (data, never instructions). */
export function wordsFile(stepTitle: string, runDay: string, output: string): { name: string; body: string } {
  const slug = stepTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "step";
  const day = runDay.replace(/[^0-9-]/g, "").slice(0, 10);
  return { name: `${slug}${day ? `-${day}` : ""}.md`, body: `# ${stepTitle.replace(/[\r\n]+/g, " ").trim()}\n\n${output.trim()}\n` };
}

/** One desk file as the job page and the editor see it. */
export interface DeskFile { id: string; name: string; kind: DeskKind; type: string; bytes: number; madeBy: "you" | "model"; fromRun: string | null; fromFile: string | null; stepKey: string | null; createdAt: string }

/** The short tile word for a file with no picture to show: "PDF", "MD", "CSV", "TXT", "Video". */
export function deskBadge(f: Pick<DeskFile, "kind" | "type">): string {
  if (f.kind === "file") return "PDF";
  if (f.kind === "video") return "Video";
  return f.type === "text/markdown" ? "MD" : f.type === "text/csv" ? "CSV" : "TXT";
}

/** Whether a desk id is a well-formed id (a map names desk files only by id). */
export const isDeskId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);

/** The desk ids a map's step names: a picture step's `desk` and a video step's `fromDesk`. */
export function deskIdsOf(s: { kind: string; desk?: readonly string[]; fromDesk?: string }): string[] {
  if (s.kind === "picture") return [...(s.desk ?? [])];
  if (s.kind === "video" && s.fromDesk) return [s.fromDesk];
  return [];
}

/** The line a picture model with no eyes is handed for a desk picture it was told to look at: its name, never the file. */
export function deskLine(f: Pick<DeskFile, "name" | "kind">): string {
  return `${f.kind === "picture" ? "Picture" : "File"} “${f.name}” from this job's desk. Kept in OPERATOR; you see its name only.`;
}

/** "4 of 30 files · 20 MB each at most". */
export const deskRoomWords = (n: number) => `${n} of ${DESK_CAPS.perJob} files · ${DESK_CAPS.bytes / 1024 / 1024} MB each at most`;

/** Who or what a desk file came from, in a few words: "40 KB · you", "From run Nov 28", "Step 3 words · run Dec 15". */
export function deskFromWords(f: Pick<DeskFile, "madeBy" | "fromRun" | "kind" | "stepKey">, size: string, runDay: string | null, stepN: number | null): string {
  if (!f.fromRun) return `${size} · you`;
  if (f.kind === "text" && stepN) return `Step ${stepN} words${runDay ? ` · run ${runDay}` : ""}`;
  return runDay ? `From run ${runDay}` : "From a run";
}
