// Open source (LICENSE, CONTRIBUTING.md): `npm run check:open-core`. Pure: reads files only.
// OPERATOR is one AGPL-3.0 app (decided 2026-12-15): ee/ was folded into it, so there is no paid layer, no second
// license, no edition switch and no extension slots. A deployment that hosts many businesses is told only by
// OPERATOR_ADMIN_ORG_ID (core/admin-org.ts).
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const SKIP = new Set(["node_modules", ".next", ".git", ".schemas"]);
const files: string[] = [];
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|tsx|mjs|js|json|ya?ml)$/.test(name) || name === "Dockerfile") files.push(p);
  }
};
walk(".");

assert.ok(!existsSync("ee"), "ee/ is gone: everything it held is part of the AGPL app");
for (const gone of ["core/extensions.ts", "core/extension-types.ts", "core/extensions", "docs/extensions.md"]) assert.ok(!existsSync(gone), `${gone} is gone: there are no extension slots`);
const SELF = "scripts/check-open-core.ts";
for (const f of files) {
  if (f === SELF) continue;
  const s = readFileSync(f, "utf8");
  assert.doesNotMatch(s, /(from\s+|import\s*\(\s*|require\(\s*)["'](@\/ee\/|(\.\.?\/)+ee\/)/, `${f} imports ee/, which is gone`);
  assert.doesNotMatch(s, /operator-extensions|OPERATOR_EDITION/, `${f} names the old edition switch`);
}
assert.doesNotMatch(readFileSync(".github/CODEOWNERS", "utf8"), /^\/ee\//m, "CODEOWNERS names no ee/");

assert.match(readFileSync("LICENSE", "utf8"), /^GNU AFFERO GENERAL PUBLIC LICENSE\nVersion 3, 19 November 2007/);
for (const doc of ["CONTRIBUTING.md", "CODE_OF_CONDUCT.md", "SECURITY.md", "CLA.md", ".github/CODEOWNERS", ".github/workflows/ci.yml"]) assert.ok(existsSync(doc), `${doc} is there`);
for (const doc of ["README.md", "CONTRIBUTING.md"]) assert.doesNotMatch(readFileSync(doc, "utf8"), /\bee\/|commercial license|paid layer|cloud edition/i, `${doc} says OPERATOR is one open-source app`);
console.log(`check:open-core ok (${files.length} files; no ee/, no edition switch)`);
