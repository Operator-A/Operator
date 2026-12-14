// Tool results that never get cut off (docs/result-pages.md, slice 1): a result over one page is split by code into pages
// of whole rows (no row split, every row on exactly one page, the rest of the result on each page), a result that fits
// is handed over as it was, text splits at line ends, the page note says rows and how to read on, more_rows reads a later
// page from the run's own memory (nothing called again) inside the read cap, and the blind cut is gone from the runner.
// Run: npm run check:pages
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MORE_ROWS, RESULT_PAGES, pageNote, pageResult, refusePage } from "../core/result-pages";
import { runExplore } from "../core/runner";
import { withOrg } from "../core/tenancy";
import { TEST_ORG } from "./lib/test-org";
import { readSpec } from "../core/agent-spec";
import { TOOLS } from "../core/tools/catalog";
import { claudeClient } from "../integrations/llm";
import type { ToolDef } from "../core/tools/types";

// ---- a result that fits is one page, unchanged
const small = { codes: [{ code: "A" }, { code: "B" }], note: "n" };
const s1 = pageResult(small, JSON.stringify(small));
assert.deepEqual(s1.pages, [JSON.stringify(small)]);
assert.equal(pageNote(s1, 3, 1), "", "no note when there is one page");

// ---- 100 fat rows: whole rows, each on exactly one page, the note on every page
const rows = Array.from({ length: 100 }, (_, i) => ({ code: `CODE${i + 1}`, title: `Title ${i + 1} ${"x".repeat(300)}`, status: i % 3 ? "active" : "expired", ends: null }));
const big = { codes: rows, note: "A new code needs its own code text." };
const text = JSON.stringify(big);
assert.ok(text.length > RESULT_PAGES.pageChars);
const p = pageResult(big, text);
assert.ok(p.pages.length > 1, "split into pages");
assert.equal(p.list, "codes");
assert.equal(p.total, 100);
const seen: string[] = [];
p.pages.forEach((pg, i) => {
  assert.ok(pg.length <= RESULT_PAGES.pageChars, `page ${i + 1} fits`);
  const o = JSON.parse(pg) as typeof big; // every page is whole JSON: no row cut in half
  assert.equal(o.note, big.note, "the rest of the result is on every page");
  assert.equal(o.codes.length, p.ranges[i][1] - p.ranges[i][0] + 1);
  seen.push(...o.codes.map((c) => c.code));
});
assert.deepEqual(seen, rows.map((r) => r.code), "every row once, in order");
assert.match(pageNote(p, 7, 1), /Page 1 of \d+ of this result: rows 1 to \d+ of 100 in "codes"\. Read page 2 with more_rows \(step 7, page 2\)/);
assert.match(pageNote(p, 7, p.pages.length), /That is the last page\./);

// ---- the list found a few levels down (a raw GraphQL shape)
const nested = { codeDiscountNodes: { nodes: rows, pageInfo: { hasNextPage: false } } };
const pn = pageResult(nested, JSON.stringify(nested));
assert.equal(pn.list, "nodes");
assert.ok(pn.pages.every((pg) => (JSON.parse(pg) as typeof nested).codeDiscountNodes.pageInfo.hasNextPage === false));

// ---- one row bigger than a whole page: alone on its page, cut and marked
const huge = { items: [{ a: 1 }, { a: "y".repeat(20_000) }, { a: 3 }] };
const ph = pageResult(huge, JSON.stringify(huge));
assert.ok(ph.pages.every((pg) => pg.length <= RESULT_PAGES.pageChars));
assert.ok(ph.pages.some((pg) => pg.includes("one row too big for a page")));
assert.equal(ph.total, 3);

// ---- text (a server's own reply) splits at line ends; a long line where it must
const lines = Array.from({ length: 400 }, (_, i) => `line ${i} ${"z".repeat(60)}`).join("\n");
const pt = pageResult(lines, lines);
assert.ok(pt.pages.length > 1 && pt.list === null);
assert.equal(pt.pages.join("\n"), lines, "nothing lost or added");
assert.ok(pt.pages.every((pg) => pg.length <= RESULT_PAGES.pageChars));
const one = "q".repeat(30_000);
assert.equal(pageResult(one, one).pages.join(""), one);
assert.match(pageNote(pt, 2, 1), /^\nPage 1 of \d+ of this result\. Read page 2/);

// ---- more_rows refusals
assert.match(refusePage(undefined, 2, 0)!, /no paged result/);
assert.match(refusePage(p, 1, 0)!, /page must be from 2/);
assert.match(refusePage(p, 99, 0)!, /page must be from 2/);
assert.equal(refusePage(p, 2, 0), null);
assert.match(refusePage(p, 2, RESULT_PAGES.runChars)!, /one run may read at most/);

