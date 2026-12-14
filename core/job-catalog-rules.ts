// Community jobs (docs/job-maps.md, decided 2026-12-13): job files people share with everyone on OPERATOR, kept in the
// public repo Operator-A/packs under jobs/, listed in its index.json with their sha256 and merged only after a review, the
// same trust path as community skills (core/skill-catalog-rules.ts). A job file is words: a map the owner opens in the
// editor as a new job, exactly like a built-in library job. It never carries a doer, a teammate or a schedule, so using one
// grants nothing; only the owner's Save map does. A file is offered only when it matches its hash, reads through readMap
// with no problems against this OPERATOR's catalog (only tools in it, only actions any agent may be given, which start at
// Ask me), and holds no address, phone number or link anywhere. Over a cap is refused, never cut. No database or network
// here, so `npm run check:job-catalog` can feed it hostile indexes and files; core/jobs-catalog.ts does the reading.
import { versionAtLeast } from "@/core/pack-rules";
import { OUTSIDE_POINTER } from "@/core/pointer";
import { BY_HAND, JOBMAP_CAPS, readMap, type Catalog } from "@/core/jobmap-rules";
import { sha256 } from "@/core/skill-catalog-rules";
import type { LibraryJob } from "@/core/job-library";

export const JOB_FILE_ID = /^[a-z][a-z0-9-]{1,40}$/;
export const JOB_FILE_CAPS = { fileBytes: 40_000, entries: 200, steps: 20, author: 60, title: 80, blurb: 200, why: 400, department: 40 } as const;
const SEMVER = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const SPDX = /^[A-Za-z0-9.+-]{2,40}$/;
const HEX = /^[0-9a-f]{64}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const FILE_KEYS = ["id", "kind", "version", "author", "license", "needs_operator", "department", "title", "blurb", "why", "budgetUsd", "steps"];
/** What a shared step may never carry: who runs it and what it was granted belong to the business that saves it. */
// a Claude task step's task is one business's own (decided 2026-12-14): never in a shared file
const NEVER_IN_A_STEP = ["doer", "doerB", "teammate", "brief", "task"];

/** Where a community job came from, shown on its card and page. */
export interface JobSource { author: string; merged: string | null; pr: number | null }
/** A community job: a library job with where it came from. */
export type CommunityJob = LibraryJob & { from: JobSource };

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const line = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/** Every string anywhere in a value (a step's options, its instructions, its title...), to look for addresses and links. */
function strings(v: unknown, out: string[] = []): string[] {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) for (const x of v) strings(x, out);
  else if (isObj(v)) for (const x of Object.values(v)) strings(x, out);
  return out;
}

/**
 * A job file checked: its shape, the OPERATOR it needs, its words within caps, no address, phone number or link anywhere,
 * no doer, teammate or schedule, and its steps read through readMap against this business's catalog with no problems and
 * no step dropped. Every problem is listed.
 */
