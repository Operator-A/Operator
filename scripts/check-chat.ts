// Checks Avery's chat and the Desk (core/chat-rules.ts, dashboard/desk.ts): a rule is saved only in
// the person's words, who a rule is for, the prompt, and the Desk's summary line. No database, no network.
// Run: npm run check:chat
import assert from "node:assert/strict";

import { MAX_MESSAGE, cleanMessage, savedLines } from "../core/chat-rules";
import { runLine } from "../core/run-brief-rules";

// what the person typed: tidied, never empty, never too long
assert.deepEqual(cleanMessage("  Rowan's leads were too generic.\r\n\r\n\r\nSkip chains.  "), { text: "Rowan's leads were too generic.\n\nSkip chains." });
assert.ok("problem" in cleanMessage("   "));
assert.ok("problem" in cleanMessage("x".repeat(MAX_MESSAGE + 1)));

// what code says it saved: only real notes, split one per line
assert.deepEqual(savedLines([{ tool: "save_rule", ok: true, note: "Saved for Rowan in your words: “Skip chains.” | Not saved (“x”): nope." }, { tool: "file_proposal", ok: true, note: "no proposals" }]),
  ["Saved for Rowan in your words: “Skip chains.”", "Not saved (“x”): nope."]);

// the Desk's summary line, counted in code
// a run's line on a tile is its one line (docs/run-briefs.md, slice 2): an old tagged summary is laid out by code
assert.equal(runLine({ summary: "[runner, spec v2] Leads come in, but nobody follows up after day 4. I asked to hire." }), "Leads come in, but nobody follows up after day 4.");
assert.ok(runLine({ summary: "x".repeat(300) }, 20).length <= 20);

console.log("chat: ok");
