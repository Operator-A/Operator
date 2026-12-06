import "server-only";
// Gmail drafts and sends for agent outreach (docs/mcp-everywhere.md, slice 6; send decided 2026-12-05). The
// "Gmail drafts and sends" sign-in is granted gmail.compose alone and is used only by core/gateway
// (callWriteTool), after an approval or the owner's Allow, always to the address on a lead's row.
import { localReady } from "./mcp";

/** Whether the gateway's Gmail drafts and sends sign-in is connected and not paused. */
export const hasGmail = () => localReady("gmail");
