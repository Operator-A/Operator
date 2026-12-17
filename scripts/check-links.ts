// Every link in OPERATOR goes to a page that exists (decided 2026-12-13, when agent, department, company, goal and Ask
// pages went with the clean slate): each "/<first part>" address written in app/, dashboard/ or core/ must name a
// folder under app/. An outside service's own paths (an API's "/lists") live only in the files named below.
// Pure: no database, no network. Run: npm run check:links
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

// files that hold an outside service's API paths, not OPERATOR addresses
const OUTSIDE_PATHS = new Set(["core/mailchimp-rules.ts", "core/instagram-rules.ts", "core/tiktok-rules.ts"]);

const routes = new Set<string>();
const top = (dir: string) => {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (!statSync(p).isDirectory()) continue;
    if (n.startsWith("(")) top(p);
    else if (!n.startsWith("_")) routes.add(n);
  }
};
top("app");
assert.ok(routes.has("jobs") && routes.has("activity") && routes.has("inbox"), "the live pages are found");

const files: string[] = [];
const walk = (dir: string) => {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|tsx)$/.test(n)) files.push(p);
  }
};
for (const d of ["app", "dashboard", "core"]) walk(d);

const ADDRESS = /(?:["'`]|\$\{origin\})\/([a-z][a-z-]*)(?=[/?#"'`$])/g;
const bad: string[] = [];
for (const f of files) {
  if (OUTSIDE_PATHS.has(f)) continue;
  readFileSync(f, "utf8").split("\n").forEach((line, i) => {
    for (const m of line.matchAll(ADDRESS)) if (!routes.has(m[1])) bad.push(`${f}:${i + 1} /${m[1]}`);
  });
}
assert.deepEqual(bad, [], `links to pages that don't exist:\n${bad.join("\n")}`);

// the removed pages stay removed, and a link about an agent opens its runs
for (const gone of ["agents", "dept", "company", "goals", "ask", "projects", "chains", "proposals"]) assert.ok(!routes.has(gone), `/${gone} is gone`);
assert.ok(!existsSync("dashboard/company-rules.ts") && !existsSync("dashboard/agent-page-rules.ts"), "the old page helpers are gone");
assert.match(readFileSync("dashboard/agent-href.ts", "utf8"), /`\/activity\?q=\$\{encodeURIComponent\(agentId\)\}`/, "an agent's link opens its runs on Activity");

console.log("check:links ok");
