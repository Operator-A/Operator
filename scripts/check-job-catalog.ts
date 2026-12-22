// Community jobs (docs/job-maps.md, decided 2026-12-13): a job file is checked like the job editor's own map (readMap
// against the catalog, no problems, no step dropped), holds no doer, teammate or schedule, no address, phone number or link
// anywhere, keeps its words within caps (refused, never cut), and is offered only when it matches its sha256 in index.json,
// is the id and version listed and isn't a built-in id; index.json's jobs list is read line by line; an exported job leaves
// out what belongs to the business and reads back as a valid file; and the wiring: community jobs are read through one catalog
// fetch (GET only, no redirects, a size cap, once an hour), only through findLibraryJob by id, setup's pick stays built in,
// using one only opens the editor, the packs repo's check covers jobs, and the gateway and integrations never read them.
// Run: npm run check:job-catalog
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JOB_FILE_CAPS, checkJobEntry, checkJobFile, jobCatalogFile, jobFileFor, jobIdFromTitle, readJobIndex, sharedLine, type JobEntry } from "../core/job-catalog-rules";
import { sha256 } from "../core/catalog-rules";
import { LIBRARY, libraryMap } from "../core/job-library";
import { readLibraryId } from "../core/job-library-rules";
import { JOBMAP_CAPS, readMap, type Catalog } from "../core/jobmap-rules";
import { TOOL_LIST } from "../core/tools/catalog";
import { MODEL_LIST } from "../integrations/models";
import { IMAGE_MODELS } from "../core/image-rules";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const cat: Catalog = { tools: Object.fromEntries(TOOL_LIST.filter((t) => t.group !== "desk").map((t) => [t.id, { kind: t.kind === "action" && t.agents !== "granted" ? "action_fixed" : t.kind, label: t.label }])), models: new Set(MODEL_LIST.map((m) => m.id)), images: new Set(IMAGE_MODELS.map((m) => m.id)) };
const V = "0.1.0";

const good = () => ({
  id: "check-live-discount-codes", kind: "job", version: 1, author: "OPERATOR community", license: "AGPL-3.0-only", needs_operator: "0.1.0",
  department: "Store", title: "Check live discount codes", blurb: "Lists the live codes worth a look.", why: "Old codes keep working after a promotion ends.", budgetUsd: 1,
  steps: [
    { key: "read_codes", kind: "model", model: "claude-haiku-5-5", shape: "list", title: "Read the live codes", tools: ["shopify_discount_codes"], waitsOn: [], doneWhen: "There is a list", instructions: "List the active codes, copied exactly." },
    { key: "decide", kind: "you", ask: "pick", title: "Decide", options: ["Leave them", "I'll change some"], waitsOn: ["read_codes"], doneWhen: "You picked" },
  ] as Record<string, unknown>[],
});
const probs = (x: unknown) => { const c = checkJobFile(x, cat, V); return "problems" in c ? c.problems.join(" | ") : ""; };

// ---- a good file
const ok = checkJobFile(good(), cat, V);
assert.ok("ok" in ok, probs(good()));
if (!("ok" in ok)) throw new Error("ok");
assert.equal(ok.ok.author, "OPERATOR community");
assert.equal(ok.ok.steps.length, 2);
const m = readMap(libraryMap({ ...ok.ok }), cat);
assert.deepEqual(m.problems, []);
assert.equal(m.map.start?.type, "button", "a community job starts by hand");
assert.ok(m.map.steps.every((s) => !("doer" in s) || !s.doer), "and has no doer until the owner's save");

