// The job desk (picture references slice 2, docs/job-maps.md, decided 2026-12-15): what the desk takes (kind told from the
// bytes, text by its bytes and then its name's ending), its caps, where a file is kept (code's path), a step's words kept as
// Markdown, the map checker's desk ids on picture and video steps, preflight stopping a step that looks at a desk file that's
// gone, and the chat taking a video off a desk picture when it points it at a step. And the wiring: the job_desk_files table
// (a tenant table, org_rows, additive), every desk tap is owner only and logged, the desk reaches the bucket only through
// core/job-files.ts, every start reads the desk before preflight, and the gateway and integrations never import the desk (lint).
// Run: npm run check:job-desk
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DESK_CAPS, DESK_UPLOAD_TYPES, deskBadge, deskExt, deskFromWords, deskIdsOf, deskLine, deskPath, deskRoom, deskRoomWords, deskSniff, deskUploadProblem, extOf, isDeskId, isText, wordsFile } from "../core/job-desk-rules";
import { FILE_CAPS } from "../core/job-file-rules";
import { IMAGE_MODELS } from "../core/image-rules";
import { preflight, readMap, type Catalog, type JobMap } from "../core/jobmap-rules";
import { keepOwnKinds } from "../core/job-chat-rules";
import { TOOL_LIST } from "../core/tools/catalog";
import { MODEL_LIST } from "../integrations/models";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const enc = (t: string) => new TextEncoder().encode(t);

// ---- caps
assert.equal(DESK_CAPS.perJob, 30, "30 files a job, as the spec says");
assert.equal(DESK_CAPS.perOrg, 300, "300 a business");
assert.equal(DESK_CAPS.bytes, 20 * 1024 * 1024, "20 MB each");
assert.equal(DESK_CAPS.refs, FILE_CAPS.refs, "at most 4 pictures a picture step looks at, desk and earlier steps together");
assert.equal(deskRoom(29, 100), null);
assert.match(deskRoom(30, 100) ?? "", /at most 30 files/);
assert.match(deskRoom(3, 300) ?? "", /at most 300 files across every job/);
assert.equal(deskRoomWords(4), "4 of 30 files · 20 MB each at most", "the phone desk's line");

// ---- what goes on the desk: told from the bytes
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const pdf = enc("%PDF-1.7\n...");
const mp4 = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0]);
assert.deepEqual(deskSniff(png, "logo.png"), { kind: "picture", type: "image/png", ext: "png" });
assert.deepEqual(deskSniff(png, "logo.txt"), { kind: "picture", type: "image/png", ext: "png" }, "the bytes decide, not the name");
assert.deepEqual(deskSniff(pdf, "guide.pdf"), { kind: "file", type: "application/pdf", ext: "pdf" });
assert.deepEqual(deskSniff(enc("# Buyer\nBusy commuters."), "buyer.md"), { kind: "text", type: "text/markdown", ext: "md" });
assert.deepEqual(deskSniff(enc("sku,price\nA1,12"), "prices.CSV"), { kind: "text", type: "text/csv", ext: "csv" });
assert.deepEqual(deskSniff(enc("plain words"), "notes"), { kind: "text", type: "text/plain", ext: "txt" }, "text with no ending is TXT");
assert.deepEqual(deskSniff(enc("<html><script>x</script>"), "page.html"), { kind: "text", type: "text/plain", ext: "txt" }, "HTML is kept as plain text, never served as a page");
assert.equal(deskSniff(mp4, "clip.mp4"), null, "a clip is never uploaded");
assert.deepEqual(deskSniff(mp4, "clip.mp4", true)?.kind, "video", "only a run's own clip goes on the desk");
assert.equal(deskSniff(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0xff, 0xfe, 0]), "sheet.xlsx"), null, "a zip (Word, Excel) is refused for now");
assert.equal(isText(new Uint8Array([0x61, 0, 0x62])), false, "a NUL is not text");
assert.equal(isText(new Uint8Array([0xc3, 0x28])), false, "broken UTF-8 is not text");
assert.equal(isText(enc("café ☕ ok")), true);
assert.equal(isText(new Uint8Array()), false);
// a long text file cut mid-character at the check's edge is still text
const long = new Uint8Array(DESK_CAPS.textCheck + 10).fill(0x61); long.set(enc("é"), DESK_CAPS.textCheck - 1);
assert.equal(isText(long), true);
assert.equal(extOf("Brand Guide.PDF"), "pdf");
assert.equal(extOf("noend"), "");

