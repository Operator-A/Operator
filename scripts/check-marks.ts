// Connection marks (connection icons epic, slices 1 to 3): `npm run check:marks`. Pure: every place that names a connection can
// find its mark from the profiles (built-in servers, tools' needs, write tools' action types, live event sources, known
// custom-server addresses, model makers), the marks are plain bundled paths (nothing fetched, nothing a server sent), and
// a custom server gets a known mark only when its address matches a known one. No database, no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { KNOWN_MARK, MAKER_MARK, MARK_KEYS, SERVER_MARK, hueOf, letterOf, markOf, markOfAction, markOfCustom, markOfMaker, markOfNeeds, markOfServer, serverOfAction } from "../core/connection-marks";
import { MCP_SERVERS, type McpId } from "../core/mcp-rules";
import { KNOWN_SERVERS } from "../core/connector-rules";
import { EVENTS, SOURCES } from "../core/event-rules";
import { MODEL_PROVIDERS } from "../core/model-key-rules";
import { MAKERS } from "../dashboard/runs-on-rules";
import { startKey } from "../dashboard/chain-rules";
import { TOOL_LIST } from "../core/tools/catalog";
import { TOOLS as GATEWAY_TOOLS } from "../core/gateway/policy";
import { CONNECTIONS, connMark } from "../dashboard/connections";
import { TOOL_TILES } from "../core/tools-step-rules";
import { MEASURES } from "../core/goal-rules";

const read = (p: string) => readFileSync(p, "utf8");
const keys = new Set<string>(MARK_KEYS);

// ---- every built-in server has a mark
// (the hosted browser is the one with none: it is part of the Web connection, which keeps its globe)
const NO_MARK = new Set<string>(["browser"]);
for (const id of Object.keys(MCP_SERVERS) as McpId[]) {
  if (NO_MARK.has(id)) { assert.equal(SERVER_MARK[id], null, `${id} keeps a line icon`); continue; }
  assert.ok(keys.has(SERVER_MARK[id] as string), `server ${id} has a mark`);
  assert.ok(markOfServer(id), `markOfServer(${id})`);
}
assert.equal(markOfServer("nope"), null);

// ---- every connection with a server shows a mark; the rest keep a line icon
for (const c of CONNECTIONS) {
  if (c.mcp && !NO_MARK.has(c.mcp)) assert.ok(connMark(c), `connection ${c.id} shows a mark`);
  else assert.ok(c.icon, `connection ${c.id} with no server keeps its line icon`);
}

// ---- every tool whose needs name a server resolves
for (const t of TOOL_LIST) {
  const needs = (t as { needs?: readonly string[] }).needs ?? [];
  if (needs.some((n) => n in MCP_SERVERS && !NO_MARK.has(n))) assert.ok(markOfNeeds(needs), `tool ${t.id} has a mark`);
}
assert.equal(markOfNeeds([]), null);
assert.equal(markOfNeeds(undefined), null);

// ---- every write tool's action type resolves to its own server
for (const [id, s] of Object.entries(MCP_SERVERS)) {
  for (const w of s.writeTools as readonly { actionType: string }[]) {
    // One action type may span two sign-ins of the same service (a Mercury receipt and its memo): same mark either way.
    assert.ok(serverOfAction(w.actionType), `action ${w.actionType} has a server`);
    if (NO_MARK.has(id)) { assert.equal(markOfAction(w.actionType), null, `action ${w.actionType} keeps ${id}'s line icon`); continue; }
    assert.equal(markOfAction(w.actionType)?.name, markOfServer(id)!.name, `action ${w.actionType} shows ${id}'s mark`);
  }
}
assert.equal(serverOfAction("not_an_action"), null);
assert.equal(serverOfAction("nope.thing"), null);
// every approval card's gateway action type (core/gateway TOOLS) shows a mark in its kind pill
for (const t of Object.keys(GATEWAY_TOOLS)) {
  const srv = serverOfAction(t);
  if (srv && NO_MARK.has(srv)) continue; // a web form keeps the Web line icon
  assert.ok(markOfAction(t), `approval card ${t} has a mark`);
}
assert.equal(markOfAction("mercury.annotate_transaction")?.name, "Mercury");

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

