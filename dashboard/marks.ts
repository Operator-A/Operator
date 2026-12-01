// Marks handed to client sheets (connection icons slice 2). Client components can't import the marks table (it pulls in
// the profiles), so the server picks only the marks a sheet shows and sends them as plain data, keyed by connection id
// (a built-in connection or a server the owner added) or by "maker:<id>" for the Runs on picker.
import { markOfAction, markOfMaker, markOfServer, type MarkData } from "@/core/connection-marks";
import { EVENTS } from "@/core/event-rules";
import { TOOL_TILES } from "@/core/tools-step-rules";
import { CONNECTIONS, connMark } from "@/dashboard/connections";
import { MAKERS } from "@/dashboard/runs-on-rules";

export type Marks = Readonly<Record<string, MarkData>>;

/** A connection's mark: a built-in one from its server, a server the owner added from the mark worked out on its menu row. */
export function markOfConn(conn: string, custom: readonly { id: string; mark?: MarkData | null }[] = []): MarkData | null {
  const c = CONNECTIONS.find((x) => x.id === conn);
  if (c) return connMark(c);
  return custom.find((x) => x.id === conn)?.mark ?? null;
}

/** The marks for these connections, leaving out the ones with no product (built-in tools, email to you). */
export function connMarks(conns: Iterable<string>, custom: readonly { id: string; mark?: MarkData | null }[] = []): Record<string, MarkData> {
  const out: Record<string, MarkData> = {};
  for (const c of conns) { const m = markOfConn(c, custom); if (m) out[c] = m; }
  return out;
}

/** Each model maker's mark and the Claude routine's, for the Runs on picker. */
export function makerMarks(): Record<string, MarkData> {
  const out: Record<string, MarkData> = {};
  for (const id of [...MAKERS.map((m) => m.id), "claude"]) { const m = markOfMaker(id); if (m) out[`maker:${id}`] = m; }
  return out;
}

/** Marks for a chain's start: each live event by its source, each approval by where its card lands. */
export function startMarks(approvalTools: readonly string[]): Record<string, MarkData> {
  const out: Record<string, MarkData> = {};
  for (const e of EVENTS) { const m = markOfServer(e.source); if (m) out[`event:${e.type}`] = m; }
  for (const t of approvalTools) { const m = markOfAction(t); if (m) out[`approval:${t}`] = m; }
  return out;
}

/** Each tool tile's mark (core/tools-step-rules.ts), by tile id, for the setup and Packs pages (connection icons slice 3). */
export function tileMarks(ids?: Iterable<string>): Record<string, MarkData> {
  const want = ids ? new Set(ids) : null;
  const out: Record<string, MarkData> = {};
  for (const t of TOOL_TILES) {
    if (want && !want.has(t.id)) continue;
    const m = t.mcp ? markOfServer(t.mcp) : null;
    if (m) out[t.id] = m;
  }
  return out;
}

/** The same, by the tile's name: what a task's Needs chip and a waiting run say ("Needs Shopify and Gmail"). */
export function tileMarksByName(names?: Iterable<string>): Record<string, MarkData> {
  const want = names ? new Set(names) : null;
  const out: Record<string, MarkData> = {};
  for (const t of TOOL_TILES) {
    if (want && !want.has(t.name)) continue;
    const m = t.mcp ? markOfServer(t.mcp) : null;
    if (m) out[t.name] = m;
  }
  return out;
}
