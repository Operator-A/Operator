// The community packs repo's check (packs slice 7, docs/packs.md): `npm run -s packs:community -- <dir>`, where <dir>
// is a checkout of Operator-A/packs. Its pull request checks run this, so a community pack passes exactly the code
// OPERATOR runs before it offers one (core/pack-catalog-rules.ts: readIndex, then checkEntry, which is checkPack, the
// same checks as an upload). Every file in packs/ must be listed in index.json with its sha256, and every listed file
// must be there. Community skills (skills library slice 3) get the same: every file in skills/ listed in index.json's
// skills list with its sha256, checked by checkSkillEntry (checkSkillFile, the checks a built-in skill gets: shape, caps,
// Uses only tools agents can be given, no address, phone number or link, never a built-in id). Reads files only: no
// network, no database. Exits 1 with every problem listed.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { PACKS } from "../core/packs";
import { OPERATOR_VERSION } from "../core/version";
import { CATALOG_CAPS, catalogFile, checkEntry, readIndex, sha256 } from "../core/pack-catalog-rules";
import { checkSkillEntry, readSkillIndex, skillCatalogFile } from "../core/skill-catalog-rules";
import { BUILTIN_SKILL_FILES } from "../core/skills-catalog";
import { usableTools } from "../core/skills";

const dir = process.argv[2];
if (!dir || !existsSync(join(dir, "index.json"))) {
  console.error("Usage: npm run -s packs:community -- <checkout of Operator-A/packs> (it needs an index.json)");
  process.exit(2);
}
const problems: string[] = [];
const idx = readIndex(readFileSync(join(dir, "index.json"), "utf8"));
problems.push(...idx.problems.map((p) => `index.json: ${p}`));
const listed = new Set(idx.entries.map((e) => catalogFile(e.id)));
const files = existsSync(join(dir, "packs")) ? readdirSync(join(dir, "packs")).filter((f) => f.endsWith(".json")).map((f) => `packs/${f}`) : [];
for (const f of files) {
  if (listed.has(f)) continue;
  const text = readFileSync(join(dir, f), "utf8");
  problems.push(`${f} isn’t in index.json. Run \`node scripts/index.mjs\` in the packs repo, or add it with sha256 ${sha256(text)}`);
}
let ok = 0;
for (const e of idx.entries) {
  const f = join(dir, catalogFile(e.id));
  if (!existsSync(f)) { problems.push(`${e.id}: index.json lists ${catalogFile(e.id)}, which isn’t there`); continue; }
  const c = checkEntry(e, readFileSync(f, "utf8"), OPERATOR_VERSION, PACKS.map((p) => p.id));
  if ("ok" in c) { ok++; console.log(`✓ ${e.id}: ${c.ok.pack.kind} pack, version ${c.ok.pack.version}, by ${c.ok.pack.author}`); }
  else problems.push(...c.problems);
}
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
console.log(`community packs ok (${ok} pack${ok === 1 ? "" : "s"}, ${skOk} skill${skOk === 1 ? "" : "s"}, checked by OPERATOR ${OPERATOR_VERSION})`);