export function checkJobFile(raw: unknown, cat: Catalog, appVersion: string): { ok: Omit<CommunityJob, "from"> & { author: string } } | { problems: string[] } {
  if (!isObj(raw)) return { problems: ["a job file is an object"] };
  const p: string[] = [];
  if (typeof raw.id !== "string" || !JOB_FILE_ID.test(raw.id)) p.push("id: 2 to 41 lowercase letters, digits or dashes, starting with a letter");
  if (raw.kind !== "job") p.push("kind: job");
  if (!Number.isInteger(raw.version) || (raw.version as number) < 1 || (raw.version as number) > 9999) p.push("version: a whole number from 1 to 9999");
  if (typeof raw.author !== "string" || !raw.author.trim() || raw.author.length > JOB_FILE_CAPS.author || OUTSIDE_POINTER.test(raw.author)) p.push(`author: 1 to ${JOB_FILE_CAPS.author} characters, no address or link`);
  if (typeof raw.license !== "string" || !SPDX.test(raw.license)) p.push("license: an SPDX license id");
  if (typeof raw.needs_operator !== "string" || !SEMVER.test(raw.needs_operator)) p.push("needs_operator: a version like 0.1.0");
  else if (!versionAtLeast(appVersion, raw.needs_operator)) p.push(`needs OPERATOR ${raw.needs_operator} or newer (this is ${appVersion})`);
  const extra = Object.keys(raw).filter((k) => !FILE_KEYS.includes(k));
  if (extra.length) p.push(`a job file holds only its words and steps; not: ${extra.join(", ")}`);
  const words = { title: line(raw.title), blurb: line(raw.blurb), why: line(raw.why), department: line(raw.department) };
  for (const k of ["title", "blurb", "why", "department"] as const) {
    if (!words[k]) p.push(`${k}: say it in words`);
    else if (words[k].length > JOB_FILE_CAPS[k]) p.push(`${k}: at most ${JOB_FILE_CAPS[k]} characters (this is ${words[k].length})`);
  }
  const budget = raw.budgetUsd;
  if (typeof budget !== "number" || !(budget > 0) || budget > JOBMAP_CAPS.budgetUsd.start) p.push(`budgetUsd: more than 0 and at most ${JOBMAP_CAPS.budgetUsd.start}`);
  const steps = Array.isArray(raw.steps) ? raw.steps : null;
  if (!steps || !steps.length) p.push("steps: a list of at least one step");
  else if (steps.length > JOB_FILE_CAPS.steps) p.push(`steps: at most ${JOB_FILE_CAPS.steps}`);
  for (const [i, s] of (steps ?? []).entries()) {
    if (!isObj(s)) { p.push(`step ${i + 1}: a step is an object`); continue; }
    const held = NEVER_IN_A_STEP.filter((k) => k in s);
    if (held.length) p.push(`step ${i + 1}: a shared step never names ${held.join(" or ")}; the business that saves it makes its own`);
  }
  if (strings(raw).some((t) => OUTSIDE_POINTER.test(t))) p.push("a job file can’t hold an email address, a phone number or a link");
  if (p.length) return { problems: p };
  const rawSteps = (steps as Record<string, unknown>[]).map((s) => ({ goesIn: "", comesOut: "", doneWhen: "", ...s }));
  const { map, problems } = readMap({ ...words, budgetUsd: budget, start: BY_HAND, steps: rawSteps }, cat);
  if (problems.length) return { problems };
  if (map.steps.length !== rawSteps.length) return { problems: ["a step was dropped reading the map"] };
  return {
    ok: { id: raw.id as string, version: raw.version as number, author: (raw.author as string).trim(), department: map.department || words.department, title: words.title, blurb: words.blurb, why: words.why, budgetUsd: budget as number, steps: rawSteps },
  };
}

/** A community job file's path in the packs repo, from its id alone. */
export const jobCatalogFile = (id: string) => `jobs/${id}.json`;

/** One line of index.json's jobs list. */
export interface JobEntry { id: string; version: number; sha256: string; merged: string | null; pr: number | null }

/** index.json's `jobs` list read into entries; a bad line is left out with its reason. No list: no community jobs. */
export function readJobIndex(text: string, maxBytes: number): { entries: JobEntry[]; problems: string[] } {
  if (typeof text !== "string" || new TextEncoder().encode(text).length > maxBytes) return { entries: [], problems: [`index.json is at most ${maxBytes / 1000} KB`] };
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { entries: [], problems: ["index.json isn’t JSON"] }; }
  if (!isObj(raw)) return { entries: [], problems: ["index.json is an object"] };
  if (raw.jobs == null) return { entries: [], problems: [] };
  if (!Array.isArray(raw.jobs)) return { entries: [], problems: ["index.json: jobs is a list"] };
  const entries: JobEntry[] = [], problems: string[] = [];
  const seen = new Set<string>();
  for (const [i, x] of raw.jobs.slice(0, JOB_FILE_CAPS.entries).entries()) {
    const e = isObj(x) ? x : {};
    const id = typeof e.id === "string" && JOB_FILE_ID.test(e.id) ? e.id : null;
    const why = !id ? "id: 2 to 41 lowercase letters, digits or dashes"
      : seen.has(id) ? `${id} is listed twice`
      : !Number.isInteger(e.version) || (e.version as number) < 1 || (e.version as number) > 9999 ? `${id}: version is a whole number from 1 to 9999`
      : typeof e.sha256 !== "string" || !HEX.test(e.sha256) ? `${id}: sha256 is 64 lowercase hex characters`
      : e.merged != null && (typeof e.merged !== "string" || !DAY.test(e.merged) || Number.isNaN(Date.parse(e.merged))) ? `${id}: merged is a date like 2026-11-20`
      : e.pr != null && (!Number.isInteger(e.pr) || (e.pr as number) < 1) ? `${id}: pr is a pull request number`
      : null;
    if (why) { problems.push(`Job line ${i + 1}: ${why}`); continue; }
    seen.add(id!);
    entries.push({ id: id!, version: e.version as number, sha256: e.sha256 as string, merged: (e.merged as string | undefined) ?? null, pr: (e.pr as number | undefined) ?? null });
  }
  if (raw.jobs.length > JOB_FILE_CAPS.entries) problems.push(`index.json lists at most ${JOB_FILE_CAPS.entries} jobs; the rest are left out`);
  return { entries, problems };
}