// ---- slice 2: the sheets, approval cards and chains get their marks from the server as plain data
import("../dashboard/marks").then(({ connMarks, makerMarks, markOfConn, startMarks }) => {
  for (const m of MAKERS) assert.ok(makerMarks()[`maker:${m.id}`], `Runs on picker: ${m.name} has a mark`);
  assert.ok(makerMarks()["maker:claude"], "A Claude routine has Claude's mark");
  assert.equal(markOfConn("shopify")?.name, "Shopify");
  assert.equal(markOfConn("email"), null, "Email to you keeps its line icon");
  const own = markOfCustom("Inventory Planner", "https://mcp.example.com/mcp");
  assert.equal(markOfConn("custom:abc", [{ id: "custom:abc", mark: own }]), own, "a server you added shows the mark worked out on its menu row");
  assert.deepEqual(Object.keys(connMarks(["shopify", "email", "shopify"])), ["shopify"], "only connections with a product, once each");
  const sm = startMarks(Object.keys(GATEWAY_TOOLS));
  for (const e of EVENTS) assert.ok(sm[`event:${e.type}`], `chain start ${e.type} has a mark`);
  for (const t of Object.keys(GATEWAY_TOOLS)) {
    const srv = serverOfAction(t);
    if (srv && NO_MARK.has(srv)) { assert.equal(sm[`approval:${t}`], undefined, `chain start on approving ${t} keeps its line icon`); continue; }
    assert.ok(sm[`approval:${t}`], `chain start on approving ${t} has a mark`);
  }
  assert.equal(startKey({ type: "event", event: "shopify.order_created" } as never), "event:shopify.order_created");
  assert.equal(startKey({ type: "button" } as never), "", "a Run button start keeps its line icon");

  // wiring, read from source
  const sheet = read("dashboard/components/agentPage.tsx"), fresh = read("dashboard/components/newAgentPage.tsx");
  for (const [f, src] of [["agentPage", sheet], ["newAgentPage", fresh]] as const) {
    assert.match(src, /marks=\{d\.marks\}/, `${f}: the Runs on picker gets the marks`);
    assert.match(src, /d\.marks\[g\.conn\]/, `${f}: each Can do tool card shows its mark`);
    assert.doesNotMatch(src, /className="logo"/, `${f}: the letter square is gone`);
    assert.doesNotMatch(src, /connection-marks"/, `${f}: a client sheet doesn't import the marks table`);
  }
  assert.doesNotMatch(read("dashboard/runs-on-rules.ts"), /mark:/, "the picker's text glyphs are gone");
  assert.doesNotMatch(read("dashboard/components/runsOn.tsx"), /✦/, "no text glyph for the Claude routine");
  assert.match(read("dashboard/components/approvalBits.tsx"), /markOfAction\(tool\)/, "approval cards show where they land");
  assert.match(read("dashboard/components/chains.tsx"), /d\.startMarks\[startKey/, "chains show a live event's or approval's mark at the start");
  for (const f of ["dashboard/components/chains.tsx", "dashboard/components/codeWork.tsx", "dashboard/components/runsOn.tsx"]) {
    assert.doesNotMatch(read(f).replace(/import type[^\n]*\n/g, ""), /connection-marks"/, `${f}: client code takes marks as data`);
  }

  // ---- slice 3: Start, packs, follow-ups and goals
  return import("../dashboard/marks").then(({ tileMarks, tileMarksByName }) => {
    const tm = tileMarks(), tn = tileMarksByName();
    for (const t of TOOL_TILES) {
      if (!t.mcp) continue;
      assert.equal(tm[t.id]?.name, markOfServer(t.mcp)?.name, `tool tile ${t.id} has its server's mark`);
      assert.equal(tn[t.name]?.name, markOfServer(t.mcp)?.name, `tool tile ${t.name} has a mark by name`);
    }
    assert.deepEqual(Object.keys(tileMarks(["shopify", "shopify", "nope"])), ["shopify"], "only the tiles asked for, once each");
    assert.ok(!("icon" in TOOL_TILES[0]), "the unused tile glyph is gone");
    for (const m of MEASURES) if (m.source) assert.ok(markOfServer(m.source), `goal measure ${m.key} names a server with a mark`);
    assert.equal(MEASURES.find((m) => m.key === "revenue_month")?.source, "shopify");

    const setup = read("dashboard/components/setup.tsx");
    assert.doesNotMatch(setup.replace(/import type[^\n]*\n/g, ""), /connection-marks"/, "setup.tsx takes marks as data");
    assert.match(setup, /x\.mark \? <Mark m=\{x\.mark\}/, "each tool on Your tools shows its mark");
    assert.match(read("app/start/page.tsx"), /mark: marks\[t\.tile\.id\] \?\? null/, "Your tools gets each tile's mark from the server");
    assert.doesNotMatch(setup, /M6 7h12l-1 13H7L6 7z/, "the shopping bag glyph is gone");
    assert.match(setup, /<span className="btn-mk sm"><Mark m=\{marks\[tool\]\} size="s" \/><\/span>\}Connect \{tool\}/, "each More task's Connect shows its tool's mark");
    assert.match(setup, /tools\.map\(\(n\) => marks\[n\] \? <Mark key=\{n\} m=\{marks\[n\]\}/, "the connected tools' marks beside Suggested for your tools");
    assert.match(read("app/start/page.tsx"), /tileMarksByName\(/, "Start passes marks by tool name");
    assert.match(read("dashboard/components/firstJob.tsx"), /<TileMark /, "first-run Connect buttons show the tool's mark");
    assert.match(read("dashboard/components/followUps.tsx"), /<TileMark /, "follow-ups show the tool's mark");
    assert.match(read("dashboard/components/packMarket.tsx"), /pm-uses/, "pack cards show a Uses row");
    assert.doesNotMatch(read("dashboard/components/packMarket.tsx").replace(/import type[^\n]*\n/g, ""), /connection-marks"/, "packMarket takes marks as data");
    assert.match(read("core/pack-card-rules.ts"), /mark: t\.mcp \? markOfServer\(t\.mcp\) : null/, "a pack's tools carry their marks");
    for (const f of ["app/(room)/packs/[id]/page.tsx"]) assert.match(read(f), /<Mark m=\{c\.mark\}/, `${f}: pack tools show their marks`);
    for (const f of ["dashboard/components/goalTiles.tsx", "app/(room)/goals/[id]/page.tsx"]) assert.match(read(f), /<Mark m=\{[gv]\.source\}/, `${f}: a goal shows where its number comes from`);
    assert.match(read("dashboard/components/setupCheck.tsx"), /<Mark m=\{mark\}/, "the setup check card shows its tool's mark");
    assert.doesNotMatch(read("dashboard/components/setupCheck.tsx").replace(/import type[^\n]*\n/g, ""), /connection-marks"/, "setupCheck takes its mark as data");
    console.log("check:marks ok");
  });
});
