// Built-in and community skills (docs/skills.md, skills library slice 3, decided 2026-12-10). A skill file is words: an id,
// a version, a title, when to use it, steps and Uses hints, with its author and license. Built-in files ship in skills/
// with OPERATOR; community files live in the public repo Operator-A/packs under skills/, listed in its index.json with
// their sha256 and merged only after a review, the same trust path as community packs. A file is offered only when it
// matches its hash and passes cleanSkill, the same check as the owner's own skill. Adding one puts it in the library on
// for no one; a newer version is offered with what changed, never applied by itself. No database or network here, so
// `npm run check:skills` can feed it hostile indexes and files; core/skills-catalog.ts does the reading.
import { createHash } from "node:crypto";
import { versionAtLeast } from "@/core/pack-rules";
import { cleanSkill, type SkillSource, type SkillWords } from "@/core/skill-rules";

export const SKILL_FILE_ID = /^[a-z][a-z0-9-]{1,40}$/;
export const SKILL_FILE_CAPS = { fileBytes: 12_000, entries: 200, author: 60 } as const;
const SEMVER = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const SPDX = /^[A-Za-z0-9.+-]{2,40}$/;
const HEX = /^[0-9a-f]{64}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A skill file as it ships: words plus where it came from. */
export interface SkillFile { id: string; kind: "skill"; version: number; author: string; license: string; needs_operator: string; title: string; when: string; steps: string; uses: string[] }
/** A community skill that passed every check, with where it came from. */
export interface CommunitySkill { file: SkillFile; merged: string | null; pr: number | null }

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * A skill file checked: its shape, the OPERATOR it needs, and its words through cleanSkill (caps, Uses only tools agents can
 * be given, no address, phone number or link). Every problem is listed.
 */
export function checkSkillFile(raw: unknown, known: ReadonlySet<string>, appVersion: string): { ok: SkillFile } | { problems: string[] } {
  if (!isObj(raw)) return { problems: ["a skill file is an object"] };
  const p: string[] = [];
  if (typeof raw.id !== "string" || !SKILL_FILE_ID.test(raw.id)) p.push("id: 2 to 41 lowercase letters, digits or dashes");
  if (raw.kind !== "skill") p.push("kind: skill");
  if (!Number.isInteger(raw.version) || (raw.version as number) < 1 || (raw.version as number) > 9999) p.push("version: a whole number from 1 to 9999");
  if (typeof raw.author !== "string" || !raw.author.trim() || raw.author.length > SKILL_FILE_CAPS.author || /@|https?:|www\./i.test(raw.author)) p.push(`author: 1 to ${SKILL_FILE_CAPS.author} characters, no address or link`);
  if (typeof raw.license !== "string" || !SPDX.test(raw.license)) p.push("license: an SPDX license id");
  if (typeof raw.needs_operator !== "string" || !SEMVER.test(raw.needs_operator)) p.push("needs_operator: a version like 0.1.0");
  else if (!versionAtLeast(appVersion, raw.needs_operator)) p.push(`needs OPERATOR ${raw.needs_operator} or newer (this is ${appVersion})`);
  const extra = Object.keys(raw).filter((k) => !["id", "kind", "version", "author", "license", "needs_operator", "title", "when", "steps", "uses"].includes(k));
  if (extra.length) p.push(`a skill file holds only words; not: ${extra.join(", ")}`);
  const c = cleanSkill(raw, known);
  if ("problem" in c) p.push(c.problem);
  if (p.length || "problem" in c) return { problems: p };
  return { ok: { id: raw.id as string, kind: "skill", version: raw.version as number, author: (raw.author as string).trim(), license: raw.license as string, needs_operator: raw.needs_operator as string, ...c.skill } };
}

/** A skill file's text as JSON, refused over the size cap. */
export function parseSkillFileText(text: unknown): { raw: unknown } | { problem: string } {
  if (typeof text !== "string" || new TextEncoder().encode(text).length > SKILL_FILE_CAPS.fileBytes) return { problem: `a skill file is at most ${SKILL_FILE_CAPS.fileBytes / 1000} KB` };
  try { return { raw: JSON.parse(text) }; } catch { return { problem: "it isn’t JSON" }; }
}

/** A community skill file's path in the packs repo, from its id alone. */
export const skillCatalogFile = (id: string) => `skills/${id}.json`;

/** One line of index.json's skills list. */
export interface SkillEntry { id: string; version: number; sha256: string; merged: string | null; pr: number | null }

