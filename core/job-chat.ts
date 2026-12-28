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
import { MODEL_LIST, modelDef } from "@/integrations/models";
import { capPick } from "@/core/thinking-rules";
import { BY_HAND, JOBMAP_CAPS, readMap, type JobMap } from "@/core/jobmap-rules";
import { cleanDraft, parseDraftText, type DraftTool } from "@/core/job-draft-rules";
import type { Archived } from "@/core/job-chat-rules";
import { BLANK_LINE, CHAT_TRIGGER, JOB_CHAT_CAPS, JOB_LINE, OPEN_CHATS, OTHER_JOBS, SAVED_LINE, chatPrompt, fromFold, isChange, offerOf, stripOf, chatStepCap, chatWrites, diffMaps, handNotes, keepOwnKinds, putBack, libraryIntro, openChatOf, readMessage, readReply, undoable, type ChatTurn, type OpenChat, type StoredChange, type TurnRole } from "@/core/job-chat-rules";
import { JOB_DRAFT_CAPS } from "@/core/job-draft-rules";
import { keepWanted, drafter, loadDraft, missing } from "@/core/job-drafts";
import { archiveJob, getJob, otherJobs, readyJob, restoreJob, saveJob, type JobRow } from "@/core/jobmaps";
import type { Who } from "@/core/overview-rules";
import { orgTz } from "@/core/tz";

const NO_TURNS = "Talking a job through needs the migration 20270308090000_job_draft_turns.sql applied first.";
const missingTurns = (m: string) => (/job_draft_turns|relation .* does not exist/i.test(m) ? NO_TURNS : missing(m));
const EMPTY: JobMap = { title: "", why: "", department: "", budgetUsd: JOBMAP_CAPS.budgetUsd.start / 5, start: BY_HAND, steps: [] };

export interface Talk { id: string; turns: ChatTurn[]; map: JobMap; left: string[]; jobId?: string | null }
type Out = ({ ok: true } & Talk) | { ok: false; text: string; id?: string; turns?: ChatTurn[]; gone?: true };

// a turn as the browser gets it: the map a change replaced stays on the server, for Undo
const toTurn = (r: Record<string, unknown>): ChatTurn => {
  const c = (r.change as StoredChange | null) ?? null;
  const change = isChange(c) ? { head: c.head, items: c.items, removed: c.removed, ...(c.removedKeys ? { removedKeys: c.removedKeys } : {}), ...(c.back?.length ? { back: c.back } : {}), ...(c.undone ? { undone: true } : {}), ...(c.archived ? { archived: c.archived } : {}) } : null;
  return { id: String(r.id), role: (["owner", "operator", "note"].includes(String(r.role)) ? r.role : "note") as TurnRole, text: String(r.text ?? ""),
    ask: String(r.ask ?? ""), chips: Array.isArray(r.chips) ? (r.chips as unknown[]).map(String) : [], change, at: String(r.created_at), ...(c?.offer ? { offer: c.offer } : {}) };
};
const COLS = "id, role, text, ask, chips, change, created_at";
const labelsOf = (cat: Awaited<ReturnType<typeof jobCatalogNow>>) => Object.fromEntries(Object.entries(cat.tools).map(([k, v]) => [k, v.label]));

/** Notes, in code's words, of what the owner changed by hand since OPERATOR last saw the map; the map is kept as they left it. */
async function keepHandEdits(id: string, was: JobMap, now: JobMap, labels: Record<string, string>): Promise<ChatTurn[] | { error: string }> {
  const lines = handNotes(was, now, labels);
  if (!lines.length) return [];
  const saved = await db().from("job_drafts").update({ map: now }).eq("id", id);
  if (saved.error) return { error: missing(saved.error.message) };
  const put = await db().from("job_draft_turns").insert(lines.map((text) => ({ draft_id: id, role: "note", text }))).select(COLS);
  if (put.error) return { error: missingTurns(put.error.message) };
  return (put.data ?? []).map(toTurn).sort((a, b) => a.at.localeCompare(b.at));
}

