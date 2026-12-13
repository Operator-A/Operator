// The community catalog repo's check (docs/skills.md): `npm run -s packs:community -- <dir>`, where <dir> is a checkout of
// Operator-A/packs. Its pull request checks run this, so a community skill passes exactly the code OPERATOR runs before it
// offers one: every file in skills/ listed in index.json's skills list with its sha256, checked by checkSkillEntry
// (checkSkillFile, the checks a built-in skill gets: shape, caps, Uses only tools agents can be given, no address, phone
// number or link, never a built-in id), and every file in jobs/ listed in its jobs list, checked by checkJobEntry (its steps
// read through readMap against OPERATOR's catalog, no doer, teammate or schedule, no address, phone number or link, never a
// built-in id; community jobs, decided 2026-12-13). Department and agent packs left with the agents (decided 2026-12-13), so
// the repo's packs/ folder is no longer read or checked. Reads files only: no network, no database. Exits 1 with every problem.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { OPERATOR_VERSION } from "../core/version";
import { CATALOG_CAPS } from "../core/catalog-rules";
import { checkSkillEntry, readSkillIndex, skillCatalogFile } from "../core/skill-catalog-rules";
import { BUILTIN_SKILL_FILES } from "../core/skills-catalog";
import { usableTools } from "../core/skills";
import { checkJobEntry, jobCatalogFile, readJobIndex } from "../core/job-catalog-rules";
import { LIBRARY } from "../core/job-library";
import type { Catalog } from "../core/jobmap-rules";
import { TOOL_LIST } from "../core/tools/catalog";
import { MODEL_LIST } from "../integrations/models";
import { IMAGE_MODELS } from "../core/image-rules";

const dir = process.argv[2];
if (!dir || !existsSync(join(dir, "index.json"))) {
  console.error("Usage: npm run -s packs:community -- <checkout of Operator-A/packs> (it needs an index.json)");
  process.exit(2);
}
const problems: string[] = [];
const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
// community skills
const idxText = readFileSync(join(dir, "index.json"), "utf8");
const sk = readSkillIndex(idxText, CATALOG_CAPS.indexBytes);
problems.push(...sk.problems.map((p) => `index.json: ${p}`));
const skListed = new Set(sk.entries.map((e) => skillCatalogFile(e.id)));
const skFiles = existsSync(join(dir, "skills")) ? readdirSync(join(dir, "skills")).filter((f) => f.endsWith(".json")).map((f) => `skills/${f}`) : [];
for (const f of skFiles) if (!skListed.has(f)) problems.push(`${f} isn’t in index.json’s skills. Run \`node scripts/index.mjs\` in the packs repo, or add it with sha256 ${sha256(readFileSync(join(dir, f), "utf8"))}`);
const builtInIds = BUILTIN_SKILL_FILES.map((f) => String((f as { id?: unknown }).id));
let skOk = 0;
for (const e of sk.entries) {
  const f = join(dir, skillCatalogFile(e.id));
  if (!existsSync(f)) { problems.push(`${e.id}: index.json lists ${skillCatalogFile(e.id)}, which isn’t there`); continue; }
  const c = checkSkillEntry(e, readFileSync(f, "utf8"), usableTools(), OPERATOR_VERSION, builtInIds);
  if ("ok" in c) { skOk++; console.log(`✓ ${e.id}: skill, version ${c.ok.file.version}, by ${c.ok.file.author}`); }
  else problems.push(...c.problems);
}
// community jobs, read against the same catalog OPERATOR's job editor uses (jobCatalog in core/jobmaps.ts)
const cat: Catalog = { tools: Object.fromEntries(TOOL_LIST.filter((t) => t.group !== "desk").map((t) => [t.id, { kind: t.kind === "action" && t.agents !== "granted" ? "action_fixed" : t.kind, label: t.label }])), models: new Set(MODEL_LIST.map((m) => m.id)), images: new Set(IMAGE_MODELS.map((m) => m.id)) };
const jb = readJobIndex(idxText, CATALOG_CAPS.indexBytes);
problems.push(...jb.problems.map((p) => `index.json: ${p}`));
const jbListed = new Set(jb.entries.map((e) => jobCatalogFile(e.id)));
const jbFiles = existsSync(join(dir, "jobs")) ? readdirSync(join(dir, "jobs")).filter((f) => f.endsWith(".json")).map((f) => `jobs/${f}`) : [];
for (const f of jbFiles) if (!jbListed.has(f)) problems.push(`${f} isn’t in index.json’s jobs. Run \`node scripts/index.mjs\` in the packs repo, or add it with sha256 ${sha256(readFileSync(join(dir, f), "utf8"))}`);
let jbOk = 0;
for (const e of jb.entries) {
  const f = join(dir, jobCatalogFile(e.id));
  if (!existsSync(f)) { problems.push(`${e.id}: index.json lists ${jobCatalogFile(e.id)}, which isn’t there`); continue; }
  const c = checkJobEntry(e, readFileSync(f, "utf8"), cat, OPERATOR_VERSION, LIBRARY.map((j) => j.id));
  if ("ok" in c) { jbOk++; console.log(`✓ ${e.id}: job, version ${c.ok.version}, ${c.ok.steps.length} steps, by ${c.ok.from.author}`); }
  else problems.push(...c.problems);
}
if (problems.length) {
  console.error(problems.map((p) => `✕ ${p}`).join("\n"));
  process.exit(1);
}
console.log(`community catalog ok (${skOk} skill${skOk === 1 ? "" : "s"}, ${jbOk} job${jbOk === 1 ? "" : "s"}, checked by OPERATOR ${OPERATOR_VERSION})`);
