import "server-only";
// Your AI (tools-first onboarding slice 2): what the AiConnect component shows, worked out on the server. The address is
// this deployment's own MCP server (docs/operator-mcp.md), not a secret; the steps come from core/ai-connect-rules.ts.
import { headers } from "next/headers";
import { MCP_PATH, originOf } from "@/core/operator-mcp-rules";
import { AI_APPS, AI_NAMES, aiNote, aiSteps } from "@/core/ai-connect-rules";
import type { AiAppView } from "./components/aiConnect";

export async function aiConnectView(business: string): Promise<{ address: string; apps: AiAppView[] }> {
  const h = await headers();
  const origin = originOf(`https://${h.get("host") ?? "localhost"}/`, h.get("x-forwarded-host"), h.get("x-forwarded-proto"));
  return { address: `${origin}${MCP_PATH}`, apps: AI_APPS.map((id) => ({ id, name: AI_NAMES[id], steps: aiSteps(id, business), note: aiNote(id) })) };
}