async function turnsOf(draftId: string): Promise<{ turns: ChatTurn[]; error?: string }> {
  const { data, error } = await db().from("job_draft_turns").select(COLS).eq("draft_id", draftId).order("created_at").limit(200);
  if (error) return { turns: [], error: missingTurns(error.message) };
  return { turns: (data ?? []).map(toTurn) };
}

/** One draft and its talk, while the draft is offered. A draft from before the chat shows its words as the first message. */
export async function loadTalk(id: string): Promise<(Talk & { source: string; words: string; updatedAt: string | null }) | null> {
  const d = await loadDraft(id);
  if (!d) return null;
  const { turns } = await turnsOf(d.id);
  const shown = turns.length || !d.words ? turns : [{ id: `${d.id}-w`, role: "owner" as const, text: d.words, ask: "", chips: [], change: null, at: d.created_at }];
  return { id: d.id, turns: shown, map: d.map, left: d.left, source: d.source, words: d.words, jobId: d.jobId ?? null, updatedAt: d.updatedAt ?? null };
}

/** A saved job's map as the editor reads it. */
export const mapOfJob = (j: JobRow): JobMap => ({ title: j.title, why: j.why ?? "", department: j.department ?? "", budgetUsd: j.budget_usd, start: j.start, steps: j.steps });

/** The chat moved: it goes to the top of "Pick up where you left off". Before the migration there is nothing to mark. */
async function touch(id: string): Promise<void> {
  await db().from("job_drafts").update({ updated_at: new Date().toISOString() }).eq("id", id);
}

/**
 * "Pick up where you left off" on New job (decided 2026-12-14): the owner's chats that were never saved and aren't a saved
 * job's, changed in the last JOB_DRAFT_CAPS.days, newest first, each worked out in code (openChatOf). Reads only. Empty
 * before the migration.
 */
export async function openChats(): Promise<{ chats: OpenChat[]; total: number }> {
  const since = new Date(Date.now() - JOB_DRAFT_CAPS.days * 86_400_000).toISOString();
  const { data, error } = await db().from("job_drafts").select("id, words, map, updated_at").eq("source", "words").is("saved_at", null).is("job_id", null)
    .gte("updated_at", since).order("updated_at", { ascending: false }).limit(OPEN_CHATS.list);
  if (error || !data?.length) return { chats: [], total: 0 };
  const ids = data.map((d) => String(d.id));
  const [t, tz] = await Promise.all([db().from("job_draft_turns").select("draft_id, role, text, ask, created_at").in("draft_id", ids).order("created_at").limit(2000), orgTz()]);
  if (t.error) return { chats: [], total: 0 };
  const by = new Map<string, { role: TurnRole; text: string; ask: string }[]>();
  for (const r of t.data ?? []) by.set(String(r.draft_id), [...(by.get(String(r.draft_id)) ?? []), { role: r.role as TurnRole, text: String(r.text ?? ""), ask: String(r.ask ?? "") }]);
  const now = Date.now();
  const chats = data.flatMap((d) => {
    const c = openChatOf({ id: String(d.id), map: d.map as JobMap, words: String(d.words ?? ""), updated_at: String(d.updated_at) }, by.get(String(d.id)) ?? [], now, tz);
    return c ? [c] : [];
  });
  return { chats, total: chats.length };
}

/** The newest chat that belongs to a saved job, if there is one. Null before the migration. */
export async function jobTalk(jobId: string): Promise<(Talk & { source: string; words: string; updatedAt: string | null }) | null> {
  const { data, error } = await db().from("job_drafts").select("id").eq("job_id", jobId).order("updated_at", { ascending: false }).limit(1).maybeSingle();
  if (error || !data) return null;
  return loadTalk(String(data.id));
}

/**
 * Save map / Save changes from a chat (the owner's tap; the caller checks the owner first). The map goes through the same
 * save as the editor (saveJob, which is the grant): a chat about a saved job saves a new version of that job, any other
 * makes a new job. Then the draft is marked saved and linked to the job, and code writes "You saved this job" into the talk.
 */
