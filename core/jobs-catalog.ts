import "server-only";
// Community jobs (docs/job-maps.md, decided 2026-12-13), read from the packs repo like community skills
// (core/skills-catalog.ts): index.json's jobs list, then each listed file, matched to its sha256 and checked again with
// checkJobEntry against this OPERATOR's catalog. At most once an hour per server, a few minutes after a failure; GET only,
// no redirects, a size cap on every file. Public data, the same for every business, so one copy is kept for all of them.
// A community job is words: using one opens the editor, and only the owner's Save map grants anything.
import { OPERATOR_VERSION } from "@/core/version";
import { catalogBase, CATALOG_CAPS } from "@/core/catalog-rules";
import { catalogText } from "@/core/skills-catalog";
import { JOB_FILE_CAPS, checkJobEntry, jobCatalogFile, readJobIndex, type CommunityJob } from "@/core/job-catalog-rules";
import { LIBRARY, libraryJob, type LibraryJob } from "@/core/job-library";
import { jobCatalog } from "@/core/jobmaps";

export type JobCatalogState = "ok" | "down" | "off";
export interface JobCatalog { state: JobCatalogState; jobs: CommunityJob[] }

let kept: { at: number; ttl: number; value: JobCatalog } | null = null;
let reading: Promise<JobCatalog> | null = null;

async function read(): Promise<JobCatalog> {
  const base = catalogBase(process.env.PACK_CATALOG_URL);
  if (!base) return { state: "off", jobs: [] };
  let idx: string;
  try { idx = await catalogText(`${base}index.json`, CATALOG_CAPS.indexBytes); } catch { return { state: "down", jobs: [] }; }
  const { entries } = readJobIndex(idx, CATALOG_CAPS.indexBytes);
  const files = await Promise.all(entries.map((e) => catalogText(`${base}${jobCatalogFile(e.id)}`, JOB_FILE_CAPS.fileBytes).then((t) => t, () => null)));
  const cat = jobCatalog();
  const ids = LIBRARY.map((j) => j.id);
  const jobs: CommunityJob[] = [];
  entries.forEach((e, i) => {
    const t = files[i];
    if (t == null) return;
    const c = checkJobEntry(e, t, cat, OPERATOR_VERSION, ids);
    if ("ok" in c) jobs.push(c.ok);
  });
  return { state: "ok", jobs };
}

/** The community jobs, read at most once an hour (a few minutes after a failure). Never throws. */
export async function communityJobs(): Promise<JobCatalog> {
  if (kept && Date.now() - kept.at < kept.ttl) return kept.value;
  reading ??= read().catch((): JobCatalog => ({ state: "down", jobs: [] })).then((value) => {
    kept = { at: Date.now(), ttl: value.state === "down" ? CATALOG_CAPS.retryMs : CATALOG_CAPS.everyMs, value };
    reading = null;
    return value;
  });
  return reading;
}

/** One library job by id: built in first, then a community job that passed its checks. Never trusts more than the id. */
export async function findLibraryJob(id: string): Promise<LibraryJob | CommunityJob | undefined> {
  return libraryJob(id) ?? (await communityJobs()).jobs.find((j) => j.id === id);
}
