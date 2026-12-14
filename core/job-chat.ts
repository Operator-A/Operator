import "server-only";
// Making a job by talking (docs/job-maps.md, decided 2026-12-14). The owner tells OPERATOR about a chore on New job; each
// reply is one run of the business's hidden Job drafter (core/job-drafts.ts) through withRun (trigger "job_chat"): one model
// turn with no tools, at most JOB_CHAT_CAPS.usd, at most JOB_CHAT_CAPS.perDay a day. It answers, asks at most one question,
// and hands back the whole map, which code cleans (cleanDraft: only catalog tools the business has, actions any agent may be
// given, no doers, starts by hand) and keeps on the draft in job_drafts as data. Which steps it added or changed is worked
// out in code (diffMaps). A draft never runs, never grants a tool and never starts anything: only the owner's Save map makes
// it a job, read again through readMap like any map. The talk is kept in job_draft_turns.
import { db } from "@/core/db";
import { withRun } from "@/core/runs";
import { audit } from "@/core/audit";
import { jobCatalogNow } from "@/core/jobmaps";
import { maxOutFor, tokensIn } from "@/core/revise-rules";
import { costUsd } from "@/integrations/anthropic";
import { modelClient } from "@/integrations/llm";
import { modelDef } from "@/integrations/models";
import { BY_HAND, JOBMAP_CAPS, readMap, type JobMap } from "@/core/jobmap-rules";
import { cleanDraft, parseDraftText, type DraftTool } from "@/core/job-draft-rules";
import { CHAT_TRIGGER, JOB_CHAT_CAPS, chatPrompt, diffMaps, readMessage, readReply, type ChatTurn, type MapChange, type TurnRole } from "@/core/job-chat-rules";
import { drafter, loadDraft, missing } from "@/core/job-drafts";

const NO_TURNS = "Talking a job through needs the migration 20270308090000_job_draft_turns.sql applied first.";
const missingTurns = (m: string) => (/job_draft_turns|relation .* does not exist/i.test(m) ? NO_TURNS : missing(m));
const EMPTY: JobMap = { title: "", why: "", department: "", budgetUsd: JOBMAP_CAPS.budgetUsd.start / 5, start: BY_HAND, steps: [] };

export interface Talk { id: string; turns: ChatTurn[]; map: JobMap; left: string[] }
type Out = ({ ok: true } & Talk) | { ok: false; text: string; id?: string; turns?: ChatTurn[] };

const toTurn = (r: Record<string, unknown>): ChatTurn => ({
  id: String(r.id), role: (["owner", "operator", "note"].includes(String(r.role)) ? r.role : "note") as TurnRole, text: String(r.text ?? ""),
  ask: String(r.ask ?? ""), chips: Array.isArray(r.chips) ? (r.chips as unknown[]).map(String) : [], change: (r.change as MapChange | null) ?? null, at: String(r.created_at),
});

async function turnsOf(draftId: string): Promise<{ turns: ChatTurn[]; error?: string }> {
  const { data, error } = await db().from("job_draft_turns").select("id, role, text, ask, chips, change, created_at").eq("draft_id", draftId).order("created_at").limit(200);
  if (error) return { turns: [], error: missingTurns(error.message) };
  return { turns: (data ?? []).map(toTurn) };
}

/** One draft and its talk, while the draft is offered. A draft from before the chat shows its words as the first message. */
export async function loadTalk(id: string): Promise<(Talk & { source: string; words: string }) | null> {
  const d = await loadDraft(id);
  if (!d) return null;
  const { turns } = await turnsOf(d.id);
  const shown = turns.length || !d.words ? turns : [{ id: `${d.id}-w`, role: "owner" as const, text: d.words, ask: "", chips: [], change: null, at: d.created_at }];
  return { id: d.id, turns: shown, map: d.map, left: d.left, source: d.source, words: d.words };
}

async function repliesToday(agentId: string): Promise<number> {
  const since = new Date(); since.setUTCHours(0, 0, 0, 0);
  const { count } = await db().from("agent_runs").select("id", { count: "exact", head: true }).eq("agent_id", agentId).eq("trigger", CHAT_TRIGGER).gte("started_at", since.toISOString());
  return count ?? 0;
}

/**
 * The owner says something about a job (`draftId` null: the first message starts a draft) and OPERATOR replies. An empty
 * `text` asks again for a reply to the owner's last message, after one didn't come back. `live` is the map as the owner left
 * it in the editor, read like anything the editor saves and handed to the reply as data, so a hand edit isn't lost. The
 * caller checks the owner first.
 */
