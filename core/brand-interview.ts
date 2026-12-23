import "server-only";
// The brand interview (docs/handbook.md, slice 3). A person on a section's interview page talks to the agent in
// the company seat; each message is one run of that agent through withRun (trigger "interview"), logged in
// agent_runs and inside its daily budget. The run uses the shared runner with:
//
// - the company seat's model, or a Sonnet-class model when its own is smaller, at medium effort at least, capped
//   at INTERVIEW_CAP_USD a message (decided 2026-12-02);
// - the section's interview job in code (core/brand-interview-rules.ts), with the kept sections it builds on;
// - two chat-only report tools, offered nowhere else: On question (where the interview is, for the rail) and
//   Draft this section, checked against the section's shape and saved as a draft version by code only after a
//   run that finishes. A draft counts only once the owner keeps it.
//
// A pasted document goes in as data in a marked block. Nothing here runs, starts or changes an agent, and nothing
// sends, pays or posts.
import { thinkingNow } from "@/core/thinking";
import { orgTz } from "@/core/tz";
import { db } from "@/core/db";
import { loadSpec, type AgentSpec } from "@/core/agent-spec";
import { loadOrg } from "@/core/org";
import { companySeat } from "@/core/org-rules";
import { runExplore } from "@/core/runner";
import { loadBusiness } from "@/core/business";
import { UNKNOWN_BUSINESS } from "@/core/business-rules";
import { withRun } from "@/core/runs";
import { dayTitle, localDate } from "@/core/time";
import { TOOLS } from "@/core/tools/catalog";
import type { ToolDef } from "@/core/tools/types";
import { modelDef } from "@/integrations/models";
import { MAX_REPLY, savedLines } from "@/core/chat-rules";
import { loadKept, saveDraft } from "@/core/handbook";
import { sectionOf, type SectionId } from "@/core/handbook-rules";
import {
  INTERVIEW_CAP_USD, INTERVIEW_TRIGGER, interviewDirective, interviewEffort, interviewModel, interviewPrompt, readDraft, readStep,
  type InterviewLine,
} from "@/core/brand-interview-rules";

export const INTERVIEW_MISSING = "The interview table isn’t in Supabase yet: apply the migration 20270121090000_brand_chat.sql. Until then the interview answers but isn’t kept.";
export interface InterviewRow { id: string; role: "owner" | "agent"; kind: "say" | "paste"; text: string; run_id: string | null; notes: string[]; step: number | null; draft_id: string | null; created_at: string }
export interface InterviewAnswer { ok: boolean; reply: string; notes: string[]; runId: string | null; draftId: string | null; step: number | null; kept: boolean }

/** A section's interview so far, oldest first. Null when the table isn't there. */
export async function interviewHistory(section: SectionId, limit = 40): Promise<InterviewRow[] | null> {
  const { data, error } = await db().from("brand_chat").select("id, role, kind, text, run_id, notes, step, draft_id, created_at").eq("section", section).order("created_at", { ascending: false }).limit(limit);
  if (error) return null;
  return ((data ?? []) as InterviewRow[]).map((r) => ({ ...r, notes: Array.isArray(r.notes) ? r.notes : [] })).reverse();
}

async function keepLine(section: SectionId, row: { role: "owner" | "agent"; kind?: "say" | "paste"; text: string; run_id?: string | null; notes?: string[]; step?: number | null; draft_id?: string | null; made_by?: string | null }): Promise<boolean> {
  const { error } = await db().from("brand_chat").insert({
    section, role: row.role, kind: row.kind ?? "say", text: row.text.slice(0, 8000), run_id: row.run_id ?? null, notes: row.notes ?? [],
    step: row.step ?? null, draft_id: row.draft_id ?? null, made_by: row.made_by?.slice(0, 320) ?? null,
  });
  return !error;
}

/** On question: where the interview is. Nothing is saved but the number, on the agent's reply. */
function onQuestionTool(section: SectionId, held: { step: number | null }): ToolDef {
  const n = sectionOf(section).questions.length;
  return {
    id: "brand_on_question", label: "On question", detail: "Says which of the section's questions you are asking now, by its number. Shown to the person beside the conversation",
    kind: "report", group: "supabase", trusted: true, needs: [], costUsd: 0,
    params: [{ name: "n", type: "int", min: 1, max: n, default: 1, description: `The question's number, 1 to ${n}.` }],
    collect: (input) => {
      const s = readStep(section, input.n);
      if (s == null) return { problem: `n is 1 to ${n}` };
      held.step = s;
      return { row: input };
    },
    deliver: async () => "",
  };
}