/** index.json's `skills` list read into entries (its `packs` list is no longer read, decided 2026-12-13); a bad line is left out with its reason. */
export function readSkillIndex(text: string, maxBytes: number): { entries: SkillEntry[]; problems: string[] } {
  if (typeof text !== "string" || new TextEncoder().encode(text).length > maxBytes) return { entries: [], problems: [`index.json is at most ${maxBytes / 1000} KB`] };
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { entries: [], problems: ["index.json isn’t JSON"] }; }
  if (!isObj(raw)) return { entries: [], problems: ["index.json is an object"] };
  if (raw.skills == null) return { entries: [], problems: [] };
  if (!Array.isArray(raw.skills)) return { entries: [], problems: ["index.json: skills is a list"] };
  const entries: SkillEntry[] = [], problems: string[] = [];
  const seen = new Set<string>();
  for (const [i, x] of raw.skills.slice(0, SKILL_FILE_CAPS.entries).entries()) {
    const e = isObj(x) ? x : {};
    const id = typeof e.id === "string" && SKILL_FILE_ID.test(e.id) ? e.id : null;
    const why = !id ? "id: 2 to 41 lowercase letters, digits or dashes"
      : seen.has(id) ? `${id} is listed twice`
      : !Number.isInteger(e.version) || (e.version as number) < 1 || (e.version as number) > 9999 ? `${id}: version is a whole number from 1 to 9999`
      : typeof e.sha256 !== "string" || !HEX.test(e.sha256) ? `${id}: sha256 is 64 lowercase hex characters`
      : e.file != null && e.file !== skillCatalogFile(id) ? `${id}: its file is ${skillCatalogFile(id)}`
      : e.merged != null && (typeof e.merged !== "string" || !DAY.test(e.merged) || Number.isNaN(Date.parse(e.merged))) ? `${id}: merged is a date like 2026-11-20`
      : e.pr != null && (!Number.isInteger(e.pr) || (e.pr as number) < 1) ? `${id}: pr is a pull request number`
      : null;
    if (why) { problems.push(`Skill line ${i + 1}: ${why}`); continue; }
    seen.add(id!);
    entries.push({ id: id!, version: e.version as number, sha256: e.sha256 as string, merged: (e.merged as string | undefined) ?? null, pr: (e.pr as number | undefined) ?? null });
  }
  if (raw.skills.length > SKILL_FILE_CAPS.entries) problems.push(`index.json lists at most ${SKILL_FILE_CAPS.entries} skills; the rest are left out`);
  return { entries, problems };
}

export const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

/** One listed community skill checked: it matches its hash, passes checkSkillFile, and is the id and version the index says. Never a built-in id. */
export function checkSkillEntry(e: SkillEntry, text: string, known: ReadonlySet<string>, appVersion: string, builtIn: readonly string[]): { ok: CommunitySkill } | { problems: string[] } {
  if (sha256(text) !== e.sha256) return { problems: [`${e.id}: the file doesn’t match its sha256 in index.json`] };
  if (builtIn.includes(e.id)) return { problems: [`${e.id}: a built-in skill has that id`] };
  const parsed = parseSkillFileText(text);
  if ("problem" in parsed) return { problems: [`${e.id}: ${parsed.problem}`] };
  const c = checkSkillFile(parsed.raw, known, appVersion);
  if ("problems" in c) return { problems: c.problems.map((p) => `${e.id}: ${p}`) };
  const off = [c.ok.id !== e.id && `its id is ${c.ok.id}, not ${e.id}`, c.ok.version !== e.version && `it’s version ${c.ok.version}, not ${e.version}`].filter(Boolean);
  if (off.length) return { problems: off.map((w) => `${e.id}: ${w}`) };
  return { ok: { file: c.ok, merged: e.merged, pr: e.pr } };
}

// ---- Where a library skill came from, and the update it may be offered

/** What a built-in or community skill keeps in skills.source_ref: its file id and the version taken, like "triage-a-bad-review@2". */
export const refOf = (id: string, version: number) => `${id}@${version}`;
export function readRef(ref: string | null): { id: string; version: number } | null {
  const m = /^([a-z][a-z0-9-]{1,40})@(\d{1,4})$/.exec(ref ?? "");
  return m ? { id: m[1], version: Number(m[2]) } : null;
}

/** The newer version a library skill is offered, or null: only for a built-in or community skill whose file has a higher version. */
export function updateFor(s: { source: SkillSource; source_ref: string | null }, files: { builtin: readonly SkillFile[]; community: readonly SkillFile[] }): SkillFile | null {
  if (s.source === "own") return null;
  const r = readRef(s.source_ref);
  if (!r) return null;
  const f = (s.source === "builtin" ? files.builtin : files.community).find((x) => x.id === r.id);
  return f && f.version > r.version ? f : null;
}

/** The words of a file, as the library keeps them. */
export const fileWords = (f: SkillFile): SkillWords => ({ title: f.title, when: f.when, steps: f.steps, uses: [...f.uses] });

/** A file id from a title: "Answer a return request" → "answer-a-return-request". */
export function idFromTitle(title: string): string {
  const id = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 41).replace(/-+$/, "");
  return SKILL_FILE_ID.test(id) ? id : `skill-${id}`.slice(0, 41).replace(/-+$/, "");
}

/** Export: one library skill as a skill file, ready to share by pull request (the owner sets the author name). */
export function skillFileFor(w: SkillWords, o: { id?: string; version?: number; author?: string; appVersion: string }): SkillFile {
  return { id: o.id ?? idFromTitle(w.title), kind: "skill", version: o.version ?? 1, author: (o.author ?? "").trim() || "Your name", license: "AGPL-3.0-only", needs_operator: o.appVersion, title: w.title, when: w.when, steps: w.steps, uses: [...w.uses] };
}

/** The Browse more card's line under a community skill: "Merged Dec 7, pull request #6". */
export function mergedLine(c: { merged: string | null; pr: number | null }): string {
  const day = c.merged ? new Date(`${c.merged}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : null;
  if (day && c.pr) return `Merged ${day}, pull request #${c.pr}`;
  return day ? `Merged ${day}` : c.pr ? `Pull request #${c.pr}` : "From Operator-A/packs";
}
