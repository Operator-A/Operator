// Connector icons on each job step (job pages on phone slice 1, decided 2026-12-15): `npm run check:step-marks`.
// Pure: a step's marks come from the profiles in code (the catalog's tools, hosted tool ids, the action's server and the
// model's maker), each connection once, reads first; a step with no connection has none; a tool on a server the owner
// added has no mark; and the job page draws them on a phone row (number, name, who, level, marks, chevron) whose details
// open on a tap, with Practice run and Run it held at the bottom. No database, no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { markOfModel, markOfTool, stepMarks, stepsMarks } from "../dashboard/step-marks";
import { hostedToolId } from "../core/hosted-tool-rules";
import type { JobStep } from "../core/jobmap-rules";

const base = { goesIn: "", comesOut: "", doneWhen: "x", waitsOn: [] as string[] };
const names = (ms: { name: string }[]) => ms.map((m) => m.name);

// a model step reading Mercury twice: one Mercury mark, and Claude's mark for a Claude model
const read = stepMarks({ ...base, key: "a", title: "Read", kind: "model", model: "claude-haiku-5-5", instructions: "", shape: "list", tools: ["mercury_charges", "mercury_categories"] } as JobStep);
assert.deepEqual(names(read.tools), ["Mercury"], "each connection once");
assert.equal(read.model?.name, "Claude", "a Claude model shows Claude's mark");
assert.equal(read.byTool.mercury_charges?.name, "Mercury", "each read has its own mark");

// an action step: its reads, then the server it acts on (QuickBooks once)
const act = stepMarks({ ...base, key: "b", title: "Move", kind: "action", model: "claude-sonnet-5-5", instructions: "", tools: ["mercury_charges", "quickbooks_uncategorized"], action: "quickbooks_categorize_expense" } as JobStep);
assert.deepEqual(names(act.tools), ["Mercury", "QuickBooks"], "reads first, then the action's connection, each once");
const actOnly = stepMarks({ ...base, key: "c", title: "Move", kind: "action", model: "claude-sonnet-5-5", instructions: "", tools: [], action: "quickbooks_categorize_expense" } as JobStep);
assert.deepEqual(names(actOnly.tools), ["QuickBooks"], "an action with no reads still shows what it acts on");

// steps with no connection and no model
const you = stepMarks({ ...base, key: "d", title: "Look", kind: "you", ask: "done", options: [], unit: "" } as JobStep);
assert.deepEqual(you, { tools: [], byTool: {}, model: null }, "your own step has no marks");
const code = stepMarks({ ...base, key: "e", title: "Sum", kind: "code", op: "add", a: { value: 1 }, b: { value: 2 } } as unknown as JobStep);
assert.equal(code.model, null, "a code step has no model");
assert.equal(stepMarks({ ...base, key: "f", title: "Ask", kind: "claude", task: "t1" } as JobStep).model?.name, "Claude", "a Claude task step shows Claude");

// picture and video steps show their maker (ChatGPT's OpenAI, Runway) as the model and as the service they use
const pic = stepMarks({ ...base, key: "g", title: "Pictures", kind: "picture", model: "gpt-image-2.5-flare" } as unknown as JobStep);
assert.equal(pic.model?.name, "OpenAI"); assert.equal(pic.model?.kind, "glyph", "OpenAI draws its mark, not a letter");
assert.deepEqual(names(pic.tools), ["OpenAI"], "a picture step's square shows OpenAI");
const vid = stepMarks({ ...base, key: "h", title: "Clip", kind: "video", model: "gen4_turbo" } as unknown as JobStep);
assert.equal(vid.model?.name, "Runway"); assert.deepEqual(names(vid.tools), ["Runway"], "a video step's square shows Runway");
assert.equal(markOfModel("gen4_turbo")?.name, "Runway");