async function main() {
// ---- the runner: page 1 with the note, more_rows hands page 2 from memory, the tool is called once
type Block = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: unknown };
let n = 0;
const reply = (content: Block[]) => ({ id: `m${++n}`, type: "message", role: "assistant", model: "claude-haiku-5-5", content, stop_reason: "tool_use", usage: { input_tokens: 1000, output_tokens: 200 } });
const fake = (script: (turn: number, body: { messages: { content: unknown }[]; tools: { name: string }[] }) => ReturnType<typeof reply>) => {
  let turn = 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return claudeClient({ beta: { messages: { create: async (body: any) => script(turn++, body) as any } } });
};
let calls = 0;
const tools: Record<string, ToolDef> = { ...TOOLS, mercury_balances: { ...TOOLS.mercury_balances, run: async () => { calls++; return { data: big, numbers: { codes: 100 } }; } } };
const spec = readSpec({ name: "t", directive: "List them.", model: "claude-haiku-5-5", effort: "low", tools: ["mercury_balances"], limits: { maxSteps: 12, maxCostUsd: 1 } }).spec;
const last = (b: { messages: { content: unknown }[] }) => ((b.messages.at(-1)!.content as { content: string; is_error?: boolean }[])[0]);
const got: { content: string; is_error?: boolean }[] = [];
const r = await runExplore(spec, { agentId: "scratch", tools, client: fake((t, body) => {
  if (t === 0) { assert.ok(body.tools.some((x) => x.name === MORE_ROWS), "more_rows is offered to a run that reads"); return reply([{ type: "tool_use", id: "a", name: "mercury_balances", input: {} }]); }
  got.push(last(body));
  const at = Number(/more_rows \(step (\d+)/.exec(got[0].content)?.[1]);
  if (t === 1) return reply([{ type: "tool_use", id: "b", name: MORE_ROWS, input: { step: at, page: 2 } }]);
  if (t === 2) return reply([{ type: "tool_use", id: "c", name: MORE_ROWS, input: { step: at, page: 1 } }]);
  return reply([{ type: "tool_use", id: "f", name: "finish", input: { result: "Done." } }]);
}) });
assert.equal(r.finished, true);
assert.equal(calls, 1, "more_rows calls nothing again");
assert.match(got[0].content, /<tool_data tool="mercury_balances" trusted="yes">/);
assert.match(got[0].content, /Page 1 of \d+ of this result: rows 1 to/);
assert.ok(!/\[cut, /.test(got[0].content), "no blind cut");
assert.match(got[1].content, /<tool_data tool="mercury_balances" trusted="yes">/, "a later page is data, labelled like the first");
assert.match(got[1].content, new RegExp(`"code":"CODE${p.ranges[1][0]}"`), "page 2 starts where page 1 ended");
assert.ok(got[2].is_error && /page must be from 2/.test(got[2].content));

// ---- the read cap: more_rows refuses past it and the run says so, so a job step blocks honestly
const tiny: Record<string, ToolDef> = { ...TOOLS, mercury_balances: { ...TOOLS.mercury_balances, run: async () => ({ data: big }) } };
const huge2 = await runExplore(spec, { agentId: "scratch", tools: tiny, client: fake((t, body) => {
  if (t === 0) return reply([{ type: "tool_use", id: "a", name: "mercury_balances", input: {} }]);
  const c = last(body);
  const at = /more_rows \(step (\d+), page (\d+)/.exec(c.content);
  if (at && t < 12) return reply([{ type: "tool_use", id: `m${t}`, name: MORE_ROWS, input: { step: Number(at[1]), page: Number(at[2]) } }]);
  return reply([{ type: "tool_use", id: "f", name: "finish", input: { result: "NOT DONE: could not read it all." } }]);
}) });
const pagesRead = huge2.steps.filter((s) => s.tool === MORE_ROWS && s.ok).length;
assert.ok(pagesRead === p.pages.length - 1 && !huge2.readCapHit, "a result under the cap reads to the end");
const capped = await runExplore(spec, { agentId: "scratch", tools: { ...TOOLS, mercury_balances: { ...TOOLS.mercury_balances, run: async () => ({ data: { codes: Array.from({ length: 900 }, (_, i) => ({ code: `C${i}`, t: "w".repeat(200) })) } }) } }, client: fake((t, body) => {
  if (t === 0) return reply([{ type: "tool_use", id: "a", name: "mercury_balances", input: {} }]);
  const at = /more_rows \(step (\d+), page (\d+)/.exec(last(body).content);
  if (at && !last(body).is_error) return reply([{ type: "tool_use", id: `m${t}`, name: MORE_ROWS, input: { step: Number(at[1]), page: Number(at[2]) } }]);
  return reply([{ type: "tool_use", id: "f", name: "finish", input: { result: "NOT DONE: too much." } }]);
}) });
assert.equal(capped.readCapHit, true, "past the read cap, the run says so");
assert.ok(capped.steps.filter((s) => s.tool === MORE_ROWS && s.ok).reduce((n, s) => n + String(s.output).length, 0) <= RESULT_PAGES.runChars);

// ---- static: the blind cut is gone from tool results, the cap lives in one place
const runner = readFileSync("core/runner.ts", "utf8");
assert.ok(!runner.includes("MAX_RESULT_CHARS"), "no blind result cut left in the runner");
assert.match(runner, /pageResult\(/);
assert.match(readFileSync("docs/result-pages.md", "utf8"), /more_rows/);

console.log("check:pages ok");
}

withOrg(TEST_ORG, main).catch((e) => { console.error(e); process.exit(1); });
