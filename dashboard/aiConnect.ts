import "server-only";
// Your AI (tools-first onboarding slice 2): what the AiConnect component shows, worked out on the server. The address is
// this deployment's own MCP server (docs/operator-mcp.md), not a secret; the steps come from core/ai-connect-rules.ts.
import { headers } from "next/headers";
import { MCP_PATH, originOf } from "@/core/operator-mcp-rules";
import { AI_APPS, AI_NAMES, aiNote, aiSteps } from "@/core/ai-connect-rules";
import type { AiAppView } from "./components/aiConnect";

/** This deployment's own origin, as the sign-in, the consent page and the MCP address all work it out. */
export async function selfOrigin(): Promise<string> {
  const h = await headers();
  return originOf(`https://${h.get("host") ?? "localhost"}/`, h.get("x-forwarded-host"), h.get("x-forwarded-proto"));
}

export async function aiConnectView(business: string): Promise<{ address: string; apps: AiAppView[] }> {
  const origin = await selfOrigin();
  return { address: `${origin}${MCP_PATH}`, apps: AI_APPS.map((id) => ({ id, name: AI_NAMES[id], steps: aiSteps(id, business), note: aiNote(id) })) };
}
