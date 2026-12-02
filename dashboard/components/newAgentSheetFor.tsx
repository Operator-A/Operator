import "server-only";
// The blank new-agent sheet (card 420) over a department's Agents tab or Company: owner only, like the action it
// calls. An agent's own sheet became its page ("Pages instead of drawers" slice 1); this one becomes the New agent
// page in slice 2.
import { createAgentByHand } from "@/dashboard/actions";
import { newAgentSheet } from "@/dashboard/agentPage";
import { requireSession } from "@/dashboard/data";
import { controlsOn } from "@/dashboard/session";
import { MADE_AGENT_HREF } from "@/dashboard/agent-page-rules";
import { NewAgentSheet } from "./newAgentSheet";

export async function NewAgentSheetFor({ closeHref, dept = null }: { closeHref: string; dept?: string | null }) {
  if ((await requireSession()).role !== "owner") return null;
  const n = await newAgentSheet(dept);
  if (!n) return null;
  return <NewAgentSheet d={n} closeHref={closeHref} openHref={MADE_AGENT_HREF} controls={controlsOn()} create={createAgentByHand} />;
}