// ---- before it is sent: size, the browser's type or the name's ending
assert.equal(deskUploadProblem(100, "image/png", "a.png"), null);
assert.equal(deskUploadProblem(100, "", "notes.md"), null, "a Markdown file with no type is taken by its ending");
assert.equal(deskUploadProblem(100, "application/vnd.ms-excel", "prices.csv"), null, "a CSV the browser calls a spreadsheet");
assert.match(deskUploadProblem(0, "image/png", "a.png") ?? "", /empty/);
assert.match(deskUploadProblem(DESK_CAPS.bytes + 1, "image/png", "a.png") ?? "", /over 20 MB/);
assert.match(deskUploadProblem(10, "image/svg+xml", "logo.svg") ?? "", /Picture, PDF, TXT, MD or CSV/, "no SVG: it can carry script");
assert.match(deskUploadProblem(10, "application/zip", "a.zip") ?? "", /Picture, PDF/);
assert.ok(!DESK_UPLOAD_TYPES.some((t) => /svg|html|zip|video/.test(t)));
assert.equal(deskExt("image/jpeg", "x.png"), "jpg", "the browser's type, checked again from the bytes");
assert.equal(deskExt("", "a.markdown"), "md");
assert.equal(deskExt("", "a"), "txt");

// ---- where it is kept: code's path, never the person's name
assert.equal(deskPath("org", "job", "id", "png"), "org/desk/job/id.png");
assert.ok(!deskPath("org", "job", "id", "png").includes(".."));

// ---- a step's words as Markdown
const w = wordsFile("Sketch the buyer", "2026-12-15T10:00", "Busy commuters, 25 to 40.");
assert.equal(w.name, "sketch-the-buyer-2026-12-15.md");
assert.equal(w.body, "# Sketch the buyer\n\nBusy commuters, 25 to 40.\n");
assert.equal(wordsFile("!!!", "", "x").name, "step.md");
assert.equal(wordsFile("A\nB", "2026-12-15", "x").body.split("\n")[0], "# A B", "a title never breaks the heading");

