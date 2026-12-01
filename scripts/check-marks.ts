// Connection marks (connection icons epic, slice 1): `npm run check:marks`. Pure: every place that names a connection can
// find its mark from the profiles (built-in servers, tools' needs, write tools' action types, live event sources, known
// custom-server addresses, model makers), the marks are plain bundled paths (nothing fetched, nothing a server sent), and
// a custom server gets a known mark only when its address matches a known one. No database, no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { KNOWN_MARK, MAKER_MARK, MARK_KEYS, SERVER_MARK, hueOf, letterOf, markOf, markOfAction, markOfCustom, markOfMaker, markOfNeeds, markOfServer, serverOfAction } from "../core/connection-marks";
import { MCP_SERVERS, type McpId } from "../core/mcp-rules";
import { KNOWN_SERVERS } from "../core/connector-rules";
import { SOURCES } from "../core/event-rules";
import { MODEL_PROVIDERS } from "../core/model-key-rules";
import { TOOL_LIST } from "../core/tools/catalog";
import { CONNECTIONS, connMark } from "../dashboard/connections";

const read = (p: string) => readFileSync(p, "utf8");
const keys = new Set<string>(MARK_KEYS);

// ---- every built-in server has a mark
for (const id of Object.keys(MCP_SERVERS) as McpId[]) {
  assert.ok(keys.has(SERVER_MARK[id]), `server ${id} has a mark`);
  assert.ok(markOfServer(id), `markOfServer(${id})`);
}
assert.equal(markOfServer("nope"), null);

// ---- every connection with a server shows a mark; the rest keep a line icon
for (const c of CONNECTIONS) {
  if (c.mcp) assert.ok(connMark(c), `connection ${c.id} shows a mark`);
  else assert.ok(c.icon, `connection ${c.id} with no server keeps its line icon`);
}

// ---- every tool whose needs name a server resolves
for (const t of TOOL_LIST) {
  const needs = (t as { needs?: readonly string[] }).needs ?? [];
  if (needs.some((n) => n in MCP_SERVERS)) assert.ok(markOfNeeds(needs), `tool ${t.id} has a mark`);
}
assert.equal(markOfNeeds([]), null);
assert.equal(markOfNeeds(undefined), null);

// ---- every write tool's action type resolves to its own server
for (const [id, s] of Object.entries(MCP_SERVERS)) {
  for (const w of s.writeTools as readonly { actionType: string }[]) {
    // One action type may span two sign-ins of the same service (a Mercury receipt and its memo): same mark either way.
    assert.ok(serverOfAction(w.actionType), `action ${w.actionType} has a server`);
    assert.equal(markOfAction(w.actionType)?.name, markOfServer(id)!.name, `action ${w.actionType} shows ${id}'s mark`);
  }
}
assert.equal(serverOfAction("not_an_action"), null);

// ---- live event sources, known servers, model makers
for (const s of SOURCES) assert.ok(markOfServer(s.id), `event source ${s.id} has a mark`);
for (const k of KNOWN_SERVERS) assert.ok(keys.has(KNOWN_MARK[k.key]), `known server ${k.key} has a mark`);
for (const p of MODEL_PROVIDERS) assert.ok(keys.has(MAKER_MARK[p.id]), `model maker ${p.id} has a mark`);
assert.ok(markOfMaker("claude"));
assert.equal(markOfMaker("someone"), null);

// ---- marks are plain bundled paths
for (const k of MARK_KEYS) {
  const g = markOf(k);
  if (g.kind !== "glyph") continue;
  assert.match(g.path, /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/, `${k} is a plain path`);
  assert.ok(g.color === null || /^#[0-9A-F]{6}$/i.test(g.color), `${k} colour`);
}
for (const f of ["core/connection-marks.ts", "dashboard/components/mark.tsx"]) {
  const src = read(f).replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(src, /\bfetch\(|https?:\/\/|<img|dangerouslySetInnerHTML|url\(/, `${f} fetches nothing and draws only paths`);
}
assert.doesNotMatch(read("dashboard/components/mark.tsx"), /useState|useEffect|"use client"/, "Mark has no hooks, so server and client both draw it");

// ---- letters and colours
assert.equal(letterOf("  inventory planner"), "I");
assert.equal(letterOf("3pl hub"), "3");
assert.equal(letterOf("—"), "?");
assert.equal(letterOf("élan"), "É");
assert.equal(hueOf("Inventory Planner"), hueOf(" inventory planner "), "same name, same colour");
for (const n of ["a", "Inventory Planner", "", "🙂"]) { const h = hueOf(n); assert.ok(h >= 0 && h < 360 && Number.isInteger(h)); }
assert.equal(markOf("mercury").kind, "letter");
assert.equal(markOf("shopify").kind, "glyph");
assert.ok(markOf("mailchimp").kind === "glyph" && (markOf("mailchimp") as { tile: unknown }).tile, "Mailchimp keeps its own yellow tile");

// ---- custom servers: a known mark only by a known address, else a letter; always the plug badge
const ph = markOfCustom("My analytics", "https://mcp.posthog.com/mcp");
assert.equal(ph.kind, "glyph"); assert.equal(ph.name, "PostHog"); assert.equal(ph.custom, true);
const other = markOfCustom("Inventory Planner", "https://mcp.example.com/mcp");
assert.equal(other.kind, "letter");
assert.ok(other.kind === "letter" && other.letter === "I" && other.hue === hueOf("Inventory Planner") && other.custom);
const named = markOfCustom("PostHog", "https://evil.example.com/mcp");
assert.equal(named.kind, "letter", "a name alone never earns a known mark");
assert.equal(markOfCustom("x", "not a url").kind, "letter");

console.log("check:marks ok");
