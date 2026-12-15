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
assert.match(jobs, /<\/div>\n      \{canAct && <div className="jb-runfoot phone-only">\{runButtons\}<\/div>\}\n    <\/div>/, "Practice run and Run it are the page's last row");
const client = readFileSync("dashboard/components/jobsClient.tsx", "utf8");
assert.match(client, /aria-expanded=\{o\}/, "the row says whether it is open");
const css = readFileSync("app/globals.css", "utf8");
assert.match(css, /\.jb-runfoot\.phone-only \{ position: sticky; bottom: 0;/, "the run buttons stay at the bottom on a phone");
assert.match(css, /\.jb-step:not\(\.open\) \.jb-fbody \{ display: none; \}/, "a closed row hides its details on a phone");
assert.match(css, /\.jb-fhead, \.jb-fgrid, \.jb-shead, \.jb-more \{ display: none; \}/, "a computer keeps the full step cards");
console.log("check:step-marks ok");
