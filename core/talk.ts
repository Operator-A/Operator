import "server-only";
// Talk to the agent on an approval card (docs/trust.md, approval cards slice 3, decided 2026-12-11). An approver writes to
// the agent that wrote a draft, about that draft. Each message is one run of that agent through withRun (trigger "chat",
// core/agent-chat.ts) with its read and calculate tools only: no write, report or chat tools, so it can't send, draft or
// save anything. Inside TALK_CAPS (10 messages from people per card, $0.25 a message, fewer when the draft's project has
// less left, which it is charged). Both sides are kept in approval_talk; the reply is the agent's words. Revise with this
// (dashboard/editActions.ts) sends the card back with the person's own lines, and the revision run reads the thread.
import { db } from "@/core/db";
import { loadSpec, type AgentSpec } from "@/core/agent-spec";
import { chatRun } from "@/core/agent-chat";
import { runsOn } from "@/core/claude-agents";
import { loadMemory } from "@/core/memory";
import { orgTz } from "@/core/tz";
import { dayTitle, localDate } from "@/core/time";
import { TOOLS } from "@/core/tools/catalog";
import { onClaudeSide } from "@/core/tools/types";
import { kindName } from "@/core/kind-labels";
import { cardExtras } from "@/core/revise-rules";
import { card, loadTalk, rootOf, shownFields } from "@/core/revise";

export { loadTalk };
import { chargeRevision, projectOfRun } from "@/core/projects";
import { TALK_CAPS, TALK_MISSING, TALK_TRIGGER, talkDirective, talkPrompt, talkRefusal, talkUse, type TalkRow } from "@/core/talk-rules";

export type TalkAnswer = { ok: true; rows: TalkRow[] } | { ok: false; text: string; rows?: TalkRow[] };

/** One message from an approver to the agent that wrote the card's draft. Saves both sides. */
export async function talkToAgent(approvalId: string, message: string, memberId: string | null): Promise<TalkAnswer> {
  const c = await card(approvalId);
  if (!c) return { ok: false, text: "That card isn’t there any more." };
  const rows = await loadTalk(approvalId);
  if (!rows) return { ok: false, text: TALK_MISSING };
  const why = talkRefusal({ status: c.status, canSendBack: cardExtras(c.tool, c.preview).sendBack, used: talkUse(rows).used });
  if (why) return { ok: false, text: why, rows };
  if ((await runsOn(c.agent_id)).on === "claude") return { ok: false, text: "This agent runs in Claude, so it can’t talk here. Send it back with a note instead.", rows };
  const loaded = await loadSpec(c.agent_id);
  if (!loaded) return { ok: false, text: "This agent has no saved version, so it can’t answer.", rows };
  const base = loaded.spec;
  const { root } = await rootOf(c);
  const project = await projectOfRun(root.run_id);
  const cap = Math.min(TALK_CAPS.usd, base.limits.maxCostUsd, project ? project.left : Infinity);
  if (cap < 0.01) return { ok: false, text: "Its project’s budget has run out. Raise the budget, or Edit the draft yourself.", rows };

  const reads = base.tools.filter((id) => (TOOLS[id]?.kind === "read" || TOOLS[id]?.kind === "calculate") && !onClaudeSide(TOOLS[id]));
  const spec: AgentSpec = {
    ...base,
    directive: talkDirective({ name: base.name, kind: kindName(c.tool) }),
    goodResult: "A short plain reply to the approver, at most about 100 words.",
    effort: "low",
    tools: reads,
    limits: { maxSteps: Math.min(base.limits.maxSteps, TALK_CAPS.steps), maxCostUsd: cap },
    outputName: "talk reply",
  };
  const { error } = await db().from("approval_talk").insert({ approval_id: approvalId, who: "person", member_id: memberId, text: message });
  if (error) return { ok: false, text: TALK_MISSING, rows };
  let block = "";
  try { block = (await loadMemory(c.agent_id)).block; } catch { /* a talk without its notes is fine */ }
  const tz = await orgTz();
  const today = localDate(tz, 0);
  const res = await chatRun({
    agentId: c.agent_id, trigger: TALK_TRIGGER, spec, memoryBlock: block, deliver: false, tools: TOOLS,
    prompt: talkPrompt({ title: c.title, fields: shownFields(c), history: rows, message, today: `${dayTitle(today)}, ${today} (${tz} time)` }),
  });
  const reply = (res.status === "skipped" ? `I can't answer right now: ${res.summary}` : res.finished && res.said ? res.said : res.summary).slice(0, TALK_CAPS.reply);
  await db().from("approval_talk").insert({ approval_id: approvalId, who: "agent", text: reply || "No reply.", run_id: res.runId, cost_usd: Math.round(res.costUsd * 10000) / 10000 });
  if (project && res.costUsd) await chargeRevision(project.id, base.name, res.costUsd, `Talk about “${c.title.slice(0, 80)}”.`, res.runId).catch(() => undefined);
  return { ok: true, rows: (await loadTalk(approvalId)) ?? rows };
}
