// Marks handed to client sheets (connection icons slice 2). Client components can't import the marks table (it pulls in
// the profiles), so the server picks only the marks a sheet shows and sends them as plain data, keyed by connection id
// (a built-in connection or a server the owner added) or by "maker:<id>" for the Runs on picker.
import { markOfServer, type MarkData } from "@/core/connection-marks";
import { TOOL_TILES } from "@/core/tools-step-rules";

export type Marks = Readonly<Record<string, MarkData>>;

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