export async function saveFromTalk(draftId: string, raw: unknown, me: { email: string }, archive?: string | null): Promise<{ ok: true; id: string; archived?: Archived | null; turns?: ChatTurn[] } | { ok: false; text: string }> {
  const d = await loadDraft(draftId);
  if (!d) return { ok: false, text: "This chat is gone or more than two weeks old. Save the map from the editor instead." };
  const res = await saveJob(d.jobId ?? null, raw, me);
  if (!res.ok) return res;
  // merge jobs (decided 2026-12-27): the owner's tick archives the job folded in, read again here; never the job just saved
  const other = archive && archive !== res.id ? await foldJob(archive) : null;
  const gone = other ? await archiveJob(other.id, me) : null;
  const archived: Archived | null = other && gone?.ok ? { id: other.id, title: other.title.slice(0, 80) } : null;
  const now = new Date();
  const saved = await getJob(res.id);
  const map = saved && !("missing" in saved) ? mapOfJob(saved.job) : null;
  const link = await db().from("job_drafts").update({ job_id: res.id, saved_at: now.toISOString(), updated_at: now.toISOString(), ...(map ? { map } : {}) }).eq("id", draftId);
  if (!link.error) {
    const tz = await orgTz();
    const at = new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(now).replace(" at ", ", ");
    await db().from("job_draft_turns").insert({ draft_id: draftId, role: "note", text: `${SAVED_LINE} · ${at}`, ...(archived ? { change: { head: "", items: [], removed: [], archived } } : {}) });
  }
  // a merge's save stays in the chat: the talk comes back with the save's note, which offers Bring it back
  return { ...res, archived, ...(archived ? { turns: (await loadTalk(draftId))?.turns ?? [] } : {}) };
}

/** A job the owner may fold into another (merge jobs, decided 2026-12-27): one of the business's saved jobs, read again here. */
export interface Fold { id: string; title: string; map: JobMap; squares: Who[] }
export async function foldJob(id: string): Promise<Fold | null> {
  const j = await readyJob(id);
  if (!j) return null;
  const map = readMap(mapOfJob(j), await jobCatalogNow()).map;
  return { id: j.id, title: j.title || "A job", map, squares: stripOf(map) };
}

/**
 * Bring it back (merge jobs, decided 2026-12-27): the job a save from this chat archived goes back on the list, as it was;
 * the note is marked back. The caller checks the owner first.
 */
export async function bringBack(draftId: string, turnId: string, me: { email: string }): Promise<Out> {
  const had = await loadTalk(draftId);
  if (!had) return { ok: false, text: "This chat is gone or more than two weeks old." };
  const row = await db().from("job_draft_turns").select("change").eq("id", turnId).eq("draft_id", draftId).eq("role", "note").single();
  const c = (row.data?.change as StoredChange | null) ?? null;
  if (row.error || !c?.archived || c.archived.back) return { ok: false, id: draftId, turns: had.turns, text: "That job can’t be brought back from here." };
  const up = await restoreJob(c.archived.id, me);
  if (!up.ok) return { ok: false, id: draftId, turns: had.turns, text: up.text };
  const archived = { ...c.archived, back: true };
  await db().from("job_draft_turns").update({ change: { ...c, archived } }).eq("id", turnId);
  const turns = had.turns.map((t) => (t.id === turnId && t.change ? { ...t, change: { ...t.change, archived } } : t));
  return { ok: true, id: draftId, turns, map: readMap(had.map, await jobCatalogNow()).map, left: had.left };
}

async function repliesToday(agentId: string): Promise<number> {
  const since = new Date(); since.setUTCHours(0, 0, 0, 0);
  const { count } = await db().from("agent_runs").select("id", { count: "exact", head: true }).eq("agent_id", agentId).eq("trigger", CHAT_TRIGGER).gte("started_at", since.toISOString());
  return count ?? 0;
}

/**
 * The owner says something about a job (`draftId` null: the first message starts a draft) and OPERATOR replies. An empty
 * `text` asks again for a reply to the owner's last message, after one didn't come back. `live` is the map as the owner left
 * it in the editor, read like anything the editor saves and handed to the reply as data, so a hand edit isn't lost; what
 * changed by hand goes into the talk as notes written in code. A first message from a library job or a blank map (`seed`)
 * starts the draft from that map, with OPERATOR's code-written opening first. The caller checks the owner first.
 */
