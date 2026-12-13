import "server-only";
// Built-in and community skills (docs/skills.md, skills library slice 3). Built-in skills are the files in skills/, listed
// here; each is checked when this loads and one that fails is left out (check:skills fails the build on it first).
// Community skills are read from the packs repo, the same catalog address as community packs (PACK_CATALOG_URL, https
// only, off when empty): index.json's skills list, then each listed file, matched to its sha256 and checked again with
// checkSkillFile. At most once an hour per server, a few minutes after a failure; GET only, no redirects, a size cap on
// every file. Public data, the same for every business, so one copy is kept for all of them. OPERATOR never writes to GitHub.
import { OPERATOR_VERSION } from "@/core/version";
import { catalogBase, CATALOG_CAPS } from "@/core/catalog-rules";
import { SKILL_FILE_CAPS, checkSkillEntry, checkSkillFile, readSkillIndex, skillCatalogFile, type CommunitySkill, type SkillFile } from "@/core/skill-catalog-rules";
import { usableTools } from "@/core/skills";
import answerReturn from "@/skills/answer-a-return-request.json";
import productDescription from "@/skills/write-a-product-description.json";
import weeksNumbers from "@/skills/summarize-the-weeks-numbers.json";
import bulkEnquiry from "@/skills/reply-to-a-bulk-order-enquiry.json";
import slowSeller from "@/skills/spot-a-slow-seller.json";
import repeatBuyer from "@/skills/thank-a-repeat-buyer.json";

/** The built-in files, in the order Browse more shows them. Adding one is a pull request with a file and a line here. */
export const BUILTIN_SKILL_FILES: unknown[] = [answerReturn, productDescription, weeksNumbers, bulkEnquiry, slowSeller, repeatBuyer];

let builtIn: SkillFile[] | null = null;
/** The built-in skills that pass their checks (worked out on first use: the tool list loads late). */
export function builtInSkills(): SkillFile[] {
  return (builtIn ??= BUILTIN_SKILL_FILES.flatMap((f) => { const c = checkSkillFile(f, usableTools(), OPERATOR_VERSION); return "ok" in c ? [c.ok] : []; }));
}

export type SkillCatalogState = "ok" | "down" | "off";
export interface SkillCatalog { state: SkillCatalogState; skills: CommunitySkill[] }

let kept: { at: number; ttl: number; value: SkillCatalog } | null = null;
let reading: Promise<SkillCatalog> | null = null;

/** One catalog file: GET only, no redirects, a size cap, five seconds. Community jobs read the same way (core/jobs-catalog.ts). */
export async function catalogText(url: string, cap: number): Promise<string> {
  const res = await fetch(url, { method: "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`${res.status}`);
  if (Number(res.headers.get("content-length") ?? 0) > cap) throw new Error("too big");
  const body = await res.text();
  if (new TextEncoder().encode(body).length > cap) throw new Error("too big");
  return body;
}

async function read(): Promise<SkillCatalog> {
  const base = catalogBase(process.env.PACK_CATALOG_URL);
  if (!base) return { state: "off", skills: [] };
  let idx: string;
  try { idx = await catalogText(`${base}index.json`, CATALOG_CAPS.indexBytes); } catch { return { state: "down", skills: [] }; }
  const { entries } = readSkillIndex(idx, CATALOG_CAPS.indexBytes);
  const files = await Promise.all(entries.map((e) => catalogText(`${base}${skillCatalogFile(e.id)}`, SKILL_FILE_CAPS.fileBytes).then((t) => t, () => null)));
  const ids = builtInSkills().map((s) => s.id);
  const skills: CommunitySkill[] = [];
  entries.forEach((e, i) => {
    const t = files[i];
    if (t == null) return;
    const c = checkSkillEntry(e, t, usableTools(), OPERATOR_VERSION, ids);
    if ("ok" in c) skills.push(c.ok);
  });
  return { state: "ok", skills };
}

/** The community skills, read at most once an hour (a few minutes after a failure). Never throws. */
export async function communitySkills(): Promise<SkillCatalog> {
  if (kept && Date.now() - kept.at < kept.ttl) return kept.value;
  reading ??= read().catch((): SkillCatalog => ({ state: "down", skills: [] })).then((value) => {
    kept = { at: Date.now(), ttl: value.state === "down" ? CATALOG_CAPS.retryMs : CATALOG_CAPS.everyMs, value };
    reading = null;
    return value;
  });
  return reading;
}
