// What an old run asked for (agent_runs.needs) read back for its run page, and the back link a connection page may show.
// Asking for a tool went with projects (jobs slice 2, decided 2026-12-12): nothing offers need_tool any more, and a job's
// preflight names a missing tool before the run starts (docs/job-maps.md).
// Run: npm run check:needs
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { NEED_CAPS, cleanWhy, readNeeds, safeBack } from "../core/need-rules";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// stored needs, read back
assert.equal(cleanWhy("  a\n b  "), "a b");
assert.equal(cleanWhy("x".repeat(300)).length, NEED_CAPS.whyChars, "the why is cut");
assert.deepEqual(readNeeds(null), []);
assert.deepEqual(readNeeds([{ tool: "web_fetch", why: "a" }, { tool: "web_fetch", why: "b" }, { tool: "../x", why: "c" }, { tool: 5 }, { tool: "none", why: "d" }, { tool: "x1" }, { tool: "x2" }]).map((n) => n.tool), ["web_fetch", "none", "x1"], "well-formed, once, at most the cap");

// the back link: only a job page
const job = "/jobs/37f42f25-cb82-49a9-bfd5-172a64658495";
assert.equal(safeBack(job), job);
for (const bad of ["https://evil.example", "//evil.example", "/jobs/../settings", "/projects/37f42f25-cb82-49a9-bfd5-172a64658495", "/agents/x", 5, null]) assert.equal(safeBack(bad), null, `refused: ${String(bad)}`);
assert.match(read("app/(room)/connections/[id]/page.tsx"), /back=\{safeBack\(sp\.back\)\}/, "the back link is checked");

// nothing offers need_tool any more
assert.ok(!existsSync(new URL("../core/need-tool.ts", import.meta.url)), "need_tool is gone");
assert.doesNotMatch(read("core/runner.ts"), /need_tool|NEED_TOOL/, "the runner names no need tool");
console.log("check:needs ok");