export async function talk(p: { draftId: string | null; text: unknown; live?: unknown; seed?: "library" | "blank" | "job"; jobId?: string; foldId?: string; tools: readonly DraftTool[]; models: readonly string[]; avail: ReadonlySet<string>; pictures?: readonly string[]; effort?: "low" | "medium" | "high"; by: string }): Promise<Out> {
  const text = readMessage(p.text);
  const pick = p.models[0];
  if (!pick || !modelDef(pick)) return { ok: false, text: "No model is ready. Add a model key on Connections first." };
  const ready = await db().from("job_draft_turns").select("id", { head: true, count: "exact" }).limit(1);
  if (ready.error) return { ok: false, text: missingTurns(ready.error.message) };
  const cat = await jobCatalogNow();
  // merge jobs (decided 2026-12-27): the job being folded in is read here from the business's saved jobs, never the request's words
  const folding = p.foldId ? await foldJob(p.foldId) : null;
  if (p.foldId && !folding) return { ok: false, gone: true, text: "The job you’re merging in isn’t on your list any more. Send your message again to carry on without it." };

  // the draft: a new one for a first message, else the owner's own one, while it is offered
  const labels = labelsOf(cat);
  let id = p.draftId, base: JobMap = EMPTY, turns: ChatTurn[] = [];
  if (!id) {
    if (text.length < 3) return { ok: false, text: "Say a little about the job: what starts it, what you do, and what it ends with." };
    // a saved job's chat starts from the job as saved, read here, never from the request; the owner's edits since become notes
    let job: string | null = null, start = p.seed && p.seed !== "job" && p.live != null ? readMap(p.live, cat).map : EMPTY;
    if (p.seed === "job") {
      const got = p.jobId ? await getJob(p.jobId) : null;
      if (!got || "missing" in got) return { ok: false, text: "That job isn’t here." };
      job = got.job.id; start = readMap(mapOfJob(got.job), cat).map;
    }
    const made = await db().from("job_drafts").insert({ source: "words", words: text, map: start, left_out: [], made_by: p.by, ...(job ? { job_id: job } : {}) }).select("id").single();
    if (made.error || !made.data) return { ok: false, text: missing(made.error?.message ?? "The draft wasn’t saved.") };
    id = made.data.id as string;
    await audit({ email: p.by }, "job_draft", id, { source: p.seed ? `chat:${p.seed}` : "chat" });
    if (p.seed) {
      // OPERATOR's opening, written by code, as the owner saw it before they wrote
      const all = diffMaps(EMPTY, start, labels);
      const intro = p.seed === "job" ? { text: JOB_LINE, ask: "", chips: [] as string[], change: null } : p.seed === "library" ? { ...libraryIntro(start.title), change: all ? { ...all, head: "From the library", items: all.items.map((c) => ({ ...c, tag: null })) } : null } : { text: BLANK_LINE, ask: "", chips: [], change: null };
      const put = await db().from("job_draft_turns").insert({ draft_id: id, role: "operator", text: intro.text, ask: intro.ask, chips: intro.chips, change: intro.change }).select(COLS).single();
      if (put.error || !put.data) return { ok: false, text: missingTurns(put.error?.message ?? "The talk wasn’t kept.") };
      turns = [toTurn(put.data)];
    }
    base = start;
  } else {
    const had = await loadTalk(id);
    if (!had) return { ok: false, text: "This draft is gone or more than two weeks old. Start a new job." };
    base = readMap(had.map, cat).map;
    turns = had.turns;
    // after a save, the talk carries on with OPERATOR's code-written line about the saved job
    const end = turns[turns.length - 1];
    if (had.jobId && text && end?.role === "note" && end.text.startsWith(SAVED_LINE)) {
      const put = await db().from("job_draft_turns").insert({ draft_id: id, role: "operator", text: JOB_LINE, ask: "", chips: [] }).select(COLS).single();
      if (!put.error && put.data) turns = [...turns, toTurn(put.data)];
    }
  }
  if (p.live != null) {
    const now = readMap(p.live, cat).map;
    const notes = await keepHandEdits(id, base, now, labels);
    if ("error" in notes) return { ok: false, id, turns, text: notes.error };
    turns = [...turns, ...notes];
    base = now;
  }
  const said = turns.filter((t) => t.role === "owner").length;
  if (text) {
    if (said >= JOB_CHAT_CAPS.turns) return { ok: false, id, turns, text: `That’s ${JOB_CHAT_CAPS.turns} messages about this job, the most for one. Open the map and finish it by hand.` };
    const put = await db().from("job_draft_turns").insert({ draft_id: id, role: "owner", text }).select(COLS).single();
    if (put.error || !put.data) return { ok: false, id, turns, text: missingTurns(put.error?.message ?? "Your message wasn’t kept.") };
    turns = [...turns, toTurn(put.data)];
  } else if (turns[turns.length - 1]?.role !== "owner") {
    return { ok: true, id, turns, map: base, left: [] };
  }

  // one reply: a logged run of the drafter, one turn with no tools, inside the caps
  // picture models (decided 2026-12-20): the chat writes picture steps on those with a key, and a picture step already on the
  // map keeps its model, so a rewrite never turns the owner's picture step into a tick box
  const pictures = [...new Set([...(p.pictures ?? []), ...base.steps.flatMap((s) => (s.kind === "picture" ? [s.model] : []))])];
  // only a saved job's chat folds one in, and never itself; with none being folded in, it is told of the owner's other saved
  // jobs, a line each, and may name one that overlaps (slice 2)
  const of = (await loadDraft(id))?.jobId ?? null;
  const fold = folding && of && folding.id !== of ? folding.map : null;
  const others = of && !fold ? (await otherJobs(of, OTHER_JOBS.list)).map((j) => ({ id: j.id, map: mapOfJob(j) })) : [];
  const prompt = chatPrompt({ turns, map: base, tools: p.tools, models: p.models, maxSteps: chatStepCap(base), pictures, fold, others, labels });
  const system = "You are OPERATOR, a small business's operations tool, mapping a job with its owner. Answer with only the JSON asked for.";
  const inTokens = tokensIn(system + prompt);
  // the thinking model (docs/thinking-model.md), or the cheapest of its maker that fits the reply's cap: a pick never raises it
  const fitsCap = (id: string) => { const d = modelDef(id); return !!d && maxOutFor(d, inTokens, JOB_CHAT_CAPS.usd, 5000) >= 400; };
  const chosen = capPick(pick, p.models, MODEL_LIST, fitsCap) ?? { model: pick, fell: null };
  const model = chosen.model;
  const m = modelDef(model)!;
  const agent = await drafter(model);
  if ((await repliesToday(agent)) >= JOB_CHAT_CAPS.perDay) return { ok: false, id, turns, text: `That’s ${JOB_CHAT_CAPS.perDay} replies today, the most a day. Open the map and carry on by hand, or come back tomorrow.` };
  let answer: string | null = null;
  const run = await withRun(agent, CHAT_TRIGGER, async () => {
    const maxOut = maxOutFor(m, inTokens, JOB_CHAT_CAPS.usd, 5000);
    if (maxOut < 400) return { status: "skipped", summary: `The reply would pass the $${JOB_CHAT_CAPS.usd.toFixed(2)} cap on ${m.label}.` };
    const res = await modelClient(model).turn({ model, maxOut, effort: p.effort ?? "low", tools: [], system: [{ type: "text", text: system }], messages: [{ role: "user", content: [{ type: "text", text: prompt }] }] });
    answer = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim() || null;
    const cost = costUsd(model, res.usage.tokensIn, res.usage.tokensOut, 0, { write: res.usage.cacheWrite, read: res.usage.cacheRead });
    return { status: answer ? "ok" : "skipped", summary: answer ? "Replied about a job the owner is mapping." : "The model answered with no text.", tokensIn: res.usage.tokensIn, tokensOut: res.usage.tokensOut, costUsd: cost };
  });
  const reply = run.status === "ok" ? readReply(parseDraftText(answer)) : null;
  if (!reply) return { ok: false, id, turns, text: run.status === "ok" ? "The reply came back in a shape OPERATOR can’t read. Try again." : `The reply didn’t come back: ${run.summary.slice(0, 200)}` };

  // the map it handed back, cleaned in code; the tools already on the map (the owner may have picked one by hand) stay allowed
  // a step brought over from the job being folded in keeps the reads the owner already gave it there
  const allowed = new Set([...p.avail, ...[...base.steps, ...(fold?.steps ?? [])].flatMap((s) => ("tools" in s ? s.tools : []))]);
  const own = new Set(base.steps.filter((s) => !chatWrites(s)).map((s) => s.key));
  const cleaned = reply.map ? cleanDraft(reply.map, cat, allowed, pick, { maxSteps: chatStepCap(base), own, pictures }) : { map: base, left: [] as string[], wanted: [] };
  // what the owner set by hand rides along: when it starts, the budget, and Check it first and a teammate on a step they kept
  const was = new Map(base.steps.map((s) => [s.key, s] as const));
  const map: JobMap = keepOwnKinds(base, {
    ...cleaned.map,
    start: base.start ?? BY_HAND,
    budgetUsd: base.steps.length ? base.budgetUsd : cleaned.map.budgetUsd,
    steps: cleaned.map.steps.map((s) => {
      const w = was.get(s.key);
      if (!w || w.kind !== s.kind || (s.kind !== "model" && s.kind !== "action")) return s;
      const hand = w as typeof s;
      return { ...s, ...(s.kind === "model" && hand.kind === "model" && hand.check ? { check: true } : {}), ...(hand.teammate ? { teammate: hand.teammate } : {}) };
    }),
  }, reply.map);
  const diff = fromFold(diffMaps(base, map, labels), base, fold);
  // the card for a job it named is built from that saved job; it is kept beside the change, and alone it changes nothing
  const offer = offerOf(reply.merge, others, labels);
  const change: StoredChange | null = diff || offer ? { ...(diff ? { ...diff, before: base } : { head: "", items: [], removed: [] }), ...(offer ? { offer } : {}) } : null;
  const saved = await db().from("job_drafts").update({ map, left_out: cleaned.left }).eq("id", id);
  if (saved.error) return { ok: false, id, turns, text: missing(saved.error.message) };
  // what it wanted that OPERATOR has no tool for, counted by the problems feed (docs/problems.md); never stops the reply
  if (reply.map) await keepWanted(id, cleaned.wanted, map.steps).catch(() => undefined);
  const put = await db().from("job_draft_turns").insert({ draft_id: id, role: "operator", text: reply.reply, ask: reply.ask, chips: reply.chips, change, run_id: run.runId }).select(COLS).single();
  if (put.error || !put.data) return { ok: false, id, turns, text: missingTurns(put.error?.message ?? "The reply wasn’t kept.") };
  await touch(id);
  return { ok: true, id, turns: [...turns, toTurn(put.data)], map, left: cleaned.left };
}