// ---- refusals
const w = (f: (x: ReturnType<typeof good>) => void) => { const x = good(); f(x); return probs(x); };
assert.match(probs(null), /a job file is an object/);
assert.match(w((x) => { x.id = "Bad_Id"; }), /id: 2 to 41/);
assert.match(w((x) => { (x as Record<string, unknown>).kind = "skill"; }), /kind: job/);
assert.match(w((x) => { x.version = 0; }), /version/);
assert.match(w((x) => { x.author = "sam@example.org"; }), /author/);
assert.match(w((x) => { x.license = "?"; }), /license/);
assert.match(w((x) => { x.needs_operator = "9.0.0"; }), /needs OPERATOR 9\.0\.0 or newer/);
assert.match(w((x) => { (x as Record<string, unknown>).start = { type: "schedule" }; }), /not: start/, "a shared job never carries a schedule");
assert.match(w((x) => { x.title = "x".repeat(81); }), /title: at most 80/, "over a cap is refused, never cut");
assert.match(w((x) => { x.blurb = ""; }), /blurb: say it in words/);
assert.match(w((x) => { x.budgetUsd = JOBMAP_CAPS.budgetUsd.start + 1; }), /budgetUsd/);
assert.match(w((x) => { x.steps = []; }), /at least one step/);
assert.match(w((x) => { x.steps = Array.from({ length: JOB_FILE_CAPS.steps + 1 }, (_, i) => ({ key: `s${i}`, kind: "you", ask: "done", title: `Step ${i}`, waitsOn: [] })); }), /at most 20/);
for (const k of ["doer", "doerB", "teammate", "brief"]) assert.match(w((x) => { x.steps[0][k] = "s_aaaaaaaaaaaa"; }), new RegExp(`never names ${k}`), `${k} belongs to the business that saves it`);
assert.match(w((x) => { x.steps[0].instructions = "Then email them at sam@example.org"; }), /email address, a phone number or a link/);
assert.match(w((x) => { x.steps[1].options = ["Call 555-123-4567", "No"]; }), /phone number or a link/, "every string is looked at, options too");
assert.match(w((x) => { x.why = "See https://example.org first."; }), /link/);
assert.match(w((x) => { x.steps[0].tools = ["not_a_tool"]; }), /./, "only tools in the catalog");
const fixed = TOOL_LIST.find((t) => t.kind === "action" && t.agents !== "granted");
if (fixed) assert.ok(w((x) => { x.steps[0] = { ...x.steps[0], kind: "action", action: fixed.id }; }).length > 0, "never an action only named agents may hold");
assert.ok(w((x) => { x.steps[0].model = "made-up-model"; }).length > 0, "only models OPERATOR knows");

// ---- the index and entries
const text = JSON.stringify(good(), null, 2);
const entry: JobEntry = { id: "check-live-discount-codes", version: 1, sha256: sha256(text), merged: "2026-12-13", pr: 8 };
const ent = checkJobEntry(entry, text, cat, V, LIBRARY.map((j) => j.id));
assert.ok("ok" in ent);
if ("ok" in ent) { assert.deepEqual(ent.ok.from, { author: "OPERATOR community", merged: "2026-12-13", pr: 8 }); assert.ok(!("author" in ent.ok)); }
assert.match(JSON.stringify(checkJobEntry({ ...entry, sha256: "0".repeat(64) }, text, cat, V, [])), /doesn’t match its sha256/, "only what was reviewed");
assert.match(JSON.stringify(checkJobEntry(entry, text, cat, V, ["check-live-discount-codes"])), /a built-in job has that id/);
assert.match(JSON.stringify(checkJobEntry({ ...entry, version: 2 }, text, cat, V, [])), /version 1, not 2/);
const other = JSON.stringify({ ...good(), id: "another-job" });
assert.match(JSON.stringify(checkJobEntry({ ...entry, sha256: sha256(other) }, other, cat, V, [])), /its id is another-job/);
const big = JSON.stringify({ ...good(), pad: "x".repeat(JOB_FILE_CAPS.fileBytes) });
assert.match(JSON.stringify(checkJobEntry({ ...entry, sha256: sha256(big) }, big, cat, V, [])), /at most 40 KB/);
assert.equal(jobCatalogFile("weekly-site-visits"), "jobs/weekly-site-visits.json");
const idx = readJobIndex(JSON.stringify({ packs: [], skills: [], jobs: [entry, entry, { id: "Bad" }, { ...entry, id: "x-y", sha256: "nope" }, { ...entry, id: "a-b", merged: "yesterday" }] }), 100_000);
assert.equal(idx.entries.length, 1);
assert.equal(idx.problems.length, 4);
assert.deepEqual(readJobIndex(JSON.stringify({ packs: [] }), 100_000), { entries: [], problems: [] }, "no jobs list: no community jobs");
assert.match(readJobIndex("{", 100_000).problems[0], /isn’t JSON/);
assert.match(readJobIndex("x".repeat(200), 100).problems[0], /at most/);
assert.equal(sharedLine({ author: "Sam", merged: "2026-12-13", pr: 8 }), "Shared by Sam · Merged Dec 13, pull request #8");
assert.equal(sharedLine({ author: "Sam", merged: null, pr: null }), "Shared by Sam · From Operator-A/packs");
assert.equal(readLibraryId("check-live-discount-codes"), "check-live-discount-codes", "a community id is an id a link can carry");
assert.equal(readLibraryId("product_pages"), "product_pages");
assert.equal(readLibraryId("../x"), null);
assert.equal(readLibraryId("-x"), null);

