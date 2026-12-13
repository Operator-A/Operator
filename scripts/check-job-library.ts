// The job library (docs/job-maps.md, jobs slice 4a, decided 2026-12-13): every built-in job reads through readMap with no
// problems against the real catalog, names only read tools and actions any agent may be given, starts by hand, is
// generic (no links, addresses or business names) and has a unique id; what a job needs and whether it fits; the
// department groups and setup's picks; and the wiring: using a job only opens the editor (nothing saved or granted), the
// setup pick checks the id against the library in code, and the New job page is owner only.
// Run: npm run check:job-library
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { LIBRARY, libraryJob, libraryMap, libraryTools } from "../core/job-library";
import { byDepartment, firstPicks, fits, needsOf, readLibraryId, squaresOf, type ConnTools, type LibraryCard } from "../core/job-library-rules";
import { JOBMAP_CAPS, readMap, type Catalog } from "../core/jobmap-rules";
import { TOOL_LIST } from "../core/tools/catalog";
import { MODEL_LIST } from "../integrations/models";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const cat: Catalog = { tools: Object.fromEntries(TOOL_LIST.filter((t) => t.group !== "desk").map((t) => [t.id, { kind: t.kind === "action" && t.agents !== "granted" ? "action_fixed" : t.kind, label: t.label }])), models: new Set(MODEL_LIST.map((m) => m.id)) };

// every library job is a map the editor would save as it is
assert.ok(LIBRARY.length >= 6, "about six jobs to start");
assert.equal(new Set(LIBRARY.map((j) => j.id)).size, LIBRARY.length, "ids are unique");
for (const j of LIBRARY) {
  assert.equal(readLibraryId(j.id), j.id, `${j.id}: an id a link can carry`);
  assert.ok(j.version >= 1);
  assert.ok(j.title && j.blurb && j.why && j.department, `${j.id}: words for its card and page`);
  assert.ok(j.budgetUsd > 0 && j.budgetUsd <= JOBMAP_CAPS.budgetUsd.max, `${j.id}: budget inside the cap`);
  const { map, problems } = readMap(libraryMap(j), cat);
  assert.deepEqual(problems, [], `${j.id}: ${problems.join("; ")}`);
  assert.equal(map.steps.length, j.steps.length, `${j.id}: no step dropped`);
  assert.equal(map.start?.type, "button", `${j.id}: starts by hand`);
  for (const s of map.steps) {
    if (s.kind === "model" || s.kind === "action") {
      assert.ok(!s.doer && !s.teammate, `${j.id}: a library step carries no doer; only the owner's save makes one`);
      for (const t of s.tools) assert.ok(["read", "calculate"].includes(cat.tools[t]?.kind ?? ""), `${j.id}: ${t} only reads`);
      if (s.kind === "action") assert.equal(cat.tools[s.action]?.kind, "action", `${j.id}: ${s.action} is an action any agent may be given`);
    }
  }
  for (const t of libraryTools(j)) assert.ok(cat.tools[t], `${j.id}: ${t} is in the catalog`);
  const words = JSON.stringify(j);
  assert.ok(!/https?:|www\.|@[a-z]/i.test(words), `${j.id}: no links or addresses`);
  assert.ok(!/\bcheck it first\b/i.test(words) && !JSON.stringify(j.steps).includes('"check":true'), `${j.id}: Check it first stays the owner's choice`);
}
assert.equal(libraryJob("nope"), undefined);
assert.equal(readLibraryId("../x"), null); assert.equal(readLibraryId("A b"), null); assert.equal(readLibraryId(3), null);

// what a job needs, from the connections the editor shows
const conns: ConnTools[] = [
  { id: "shopify", name: "Shopify", connected: true, reads: [{ id: "shopify_product_copy" }, { id: "product_facts" }], writes: [{ id: "shopify_copy" }] },
  { id: "klaviyo", name: "Klaviyo", connected: false, reads: [{ id: "klaviyo_lists" }], writes: [{ id: "klaviyo_campaign_draft" }] },
];
assert.deepEqual(needsOf(["shopify_product_copy", "handbook", "shopify_copy", "product_facts"], conns), [{ id: "shopify", name: "Shopify", connected: true }], "one need per connection; the handbook is always there");
const email = needsOf(["shopify_product_copy", "klaviyo_lists", "klaviyo_campaign_draft"], conns);
assert.deepEqual(email.map((n) => n.id), ["shopify", "klaviyo"]);
assert.ok(!fits(email)); assert.ok(fits([])); assert.ok(fits(needsOf(["handbook"], conns)));

// squares: every tool step starts at Ask me, so it reads as a check
const pp = readMap(libraryMap(libraryJob("product_pages")!), cat).map;
assert.deepEqual(squaresOf(pp), ["ai", "you", "ai", "ai", "check", "you"]);

// groups A to Z, fitting jobs first; setup's picks
const card = (id: string, department: string, ok: boolean, missing = 0): LibraryCard => ({ id, title: id, blurb: "", department, squares: [], steps: 1, fits: ok, needs: Array.from({ length: missing }, (_, i) => ({ id: `c${i}`, name: `C${i}`, connected: false })) });
const cards = [card("a", "Store", false, 1), card("b", "Money", true), card("c", "Store", true), card("d", "Marketing", false, 2)];
assert.deepEqual(byDepartment(cards).map((g) => [g.name, g.cards.map((c) => c.id)]), [["Marketing", ["d"]], ["Money", ["b"]], ["Store", ["c", "a"]]]);
assert.deepEqual(firstPicks(cards).map((c) => c.id), ["b", "c"], "only jobs that fit, in library order");
assert.deepEqual(firstPicks([card("x", "S", false, 2), card("y", "S", false, 1)], 1).map((c) => c.id), ["y"], "none fit: the ones that need the least");

// wiring
const lib = read("core/job-library.ts");
assert.ok(!/from "@\/core\/jobmaps"|saveJob|settleDoers|db\(|callWriteTool|trust/.test(lib), "the library is words: it saves, grants and reads nothing");
const page = read("app/(room)/jobs/new/page.tsx");
assert.ok(/atLeast\(me\.role, "owner"\)\) redirect/.test(page), "New job is owner only");
assert.ok(/readLibraryId\(q\.from\)/.test(page) && /readMap\(libraryMap\(lib\)/.test(page), "a library job opens through readMap, from the library in code");
assert.ok(!/saveJobMap|saveJob\(/.test(page), "opening a library job saves nothing");
const setup = read("dashboard/setupActions.ts");
assert.ok(/libraryJob\(readLibraryId\(to\.slice\(4\)\)/.test(setup), "setup's pick is checked against the library");
assert.ok(/export async function setupFirstJob[\s\S]{0,200}asRole\("owner"\)/.test(setup), "only the owner finishes setup");
assert.ok(existsSync(new URL("../app/(room)/jobs/library/[id]/page.tsx", import.meta.url)), "a library job has its own page");
assert.ok(/readLibraryId\(id\)/.test(read("app/(room)/jobs/library/[id]/page.tsx")));
assert.ok(/job library/i.test(read("docs/job-maps.md")), "docs/job-maps.md describes the library");

console.log("check:job-library ok");