/**
 * The owner closed the map: what they changed by hand goes into the talk as notes written in code, and the draft keeps the
 * map as they left it (read through readMap, data). No model call. The caller checks the owner first.
 */
export async function noteEdits(draftId: string, live: unknown): Promise<Out> {
  const had = await loadTalk(draftId);
  if (!had) return { ok: false, text: "This draft is gone or more than two weeks old. Start a new job." };
  const cat = await jobCatalogNow();
  const was = readMap(had.map, cat).map, now = readMap(live, cat).map;
  const notes = await keepHandEdits(draftId, was, now, labelsOf(cat));
  if ("error" in notes) return { ok: false, id: draftId, turns: had.turns, text: notes.error };
  if (notes.length) await touch(draftId);
  return { ok: true, id: draftId, turns: [...had.turns, ...notes], map: notes.length ? now : was, left: had.left };
}

/**
 * Put back on a change card (decided 2026-12-15): a step that reply took off goes back on the draft from the map that reply
 * replaced (kept with the change on the server, read again through readMap), at its old place; the card marks it back and
 * a note says so. No model call. The caller checks the owner first.
 */
export async function putBackStep(draftId: string, turnId: string, key: string): Promise<Out> {
  const had = await loadTalk(draftId);
  if (!had) return { ok: false, text: "This draft is gone or more than two weeks old. Start a new job." };
  const row = await db().from("job_draft_turns").select("change").eq("id", turnId).eq("draft_id", draftId).single();
  const c = (row.data?.change as StoredChange | null) ?? null;
  if (row.error || !c?.before || c.undone || !c.removedKeys?.includes(key)) return { ok: false, id: draftId, turns: had.turns, text: "That step can’t be put back. Add it on the map by hand instead." };
  const cat = await jobCatalogNow();
  const now = readMap(had.map, cat).map;
  const next = putBack(readMap(c.before, cat).map, now, key);
  if (!next) return { ok: false, id: draftId, turns: had.turns, text: "That step is already on the map." };
  const map = readMap(next, cat).map;
  const saved = await db().from("job_drafts").update({ map }).eq("id", draftId);
  if (saved.error) return { ok: false, id: draftId, turns: had.turns, text: missing(saved.error.message) };
  const back = [...new Set([...(c.back ?? []), key])];
  await db().from("job_draft_turns").update({ change: { ...c, back } }).eq("id", turnId);
  const title = c.removed[c.removedKeys.indexOf(key)] ?? "that step";
  const put = await db().from("job_draft_turns").insert({ draft_id: draftId, role: "note", text: `You put back “${title.slice(0, 60)}”` }).select(COLS).single();
  if (put.error || !put.data) return { ok: false, id: draftId, turns: had.turns, text: missingTurns(put.error?.message ?? "The note wasn’t kept.") };
  await touch(draftId);
  const turns = had.turns.map((t) => (t.id === turnId && t.change ? { ...t, change: { ...t.change, back } } : t));
  return { ok: true, id: draftId, turns: [...turns, toTurn(put.data)], map, left: had.left };
}