// ---- export: what belongs to the business is left out, and it reads back as a file
const saved = { title: "Check live discount codes", why: "Old codes keep working after a promotion ends. This reads them weekly.", department: "", budgetUsd: 12,
  steps: [{ ...good().steps[0], doer: "s_aaaaaaaaaaaa", teammate: "s_bbbbbbbbbbbb", brief: "x", check: false }, { ...good().steps[1] }] };
const ex = jobFileFor(saved, { appVersion: V, author: "Sam" });
assert.equal(ex.id, "check-live-discount-codes");
assert.equal(ex.department, "Other");
assert.equal(ex.budgetUsd, JOBMAP_CAPS.budgetUsd.start, "budget brought inside a shared job's cap");
assert.equal(ex.blurb, "Old codes keep working after a promotion ends.");
const exSteps = ex.steps as Record<string, unknown>[];
for (const k of ["doer", "teammate", "brief", "check"]) assert.ok(!(k in exSteps[0]), `export leaves out ${k}`);
assert.ok(!("start" in ex), "and the schedule");
assert.ok("ok" in checkJobFile(ex, cat, V), "an exported job reads back as a valid file");
assert.equal(jobFileFor(saved, { appVersion: V }).author, "Your name");
assert.equal(jobIdFromTitle("Write product pages!"), "write-product-pages");
assert.equal(jobIdFromTitle("1 thing"), "job-1-thing");
// every built-in job exports to a file that passes
for (const j of LIBRARY) {
  const rm = readMap(libraryMap(j), cat).map;
  const f = jobFileFor({ ...rm, department: rm.department ?? "", steps: rm.steps as unknown as Record<string, unknown>[] }, { appVersion: V, author: "Sam" });
  const c = checkJobFile(f, cat, V);
  assert.ok("ok" in c, `${j.id} exports to a valid file: ${"problems" in c ? c.problems.join("; ") : ""}`);
}

// ---- wiring
const rd = read("core/jobs-catalog.ts");
assert.match(rd, /^import "server-only";/);
assert.match(rd, /catalogText\(/, "read through the one catalog fetch");
const cf = read("core/catalog-fetch.ts");
assert.match(cf, /^import "server-only";/);
assert.match(cf, /redirect: "error"/);
assert.match(cf, /method: "GET"/);
assert.match(rd, /checkJobEntry\(e, t, cat, OPERATOR_VERSION, ids\)/, "checked again in code before it is offered");
assert.match(rd, /CATALOG_CAPS\.everyMs/);
assert.doesNotMatch(rd, /method: "POST"|db\(\)|insert\(|update\(/, "reading the catalog changes nothing");
const lib = read("dashboard/library.ts");
assert.match(lib, /findLibraryJob\(id\)/);
assert.match(read("app/(room)/jobs/new/page.tsx"), /await findLibraryJob\(from\)/, "using one only opens the editor");
assert.match(read("app/(room)/jobs/new/page.tsx"), /if \(!atLeast\(me\.role, "owner"\)\) redirect/);
assert.match(read("app/start/page.tsx"), /libraryCards\(undefined, false\)/, "setup offers built-in jobs only");
assert.match(read("dashboard/setupActions.ts"), /libraryJob\(readLibraryId/, "and its pick is checked against the built-in library");
assert.match(read("scripts/check-community-packs.ts"), /checkJobEntry\(/, "the packs repo's check covers jobs");
assert.match(read("eslint.config.mjs"), /"\*\*\/core\/job-catalog-rules"/);
assert.match(read("dashboard/components/jobs.tsx"), /\{owner && \(\(\) => \{\n\s+const file = jobFileFor/, "Export is the owner's");
assert.match(read("docs/job-maps.md"), /## Community jobs/);
assert.match(read("CLAUDE.md"), /community jobs \(Operator-A\/packs `jobs\/`/);

console.log("check:job-catalog ok");