export async function talk(p: { draftId: string | null; text: unknown; live?: unknown; tools: readonly DraftTool[]; models: readonly string[]; avail: ReadonlySet<string>; by: string }): Promise<Out> {
  const text = readMessage(p.text);
  const model = p.models[0];
  const m = model ? modelDef(model) : null;
  if (!model || !m) return { ok: false, text: "No model is ready. Add a model key on Connections first." };
  const ready = await db().from("job_draft_turns").select("id", { head: true, count: "exact" }).limit(1);
  if (ready.error) return { ok: false, text: missingTurns(ready.error.message) };
  const cat = await jobCatalogNow();

  // the draft: a new one for a first message, else the owner's own one, while it is offered
  let id = p.draftId, base: JobMap = EMPTY, turns: ChatTurn[] = [];
  if (!id) {
    if (text.length < 3) return { ok: false, text: "Say a little about the job: what starts it, what you do, and what it ends with." };
    const made = await db().from("job_drafts").insert({ source: "words", words: text, map: EMPTY, left_out: [], made_by: p.by }).select("id").single();
    if (made.error || !made.data) return { ok: false, text: missing(made.error?.message ?? "The draft wasn’t saved.") };
    id = made.data.id as string;
    await audit({ email: p.by }, "job.draft", id, { source: "chat" });
  } else {
    const had = await loadTalk(id);
    if (!had) return { ok: false, text: "This draft is gone or more than two weeks old. Start a new job." };
    base = readMap(had.map, cat).map;
    turns = had.turns;
  }
  if (p.live != null) base = readMap(p.live, cat).map;
  const said = turns.filter((t) => t.role === "owner").length;
  if (text) {
    if (said >= JOB_CHAT_CAPS.turns) return { ok: false, id, turns, text: `That’s ${JOB_CHAT_CAPS.turns} messages about this job, the most for one. Open the map and finish it by hand.` };
    const put = await db().from("job_draft_turns").insert({ draft_id: id, role: "owner", text }).select("id, role, text, ask, chips, change, created_at").single();
    if (put.error || !put.data) return { ok: false, id, turns, text: missingTurns(put.error?.message ?? "Your message wasn’t kept.") };
    turns = [...turns, toTurn(put.data)];
  } else if (turns[turns.length - 1]?.role !== "owner") {
    return { ok: true, id, turns, map: base, left: [] };
  }

  // one reply: a logged run of the drafter, one turn with no tools, inside the caps
  const agent = await drafter(model);
  if ((await repliesToday(agent)) >= JOB_CHAT_CAPS.perDay) return { ok: false, id, turns, text: `That’s ${JOB_CHAT_CAPS.perDay} replies today, the most a day. Open the map and carry on by hand, or come back tomorrow.` };
  let answer: string | null = null;
  const run = await withRun(agent, CHAT_TRIGGER, async () => {
    const prompt = chatPrompt({ turns, map: base, tools: p.tools, models: p.models });
    const system = "You are OPERATOR, a small business's operations tool, mapping a job with its owner. Answer with only the JSON asked for.";
    const maxOut = maxOutFor(m, tokensIn(system + prompt), JOB_CHAT_CAPS.usd, 5000);
    if (maxOut < 400) return { status: "skipped", summary: `The reply would pass the $${JOB_CHAT_CAPS.usd.toFixed(2)} cap on ${m.label}.` };
    const res = await modelClient(model).turn({ model, maxOut, effort: "low", tools: [], system: [{ type: "text", text: system }], messages: [{ role: "user", content: [{ type: "text", text: prompt }] }] });
    answer = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim() || null;
    const cost = costUsd(model, res.usage.tokensIn, res.usage.tokensOut, 0, { write: res.usage.cacheWrite, read: res.usage.cacheRead });
    return { status: answer ? "ok" : "skipped", summary: answer ? "Replied about a job the owner is mapping." : "The model answered with no text.", tokensIn: res.usage.tokensIn, tokensOut: res.usage.tokensOut, costUsd: cost };
  });
  const reply = run.status === "ok" ? readReply(parseDraftText(answer)) : null;
  if (!reply) return { ok: false, id, turns, text: run.status === "ok" ? "The reply came back in a shape OPERATOR can’t read. Try again." : `The reply didn’t come back: ${run.summary.slice(0, 200)}` };

  // the map it handed back, cleaned in code; the tools already on the map (the owner may have picked one by hand) stay allowed
  const allowed = new Set([...p.avail, ...base.steps.flatMap((s) => ("tools" in s ? s.tools : []))]);
  const cleaned = reply.map ? cleanDraft(reply.map, cat, allowed, model) : { map: base, left: [] as string[] };
  // what the owner set by hand rides along: when it starts, the budget, and Check it first and a teammate on a step they kept
  const was = new Map(base.steps.map((s) => [s.key, s] as const));
  const map: JobMap = {
    ...cleaned.map,
    start: base.start ?? BY_HAND,
    budgetUsd: base.steps.length ? base.budgetUsd : cleaned.map.budgetUsd,
    steps: cleaned.map.steps.map((s) => {
      const w = was.get(s.key);
      if (!w || w.kind !== s.kind || (s.kind !== "model" && s.kind !== "action")) return s;
      const hand = w as typeof s;
      return { ...s, ...(s.kind === "model" && hand.kind === "model" && hand.check ? { check: true } : {}), ...(hand.teammate ? { teammate: hand.teammate } : {}) };
    }),
  };
  const labels = Object.fromEntries(Object.entries(cat.tools).map(([k, v]) => [k, v.label]));
  const change = diffMaps(base, map, labels);
  const saved = await db().from("job_drafts").update({ map, left_out: cleaned.left }).eq("id", id);
  if (saved.error) return { ok: false, id, turns, text: missing(saved.error.message) };
  const put = await db().from("job_draft_turns").insert({ draft_id: id, role: "operator", text: reply.reply, ask: reply.ask, chips: reply.chips, change, run_id: run.runId }).select("id, role, text, ask, chips, change, created_at").single();
  if (put.error || !put.data) return { ok: false, id, turns, text: missingTurns(put.error?.message ?? "The reply wasn’t kept.") };
  return { ok: true, id, turns: [...turns, toTurn(put.data)], map, left: cleaned.left };
}