/** One listed community job checked: it matches its hash, passes checkJobFile, and is the id and version the index says. Never a built-in id. */
export function checkJobEntry(e: JobEntry, text: string, cat: Catalog, appVersion: string, builtIn: readonly string[]): { ok: CommunityJob } | { problems: string[] } {
  if (sha256(text) !== e.sha256) return { problems: [`${e.id}: the file doesn’t match its sha256 in index.json`] };
  if (builtIn.includes(e.id)) return { problems: [`${e.id}: a built-in job has that id`] };
  if (typeof text !== "string" || new TextEncoder().encode(text).length > JOB_FILE_CAPS.fileBytes) return { problems: [`${e.id}: a job file is at most ${JOB_FILE_CAPS.fileBytes / 1000} KB`] };
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { problems: [`${e.id}: it isn’t JSON`] }; }
  const c = checkJobFile(raw, cat, appVersion);
  if ("problems" in c) return { problems: c.problems.map((p) => `${e.id}: ${p}`) };
  const off = [c.ok.id !== e.id && `its id is ${c.ok.id}, not ${e.id}`, c.ok.version !== e.version && `it’s version ${c.ok.version}, not ${e.version}`].filter(Boolean);
  if (off.length) return { problems: off.map((w) => `${e.id}: ${w}`) };
  const { author, ...job } = c.ok;
  return { ok: { ...job, from: { author, merged: e.merged, pr: e.pr } } };
}

/** A file id from a title: "Check live discount codes" → "check-live-discount-codes". */
export function jobIdFromTitle(title: string): string {
  const id = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 41).replace(/-+$/, "");
  return JOB_FILE_ID.test(id) ? id : `job-${id}`.slice(0, 41).replace(/-+$/, "");
}

/**
 * Export: one of the business's jobs as a job file, ready to share by pull request to Operator-A/packs. What belongs to the
 * business is left out: each step's doer, a teammate and its brief, and the schedule. The owner sets the author and reads
 * every word before sharing; the packs repo's check refuses a file that still holds an address, phone number or link.
 */
export function jobFileFor(map: { title: string; why: string; department: string; budgetUsd: number; steps: readonly Record<string, unknown>[] }, o: { appVersion: string; author?: string }): Record<string, unknown> {
  const steps = map.steps.map((s) => Object.fromEntries(Object.entries(s).filter(([k, v]) => !NEVER_IN_A_STEP.includes(k) && v !== undefined && !(k === "check" && !v))));
  const why = map.why.replace(/\s+/g, " ").trim();
  return {
    id: jobIdFromTitle(map.title), kind: "job", version: 1, author: (o.author ?? "").trim() || "Your name", license: "AGPL-3.0-only", needs_operator: o.appVersion,
    department: map.department || "Other", title: map.title, blurb: (why.split(/(?<=\.)\s/)[0] || map.title).slice(0, JOB_FILE_CAPS.blurb), why: why.slice(0, JOB_FILE_CAPS.why) || map.title,
    budgetUsd: Math.min(map.budgetUsd, JOBMAP_CAPS.budgetUsd.start), steps,
  };
}

/** The line under a community job: "Shared by Sam · Merged Dec 13, pull request #8". */
export function sharedLine(f: JobSource): string {
  const day = f.merged ? new Date(`${f.merged}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : null;
  const when = day && f.pr ? `Merged ${day}, pull request #${f.pr}` : day ? `Merged ${day}` : f.pr ? `Pull request #${f.pr}` : "From Operator-A/packs";
  return `Shared by ${f.author} · ${when}`;
}