/** Draft this section: the fields as JSON, checked in code and saved as a draft version after the run. */
function draftSectionTool(section: SectionId, by: string, held: { draftId: string | null }): ToolDef {
  return {
    id: "brand_draft_section", label: "Draft this section", detail: `Saves ${sectionOf(section).title} as a draft for the owner to keep, from the person's own words. Saved after you finish; code checks every field and says what it saved`,
    kind: "report", group: "supabase", trusted: true, needs: [], costUsd: 0,
    params: [{ name: "fields", type: "text", maxLength: 12000, description: "The section's fields as JSON, with the keys from your job." }],
    collect: (input, had) => {
      if (had.length) return { problem: "one draft per message" };
      const ok = readDraft(section, input.fields);
      return "problem" in ok ? ok : { row: input };
    },
    deliver: async (o, ctx) => {
      const r = o.rows[0];
      if (!r) return "nothing to save";
      const ok = readDraft(section, r.fields);
      if ("problem" in ok) return `Not drafted: ${ok.problem}.`;
      const got = await saveDraft(section, ok.fields, "interview", by, ctx.runId ?? null);
      if ("problem" in got) return `Not drafted: ${got.problem}`;
      held.draftId = got.id;
      return `Saved ${sectionOf(section).title} as draft version ${got.version}. Agents don't read it until the owner keeps it.`;
    },
  };
}

/** One message (or pasted document) on a section's interview page: a logged run of the company seat agent. */
export async function interviewTurn(section: SectionId, next: InterviewLine, by: string): Promise<InterviewAnswer> {
  const no = (reply: string): InterviewAnswer => ({ ok: false, reply, notes: [], runId: null, draftId: null, step: null, kept: false });
  if (!sectionOf(section).interview) return no(`${sectionOf(section).title} is a short form, not an interview.`);
  const org = await loadOrg();
  if (!org) return no("The org chart isn't set up, so there is no company seat to interview you.");
  const seat = companySeat(org);
  if (!seat || seat.holder !== "agent" || !seat.agentId) return no("Nobody holds the company seat. Put an agent in it on Company › Departments › Chart › Edit seats, then come back.");
  const agentId = seat.agentId;
  const loaded = await loadSpec(agentId);
  if (!loaded) return no("The agent in the company seat has no saved version.");
  const base = loaded.spec;

  const [history, kept, biz] = await Promise.all([interviewHistory(section, 40), loadKept(), loadBusiness().catch(() => UNKNOWN_BUSINESS)]);
  const keptMine = await keepLine(section, { role: "owner", kind: next.kind, text: next.text, made_by: by });
  const held = { step: null as number | null, draftId: null as string | null };
  const chatTools = [onQuestionTool(section, held), draftSectionTool(section, by, held)];
  // the business's thinking model when the owner picked one (docs/thinking-model.md), else the seat's own; the floor holds
  const think = await thinkingNow().catch(() => null);
  const picked = think?.setting.model && think.model === think.setting.model ? think.model : null;
  const model = interviewModel(picked ?? base.model, modelDef(picked ?? base.model)?.out);
  const spec: AgentSpec = {
    ...base,
    model,
    directive: interviewDirective({ name: base.name, business: biz.name, section, kept }),
    goodResult: "One short reply: at most a notice and one question, or what you drafted. At most about 90 words.",
    effort: interviewEffort(picked && think ? think.wire : base.effort),
    // the interview reads nothing but the conversation and the kept book (already in the job and the brand card)
    tools: chatTools.map((t) => t.id),
    limits: { maxSteps: 6, maxCostUsd: INTERVIEW_CAP_USD },
    outputName: "interview reply",
  };
  const tz = await orgTz();
  const today = localDate(tz, 0);
  let reports: { tool: string; ok: boolean; note: string }[] = [];
  let finished = false, said: string | null = null;
  const res = await withRun(agentId, INTERVIEW_TRIGGER, async (runId) => {
    const r = await runExplore(spec, {
      agentId, runId, memoryBlock: "", deliver: true, chat: true,
      prompt: interviewPrompt((history ?? []).map((h): InterviewLine => ({ role: h.role, kind: h.kind, text: h.text })), next, `${dayTitle(today)}, ${today} (${tz} time)`, sectionOf(section).questions[0]),
      tools: { ...TOOLS, ...Object.fromEntries(chatTools.map((t) => [t.id, t])) },
    });
    reports = r.reports; finished = r.finished; said = r.result;
    return { status: r.status, summary: r.summary, tokensIn: r.tokensIn, tokensOut: r.tokensOut, costUsd: r.costUsd, metrics: r.metrics };
  }).catch((e: unknown) => ({ status: "failed" as const, summary: `I couldn't answer that: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`, costUsd: 0, runId: null }));
  const notes = savedLines(reports);
  const step = finished ? held.step : null;
  const draftId = finished ? held.draftId : null;
  const reply = res.status === "skipped" ? `I can't answer right now: ${res.summary}` : (finished && said ? said : res.summary).slice(0, MAX_REPLY);
  const keptReply = keptMine && await keepLine(section, { role: "agent", text: reply, run_id: res.runId, notes, step, draft_id: draftId });
  return { ok: res.status === "ok", reply, notes, runId: res.runId, draftId, step, kept: !!keptReply };
}
