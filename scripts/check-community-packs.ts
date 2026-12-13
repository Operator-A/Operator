// The community catalog repo's check (docs/skills.md): `npm run -s packs:community -- <dir>`, where <dir> is a checkout of
// Operator-A/packs. Its pull request checks run this, so a community skill passes exactly the code OPERATOR runs before it
// offers one: every file in skills/ listed in index.json's skills list with its sha256, checked by checkSkillEntry
// (checkSkillFile, the checks a built-in skill gets: shape, caps, Uses only tools agents can be given, no address, phone
// number or link, never a built-in id). Department and agent packs left with the agents (decided 2026-12-13), so the
// repo's packs/ folder is no longer read or checked. Reads files only: no network, no database. Exits 1 with every problem.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { OPERATOR_VERSION } from "../core/version";
import { CATALOG_CAPS } from "../core/catalog-rules";
import { checkSkillEntry, readSkillIndex, skillCatalogFile } from "../core/skill-catalog-rules";
import { BUILTIN_SKILL_FILES } from "../core/skills-catalog";
import { usableTools } from "../core/skills";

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
if (problems.length) {
  console.error(problems.map((p) => `✕ ${p}`).join("\n"));
  process.exit(1);
}
console.log(`community catalog ok (${skOk} skill${skOk === 1 ? "" : "s"}, checked by OPERATOR ${OPERATOR_VERSION})`);
