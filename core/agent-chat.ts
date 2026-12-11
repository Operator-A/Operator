import "server-only";
// One message to an agent, as a logged run (approval cards slice 3, decided 2026-12-11): the runner shared by a department
// head's chat (core/head-chat.ts) and Talk on an approval card (core/talk.ts). The caller builds the spec (its tools and
// caps) and the prompt; this runs it once through withRun, so it is logged in agent_runs and stays inside the agent's
// daily budget and on-duty switch, and hands back what the run said and what its report tools saved. A run that fails
// to start comes back as a failed answer with the reason, never an exception.
import { runExplore } from "@/core/runner";
import { withRun } from "@/core/runs";
import type { AgentSpec } from "@/core/agent-spec";
import type { ToolDef } from "@/core/tools/types";

export interface AgentChatRun {
  status: "ok" | "failed" | "skipped";
  summary: string;
  runId: string | null;
  costUsd: number;
  /** The run reached finish; `said` is its reply then. */
  finished: boolean;
  said: string | null;
  reports: { tool: string; ok: boolean; note: string }[];
}

export async function chatRun(o: { agentId: string; trigger: string; spec: AgentSpec; prompt: string; tools: Readonly<Record<string, ToolDef>>; memoryBlock?: string; deliver: boolean }): Promise<AgentChatRun> {
  let reports: AgentChatRun["reports"] = [];
  let finished = false, said: string | null = null;
  try {
    const res = await withRun(o.agentId, o.trigger, async (runId) => {
      const r = await runExplore(o.spec, { agentId: o.agentId, runId, memoryBlock: o.memoryBlock ?? "", deliver: o.deliver, chat: true, prompt: o.prompt, tools: o.tools });
      reports = r.reports; finished = r.finished; said = r.result;
      return { status: r.status, summary: r.summary, tokensIn: r.tokensIn, tokensOut: r.tokensOut, costUsd: r.costUsd, metrics: r.metrics };
    });
    return { status: res.status === "ok" ? "ok" : res.status === "skipped" ? "skipped" : "failed", summary: res.summary, runId: res.runId, costUsd: res.costUsd ?? 0, finished, said, reports };
  } catch (e) {
    return { status: "failed", summary: `I couldn't answer that: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`, runId: null, costUsd: 0, finished: false, said: null, reports };
  }
}
