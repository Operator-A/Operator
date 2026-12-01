// A tool tile's mark for server components (connection icons slice 3): the mark of the server the tile stands for
// (core/tools-step-rules.ts `mcp`), or nothing for a tool that isn't built yet. Client components get marks as data.
import { markOfServer } from "@/core/connection-marks";
import { TILE_BY_ID } from "@/core/tools-step-rules";
import { Mark, type MarkSize } from "./mark";

export function TileMark({ id, size = "s" }: { id: string; size?: MarkSize }) {
  const mcp = (TILE_BY_ID as Record<string, { mcp?: string | null } | undefined>)[id]?.mcp;
  const m = mcp ? markOfServer(mcp) : null;
  return m ? <Mark m={m} size={size} /> : null;
}
