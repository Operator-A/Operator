import "server-only";
// Avery's chat, the front door (docs/company-mode.md, slice 5). The owner types to the agent in the company
// seat from any screen; each message is one run through withRun, so it is logged in agent_runs and
// stays inside her daily budget. The run uses the shared runner (core/runner.ts) with:
//
// - her active spec's model and cost cap, her read and calculate tools, Goal progress, and The crew
//   now (below);
// - two chat-only report tools, offered nowhere else (they are not in the builder's tool list):
//   Save a rule, whose words must be the owner's own from this message (checked in code), and File a
//   proposal, which goes through fileProposal like a head's and does nothing until his yes.
//
// Nothing here sends, pays or posts. Rules, proposals and plans are saved only after a run that finishes; code, not
// the model, says what it saved.
import { db } from "@/core/db";

/** What the owner asked, for the replay of the chat run that answered it: Avery's chat or a department head's. Null when it isn't kept. */
export async function askedIn(runId: string): Promise<string | null> {
  const { data: reply } = await db().from("avery_chat").select("created_at").eq("run_id", runId).eq("role", "avery").maybeSingle();
  if (reply) {
    const { data } = await db().from("avery_chat").select("text").eq("role", "owner").lt("created_at", reply.created_at).order("created_at", { ascending: false }).limit(1).maybeSingle();
    return (data?.text as string | undefined) ?? null;
  }
  const { data: head } = await db().from("dept_chat").select("created_at, department_id").eq("run_id", runId).eq("role", "head").maybeSingle();
  if (!head) return null;
  const { data } = await db().from("dept_chat").select("text").eq("department_id", head.department_id).eq("role", "owner").lt("created_at", head.created_at).order("created_at", { ascending: false }).limit(1).maybeSingle();
  return (data?.text as string | undefined) ?? null;
}

/** Saves one side of the conversation (also used by setup, core/setup.ts). */
export async function keepChat(row: { role: "owner" | "avery"; text: string; run_id?: string | null; notes?: string[] }): Promise<boolean> {
  const { error } = await db().from("avery_chat").insert({ role: row.role, text: row.text.slice(0, 4000), run_id: row.run_id ?? null, notes: row.notes ?? [] });
  return !error;
}