/**
 * Undo on the newest change card: the draft goes back to the map it replaced (kept with the change on the server, read
 * again through readMap), the card is marked undone, and a note says so. Only the newest change not yet undone, and only
 * before the owner writes again. No model call. The caller checks the owner first.
 */
export async function undoChange(draftId: string, turnId: string): Promise<Out> {
  const had = await loadTalk(draftId);
  if (!had) return { ok: false, text: "This draft is gone or more than two weeks old. Start a new job." };
  const last = undoable(had.turns);
  if (!last || last.id !== turnId) return { ok: false, id: draftId, turns: had.turns, text: "Only the newest change can be undone, before you write again." };
  const row = await db().from("job_draft_turns").select("change").eq("id", turnId).eq("draft_id", draftId).single();
  const c = (row.data?.change as StoredChange | null) ?? null;
  if (row.error || !c?.before) return { ok: false, id: draftId, turns: had.turns, text: "That change can’t be undone. Change the map by hand instead." };
  const map = readMap(c.before, await jobCatalogNow()).map;
  const saved = await db().from("job_drafts").update({ map }).eq("id", draftId);
  if (saved.error) return { ok: false, id: draftId, turns: had.turns, text: missing(saved.error.message) };
  await db().from("job_draft_turns").update({ change: { ...c, undone: true } }).eq("id", turnId);
  const put = await db().from("job_draft_turns").insert({ draft_id: draftId, role: "note", text: "You undid that change" }).select(COLS).single();
  if (put.error || !put.data) return { ok: false, id: draftId, turns: had.turns, text: missingTurns(put.error?.message ?? "The note wasn’t kept.") };
  await touch(draftId);
  const turns = had.turns.map((t) => (t.id === turnId && t.change ? { ...t, change: { ...t.change, undone: true } } : t));
  return { ok: true, id: draftId, turns: [...turns, toTurn(put.data)], map, left: had.left };
}