// ---- words on the job page
assert.equal(deskBadge({ kind: "file", type: "application/pdf" }), "PDF");
assert.equal(deskBadge({ kind: "text", type: "text/markdown" }), "MD");
assert.equal(deskBadge({ kind: "text", type: "text/csv" }), "CSV");
assert.equal(deskFromWords({ madeBy: "you", fromRun: null, kind: "picture", stepKey: null }, "40 KB", null, null), "40 KB · you");
assert.equal(deskFromWords({ madeBy: "model", fromRun: "r", kind: "picture", stepKey: "pics" }, "1 MB", "Nov 28", 7), "From run Nov 28");
assert.equal(deskFromWords({ madeBy: "model", fromRun: "r", kind: "text", stepKey: "buyer" }, "1 KB", "Dec 15", 3), "Step 3 words · run Dec 15");
assert.match(deskLine({ name: "logo.png", kind: "picture" }), /^Picture “logo\.png” from this job's desk\. Kept in OPERATOR; you see its name only\.$/);

// ---- the map: desk ids on picture and video steps
const cat: Catalog = { tools: Object.fromEntries(TOOL_LIST.map((t) => [t.id, { kind: t.kind, label: t.label }])), models: new Set(MODEL_LIST.map((m) => m.id)), images: new Set(IMAGE_MODELS.map((m) => m.id)) };
const map = (steps: unknown[]) => readMap({ title: "Ad", budgetUsd: 5, steps }, cat);
const D1 = "11111111-1111-4111-8111-111111111111", D2 = "22222222-2222-4222-8222-222222222222";
const pic = { key: "pics", title: "Make pictures", kind: "picture", model: "gpt-image-2.5-flare", instructions: "On a counter.", size: "1024x1024", count: 2, waitsOn: [] };
const vid = { key: "vid", title: "Make a clip", kind: "video", model: "gen4_turbo", seconds: 5, instructions: "Slow push in." };
const m1 = map([{ ...pic, desk: [D1, "../../etc", D1, 7, D2] }]);
assert.deepEqual(m1.problems, []);
assert.deepEqual((m1.map.steps[0] as { desk?: string[] }).desk, [D1, D2], "only well-formed ids, once each");
assert.ok(!("desk" in map([pic]).map.steps[0]), "no desk key when it looks at none");
assert.match(map([{ ...pic, desk: [D1, D2, "33333333-3333-4333-8333-333333333333", "44444444-4444-4444-8444-444444444444", "55555555-5555-4555-8555-555555555555"] }]).problems.join(" "), /4 desk pictures at most/);
const v1 = map([{ ...vid, from: "", fromDesk: D1 }]);
assert.deepEqual(v1.problems, [], "a video may start from a desk picture with no step above");
assert.ok(v1.map.steps[0].kind === "video" && v1.map.steps[0].fromDesk === D1 && v1.map.steps[0].from === "" && v1.map.steps[0].waitsOn.length === 0);
assert.match(map([{ ...vid, from: "" }]).problems.join(" "), /earlier step or desk picture it starts from/);
assert.match(map([{ ...vid, fromDesk: "not-an-id" }]).problems.join(" "), /earlier step or desk picture/, "a bad desk id is no start");
assert.deepEqual(deskIdsOf({ kind: "picture", desk: [D1] }), [D1]);
assert.deepEqual(deskIdsOf({ kind: "video", fromDesk: D2 }), [D2]);
assert.deepEqual(deskIdsOf({ kind: "model" }), []);
assert.ok(isDeskId(D1) && !isDeskId("D1") && !isDeskId(42));

// ---- preflight: a desk file that's gone stops the run before it starts
const saved = (m: JobMap): JobMap => ({ ...m, steps: m.steps.map((s, i) => ({ ...s, doer: `s_t${i}` })) });
const facts = { modelsReady: new Set<string>(), connected: new Set<string>(), realRunsOn: true, picturesReady: new Set(["gpt-image-2.5-flare"]), videosReady: new Set(["gen4_turbo"]) };
const pm = saved(m1.map);
assert.deepEqual(preflight(pm, { ...facts, desk: new Map([[D1, "picture"], [D2, "picture"]]) }, true, cat), []);
const gone = preflight(pm, { ...facts, desk: new Map([[D1, "picture"]]) }, true, cat);
assert.equal(gone.length, 1);
assert.equal(gone[0].why, "Step 1 looks at a desk file that's gone. Pick another on Edit map.", "the spec's words");
assert.equal(gone[0].fix.href, "edit");
assert.equal(preflight(pm, { ...facts, desk: new Map([[D1, "picture"], [D2, "file"]]) }, true, cat).length, 1, "a desk PDF isn't a picture to look at");
assert.deepEqual(preflight(pm, facts, true, cat), [], "no desk known, no check (before the migration)");
assert.equal(preflight(saved(v1.map), { ...facts, desk: new Map() }, true, cat)[0]?.why, "Step 1 looks at a desk file that's gone. Pick another on Edit map.");

// ---- the chat: pointing a video at a step takes it off its desk picture; the desk stays the owner's on a picture step
const base: JobMap = { title: "Ad", why: "", budgetUsd: 5, steps: [{ key: "up", title: "Upload", kind: "you", ask: "file", options: [], unit: "", goesIn: "", comesOut: "", doneWhen: "", waitsOn: [] }, { ...(m1.map.steps[0]), key: "pics" }, { ...v1.map.steps[0], key: "vid" }] } as unknown as JobMap;
const kept = keepOwnKinds(base, base, { steps: [{ key: "vid", from: "up" }, { key: "pics", desk: [], waitsOn: ["up"] }] });
const kv = kept.steps.find((s) => s.key === "vid")!;
assert.ok(kv.kind === "video" && kv.from === "up" && !kv.fromDesk && kv.waitsOn.join() === "up");
const kp = kept.steps.find((s) => s.key === "pics")!;
assert.ok(kp.kind === "picture" && kp.desk?.join() === [D1, D2].join(), "the chat can't change which desk pictures a step looks at");

// ---- wiring
const mig = read("supabase/migrations/20270312090000_job_desk_files.sql");
assert.match(mig, /create table job_desk_files \(/);
assert.match(mig, /org_id uuid not null references orgs\(id\)/);
assert.match(mig, /job_id uuid not null references job_maps\(id\) on delete cascade/);
assert.match(mig, /enable row level security/);
assert.match(mig, /create policy org_rows on job_desk_files/);
assert.match(mig, /bytes <= 20971520/);
assert.doesNotMatch(mig, /expires_at/, "kept until taken off");
assert.doesNotMatch(mig, /^\s*(drop|delete from|truncate|alter table (?!job_desk_files))/im, "additive only");
assert.match(read("core/tenancy.ts"), /"job_desk_files"/);
const desk = read("core/job-desk.ts");
assert.match(desk, /^import "server-only";/);
assert.doesNotMatch(desk, /storage\.from|JOB_FILES_BUCKET|getPublicUrl/, "the desk reaches the bucket only through core/job-files.ts");
assert.match(desk, /uploadSlotAt\(deskPath\(await orgId\(\), jobId, id, ext\)\)/, "code picks the upload's path: the business, the desk, the job, a new id");
assert.match(desk, /const kind = deskSniff\(bytes, name\);/, "an upload is checked again from its bytes");
assert.match(desk, /if \(why \|\| !kind\) \{ await removeFiles\(\[path\]\);/, "an upload that fails its check is deleted");
assert.match(desk, /copyFile\(String\(f\.path\), path\)/, "a run's file goes on the desk as a copy");
assert.match(read("core/job-files.ts"), /createSignedUrls\(\[\.\.\.new Set\(paths\)\], FILE_CAPS\.linkMinutes \* 60\)/, "desk files are shown only on short signed links");
const acts = read("dashboard/jobmapActions.ts");
for (const name of ["startDeskUpload", "finishDeskUpload", "putFileOnDesk", "putStepWordsOnDesk", "takeDeskFileOff"]) {
  const body = acts.slice(acts.indexOf(`export async function ${name}(`), acts.indexOf("\n}", acts.indexOf(`export async function ${name}(`)));
  assert.match(body, /await asRole\("owner"\)/, `${name} is owner only`);
  if (name !== "startDeskUpload") assert.match(body, /await audit\(me, "desk_/, `${name} is logged on Audit`);
}
const jm = read("core/jobmaps.ts");
assert.match(jm, /const desk = usesDesk \? await deskKinds\(jobId\) : null;\n  const problems = preflight\(map, \{ \.\.\.facts, \.\.\.\(usesDesk \? \{ desk: desk \?\? new Map\(\) \} : \{\}\) \}/, "every start (by hand or on schedule) checks the desk");
assert.match(jm, /deskFilesById\(run\.job_id, s\.desk \?\? \[\]\)/, "a picture step's desk pictures are this job's own");
assert.match(jm, /deskFilesById\(run\.job_id, \[s\.fromDesk\]\)/);
assert.match(read("eslint.config.mjs"), /"\*\*\/core\/job-desk", "\*\*\/core\/job-desk-rules"/, "the gateway and integrations never import the desk");
const ui = read("dashboard/components/jobDesk.tsx");
assert.doesNotMatch(ui, /router\.refresh|useRouter/, "the page redraws from the action, never a refresh");
assert.match(read("dashboard/components/jobs.tsx"), /const putting = owner && !!run/, "only the owner sees Put on desk");

console.log("check:job-desk ok");
