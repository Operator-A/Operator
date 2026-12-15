// Loading screens match their pages (decided 2026-12-15, docs/speed.md): `npm run check:skeletons`. Pure: no database.
// 1. Every Control Room page is named once: a page with its own matched loading screen (PAGE_SKELS), or a page that only
//    redirects (REDIRECT_ONLY, and it really only redirects).
// 2. Each matched page has a loading.tsx in its own folder that draws its skeleton from pageSkels.tsx.
// 3. The skeleton and the page's component start their outer frame with the same classes, and a page whose title is
//    fixed words shows them in both. A shared part (Settings' section heading) must be drawn by the page, and a second view
//    of the same folder (New skill, Products) is held to the same skeleton.
// 4. Loading screens read nothing: pageSkels.tsx and every loading.tsx import only React, Next's navigation hooks and the
//    skeleton modules, and never await.
// 5. The old department page's loading screen (DeptSkel) and its styles stay gone.
// 6. The rules' own helpers: functionSource and hasFrame on small samples.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { PAGE_SKELS, REDIRECT_ONLY, functionSource, hasFrame, hasTitle } from "../dashboard/skeleton-rules";

const ROOM = "app/(room)";
const read = (p: string) => readFileSync(p, "utf8");
const problems: string[] = [];

// 6. helpers
assert.equal(functionSource("export function A() { return 1; }\nexport function B() {}", "A"), "export function A() { return 1; }\n");
assert.equal(functionSource("export function A() {}", "C"), null);
assert.ok(hasFrame('<div className="dp jb">', "dp jb"));
assert.ok(hasFrame("<div className={`dp jb ov-page ${view}`}>", "dp jb ov-page"));
assert.ok(hasFrame('<div className={embed ? "jb jc-ed" : "dp jb"}>', "dp jb"));
assert.ok(!hasFrame('<div className="dp jbx">', "dp jb"), "a longer class is not the frame");
assert.ok(!hasFrame('<div className="stack">', "dp jb"));
assert.ok(hasTitle("<h1>Team</h1>", "Team") && hasTitle('<JbHead title="Team" />', "Team") && !hasTitle("<h1>{t}</h1>", "Team"));
assert.ok(hasTitle('<h1 className="h1">Activity</h1>', "Activity") && !hasTitle('<h1 className="h1">Activity log</h1>', "Activity"));
assert.ok(functionSource("export default async function P() {}\n", "P"));

// 1. every page is named once
function pages(dir: string): string[] {
  const out: string[] = [];
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) out.push(...pages(p));
    else if (f === "page.tsx") out.push(relative(ROOM, dir).split("\\").join("/"));
  }
  return out;
}
const all = pages(ROOM);
const named = [...PAGE_SKELS.map((s) => s.folder), ...REDIRECT_ONLY];
for (const f of all) {
  const n = named.filter((x) => x === f).length;
  if (n !== 1) problems.push(`app/(room)/${f}/page.tsx is named ${n} times in dashboard/skeleton-rules.ts: name it once (PAGE_SKELS or REDIRECT_ONLY).`);
}
for (const f of named) if (!all.includes(f)) problems.push(`dashboard/skeleton-rules.ts names "${f}", which has no page.tsx: take it out.`);
for (const f of REDIRECT_ONLY) {
  const p = join(ROOM, f, "page.tsx");
  if (existsSync(p) && (!/redirect\(/.test(read(p)) || /return\s*</.test(read(p)))) problems.push(`${p} is listed as redirect-only but draws something: give it a loading screen (PAGE_SKELS).`);
}

// 2-3. each matched page
const skels = read("dashboard/components/pageSkels.tsx");
for (const s of PAGE_SKELS) {
  const loading = join(ROOM, s.folder, "loading.tsx");
  if (!existsSync(loading)) { problems.push(`${loading} is missing: ${s.folder || "the Overview"} would borrow another page's loading screen.`); continue; }
  if (!new RegExp(`<${s.skel}\\b`).test(read(loading))) problems.push(`${loading} should draw ${s.skel} from dashboard/components/pageSkels.tsx.`);
  const skel = functionSource(skels, s.skel);
  if (!skel) { problems.push(`dashboard/components/pageSkels.tsx has no ${s.skel}.`); continue; }
  for (const v of [{ page: s.page, frame: s.frame, title: s.title }, ...(s.alt ? [s.alt] : [])]) {
    const [file, fn] = v.page.split(":");
    const page = existsSync(file) ? functionSource(read(file), fn) : null;
    if (!page) { problems.push(`${v.page}: no such component; fix PAGE_SKELS for ${s.folder || "the Overview"}.`); continue; }
    if (!hasFrame(page, v.frame)) problems.push(`${v.page} no longer starts with "${v.frame}": update its skeleton ${s.skel} and PAGE_SKELS together.`);
    if (!hasFrame(skel, v.frame)) problems.push(`${s.skel} should start its frame with "${v.frame}", like ${v.page}.`);
    if (v.title && !hasTitle(page.replace(/title="[^"]*"/g, ""), v.title)) problems.push(`${v.page} no longer shows "${v.title}" as its title: update ${s.skel} and PAGE_SKELS together.`);
    if (v.title && !hasTitle(skel, v.title)) problems.push(`${s.skel} should show the page's title "${v.title}".`);
  }
  if (s.via && !read(join(ROOM, s.folder, "page.tsx")).includes(s.via)) problems.push(`app/(room)/${s.folder}/page.tsx no longer draws ${s.via}: give it a skeleton of its own.`);
}

// 4. loading screens read nothing
const OK_IMPORT = /^(react|next\/navigation|@\/dashboard\/components\/(pageSkels|skeletons)|\.\.?\/(\.\.\/)*loading)$/;
function loadings(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? loadings(p) : f === "loading.tsx" ? [p] : []; });
}
for (const p of [...loadings(ROOM), "dashboard/components/pageSkels.tsx"]) {
  const src = read(p);
  for (const m of src.matchAll(/from\s+"([^"]+)"/g)) if (!OK_IMPORT.test(m[1])) problems.push(`${p} imports ${m[1]}: a loading screen reads nothing and calls nothing (docs/speed.md).`);
  if (/\bawait\b|\bfetch\(/.test(src)) problems.push(`${p} waits on something: a loading screen shows at once (docs/speed.md).`);
}

// 5. the old department frame stays gone
for (const p of ["dashboard/components/skeletons.tsx", "dashboard/components/pageSkels.tsx", join(ROOM, "loading.tsx")]) if (/DeptSkel/.test(read(p))) problems.push(`${p} still uses DeptSkel, the department page's frame; the Overview has its own (OverviewSkel).`);
if (/\.dp-skel/.test(read("app/globals.css"))) problems.push("app/globals.css still styles .dp-skel, the department page's loading frame.");

if (problems.length) { console.error(problems.map((p) => `✗ ${p}`).join("\n")); process.exit(1); }
console.log(`check:skeletons ok (${PAGE_SKELS.length} pages matched, ${REDIRECT_ONLY.length} redirects)`);