// ids: a hosted server's own tool has its server's mark; an unknown or custom tool has none (never a guess)
const hid = hostedToolId("mercury", "getAccount");
assert.ok(hid);
assert.equal(markOfTool(hid!)?.name, "Mercury", "a hosted tool shows its server's mark");
assert.equal(markOfTool("c_123__thing"), null, "a custom server's tool has no mark");
assert.equal(markOfTool("nope"), null, "an unknown tool has no mark");
assert.equal(markOfModel("nope"), null, "an unknown model has no mark");
assert.deepEqual(Object.keys(stepsMarks([{ ...base, key: "x", title: "X", kind: "you", ask: "done", options: [], unit: "" } as JobStep])), ["x"], "marks by step key");

// wiring: the page passes marks; the phone row and its details are drawn; the run buttons sit at the bottom
const page = readFileSync("app/(room)/jobs/[id]/page.tsx", "utf8");
assert.match(page, /marks=\{stepsMarks\(got\.run\?\.steps \?\? got\.job\.steps\)\}/, "the job page passes each step's marks, from the map it shows");
const jobs = readFileSync("dashboard/components/jobs.tsx", "utf8");
assert.match(jobs, /<StepFold key=\{s\.key\}/, "each step is a row that folds on a phone");
assert.match(jobs, /className="jb-fgrid"/, "an open row shows Reads, Hands on and Done when");
assert.match(jobs, /<ClampWhy text=\{job\.why\} \/>/, "the why folds to two lines");
assert.match(jobs, /<\/(div|JobTabs)>\n      \{canAct && <div className="jb-runfoot phone-only">\{runButtons\}<\/div>\}\n    <\/div>/, "Practice run and Run it are the page's last row");
const client = readFileSync("dashboard/components/jobsClient.tsx", "utf8");
assert.match(client, /aria-expanded=\{o\}/, "the row says whether it is open");
const css = readFileSync("app/globals.css", "utf8");
assert.match(css, /\.jb-runfoot\.phone-only \{ position: sticky; bottom: 0;/, "the run buttons stay at the bottom on a phone");
assert.match(css, /\.jb-step:not\(\.open\) \.jb-fbody \{ display: none; \}/, "a closed row hides its details on a phone");
assert.match(css, /\.jb-fhead, \.jb-fgrid, \.jb-shead, \.jb-more \{ display: none; \}/, "a computer keeps the full step cards");

// slice 2 (decided 2026-12-15, mockup board "A. Edit map"): on a phone the editor's steps are rows with their marks that open
// as a sheet (move up or down, Remove step, Done), reads are chips with Add a read, and Practice run saves then practises
assert.match(client, /const rows = !!embed \|\| phone;/, "the editor uses rows inside New job's chat and on a phone");
assert.match(client, /if \(!rows\) return \(/, "a computer keeps the full step cards");
assert.match(client, /\{ms\.length > 0 && <span className="jb-fmarks">/, "each editor row shows its connection marks");
assert.match(client, /phone && !embed\n\s+\? <ReadChips /, "on a phone a step's reads are chips with Add a read");
assert.match(client, /Remove step<\/button><button type="button" className="jb-btn dark" onClick=\{\(\) => setOpen\(null\)\}>Done/, "the sheet ends with Remove step and Done");
assert.match(client, /const p = await run\(\(\) => startJobRun\(jobId, true\)\);/, "Practice run saves the map, then starts a practice run");
assert.match(client, /createPortal\(/, "the read picker is drawn on the page, over the step's sheet");
assert.match(css, /\.jb-psteps \{ flex: none;/, "the editor's list keeps its height in the page's scroller");

// the Overview squares (decided 2026-12-15, option A): the step's first connection as a corner badge, all of them in its panel
const ov = readFileSync("dashboard/components/overview.tsx", "utf8");
assert.match(jobs, /marks=\{overviewMarks\(jobs, runs\)\}/, "Home passes each square's connections");
assert.match(ov, /<span className="ov-badge"><Mark m=\{marks\[`\$\{j\.id\}\/\$\{s\.key\}`\]!\[0\]\} size="s" \/><\/span>/, "a square shows its first connection as a badge");
assert.match(ov, /className="ov-fact ov-uses"/, "the step's panel lists every connection it uses");
assert.match(css, /\.ov-badge \{ position: absolute; right: -6px; bottom: -6px;/, "the badge sits in the square's corner");
console.log("check:step-marks ok");
