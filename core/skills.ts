import "server-only";
// Skills library (docs/skills.md, skills library slice 1): the reads and the owner's writes. Every query goes through db(),
// scoped to the current org. The rules (caps, cleaning, counting) are in core/skill-rules.ts. A skill is words: nothing
// here grants a tool or an action, and the gateway and integrations never import this file (lint).
import { db } from "@/core/db";
import { TOOL_LIST } from "@/core/tools/catalog";
import { fileWords, readRef, refOf, type SkillFile } from "@/core/skill-catalog-rules";
import { SKILL_CAPS, SKILL_TOOL, agentRoom, changeNote, cleanSkill, cleanSuggestion, countUses, libraryRoom, sameWords, shortId, stepSkill, stepsWithLine, suggestionGone, suggestionRoom, type RunSkill, type SkillSource, type SkillWords } from "@/core/skill-rules";

export interface SkillRow { id: string; title: string; live: number; source: SkillSource; source_ref: string | null; author: string | null; created_at: string; updated_at: string }
export interface VersionRow { skill_id: string; version: number; title: string; use_when: string; steps: string; uses: string[]; how: string; note: string | null; made_by: string; created_at: string }
export interface AgentSkillRow { agent_id: string; skill_id: string; enabled: boolean }
/** A skill with its live version's words. */
export interface Skill extends SkillRow { short: string; words: SkillWords }

/** Tools a skill may name under Uses: core's read and calculate tools an agent can be given (never the desk's or a custom server's). */
// worked out on first use, not at load: the tool catalog imports modules that load this one
let usable: ReadonlySet<string> | null = null;
export const usableTools = (): ReadonlySet<string> => (usable ??= new Set(TOOL_LIST.filter((t) => (t.kind === "read" || t.kind === "calculate") && t.group !== "desk" && t.group !== "custom").map((t) => t.id)));

/** True when the error says the skills tables aren't there yet (the migration hasn't run). */
const missing = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /skills|skill_versions|agent_skills/.test(e.message ?? "") && /does not exist|schema cache/.test(e.message ?? ""));

const wordsOf = (v: Pick<VersionRow, "title" | "use_when" | "steps" | "uses">): SkillWords => ({ title: v.title, when: v.use_when, steps: v.steps, uses: [...(v.uses ?? [])] });
const SKILL_COLS = "id, title, live, source, source_ref, author, created_at, updated_at";
const VERSION_COLS = "skill_id, version, title, use_when, steps, uses, how, note, made_by, created_at";

/** Joins skills to their live versions in code; a skill whose live version is missing is left out. */
function withLive(skills: readonly SkillRow[], versions: readonly VersionRow[]): Skill[] {
  const at = new Map(versions.map((v) => [`${v.skill_id}:${v.version}`, v]));
  return skills.flatMap((s) => { const v = at.get(`${s.id}:${s.live}`); return v ? [{ ...s, short: shortId(s.id), words: wordsOf(v) }] : []; });
}

export interface Library { skills: Skill[]; on: AgentSkillRow[]; uses: Record<string, number> }

/** The whole library in one parallel round: skills, their versions, who has them on, and uses over the last 30 days. Null before the migration. */
export async function readLibrary(now = Date.now()): Promise<Library | null> {
  const since = new Date(now - SKILL_CAPS.usesDays * 864e5).toISOString();
  const [s, v, a, st] = await Promise.all([
    db().from("skills").select(SKILL_COLS).is("removed_at", null).order("updated_at", { ascending: false }).limit(SKILL_CAPS.library),
    db().from("skill_versions").select(VERSION_COLS).order("version", { ascending: false }).limit(SKILL_CAPS.library * 8),
    db().from("agent_skills").select("agent_id, skill_id, enabled").limit(SKILL_CAPS.library * 40),
    db().from("run_steps").select("run_id, input").eq("tool", SKILL_TOOL).gte("at", since).limit(5000),
  ]);
  if (missing(s.error) || missing(v.error) || missing(a.error)) return null;
  for (const r of [s, v, a]) if (r.error) throw new Error(r.error.message);
  return { skills: withLive((s.data ?? []) as SkillRow[], (v.data ?? []) as VersionRow[]), on: (a.data ?? []) as AgentSkillRow[], uses: countUses((st.data ?? []) as { run_id: string; input: unknown }[]).bySkill };
}

export interface SkillDetail { skill: Skill; versions: VersionRow[]; on: AgentSkillRow[]; uses: number; runs: string[]; rated: Record<string, "good" | "not"> }

/** One skill: its live words, its versions (newest first), who has it, its uses and how runs that used it were rated. Null when gone; throws before the migration. */
export async function readSkill(id: string, now = Date.now()): Promise<SkillDetail | null | "missing"> {
  const since = new Date(now - SKILL_CAPS.usesDays * 864e5).toISOString();
  const [s, v, a, st] = await Promise.all([
    db().from("skills").select(SKILL_COLS).eq("id", id).is("removed_at", null).maybeSingle(),
    db().from("skill_versions").select(VERSION_COLS).eq("skill_id", id).order("version", { ascending: false }).limit(SKILL_CAPS.versionsShown),
    db().from("agent_skills").select("agent_id, skill_id, enabled").eq("skill_id", id),
    db().from("run_steps").select("run_id, input").eq("tool", SKILL_TOOL).gte("at", since).limit(5000),
  ]);
  if (missing(s.error) || missing(v.error)) return "missing";
  for (const r of [s, v, a]) if (r.error) throw new Error(r.error.message);
  if (!s.data) return null;
  const versions = (v.data ?? []) as VersionRow[];
  const [skill] = withLive([s.data as SkillRow], versions);
  if (!skill) return null;
  const counted = countUses((st.data ?? []) as { run_id: string; input: unknown }[]);
  const runs = counted.runs[skill.short] ?? [];
  const rated: Record<string, "good" | "not"> = {};
  if (runs.length) {
    const { data } = await db().from("reactions").select("run_id, verdict, updated_at").in("run_id", runs.slice(0, 300)).is("item_id", null);
    for (const r of [...(data ?? [])].sort((x, y) => String(x.updated_at).localeCompare(String(y.updated_at)))) if (r.verdict === "good" || r.verdict === "not") rated[String(r.run_id)] = r.verdict;
  }
  return { skill, versions, on: (a.data ?? []) as AgentSkillRow[], uses: counted.bySkill[skill.short] ?? 0, runs, rated };
}

export interface AgentSkills { mine: (Skill & { enabled: boolean; uses: number })[]; rest: (Skill & { onFor: string[] })[] }

/** One agent's skills (on and off) with its own uses, and the rest of the library to add. Null before the migration. */
export async function readAgentSkills(agentId: string, now = Date.now()): Promise<AgentSkills | null> {
  const since = new Date(now - SKILL_CAPS.usesDays * 864e5).toISOString();
  const [lib, runs] = await Promise.all([
    readLibrary(now),
    db().from("agent_runs").select("id").eq("agent_id", agentId).gte("started_at", since).limit(2000),
  ]);
  if (!lib) return null;
  const ids = new Set(((runs.data ?? []) as { id: string }[]).map((r) => r.id));
  const { data: st } = ids.size ? await db().from("run_steps").select("run_id, input").eq("tool", SKILL_TOOL).gte("at", since).limit(5000) : { data: [] };
  const own = countUses(((st ?? []) as { run_id: string; input: unknown }[]).filter((r) => ids.has(r.run_id))).bySkill;
  const mineRows = lib.on.filter((r) => r.agent_id === agentId);
  const mine = mineRows.flatMap((r) => { const s = lib.skills.find((x) => x.id === r.skill_id); return s ? [{ ...s, enabled: r.enabled, uses: own[s.short] ?? 0 }] : []; });
  const held = new Set(mineRows.map((r) => r.skill_id));
  const rest = lib.skills.filter((s) => !held.has(s.id)).map((s) => ({ ...s, onFor: lib.on.filter((r) => r.skill_id === s.id && r.enabled).map((r) => r.agent_id) }));
  return { mine, rest };
}

/** The skills a run of this agent loads: its switched-on skills' live words, at most SKILL_CAPS.perAgent. Empty before the migration. */
export async function skillsForRun(agentId: string): Promise<RunSkill[]> {
  const { data: on, error } = await db().from("agent_skills").select("skill_id").eq("agent_id", agentId).eq("enabled", true).limit(SKILL_CAPS.perAgent * 2);
  if (missing(error)) return [];
  if (error) throw new Error(error.message);
  const ids = ((on ?? []) as { skill_id: string }[]).map((r) => r.skill_id);
  if (!ids.length) return [];
  const [s, v] = await Promise.all([
    db().from("skills").select(SKILL_COLS).in("id", ids).is("removed_at", null),
    db().from("skill_versions").select(VERSION_COLS).in("skill_id", ids),
  ]);
  if (s.error) throw new Error(s.error.message);
  if (v.error) throw new Error(v.error.message);
  return withLive((s.data ?? []) as SkillRow[], (v.data ?? []) as VersionRow[])
    .sort((a, b) => a.words.title.localeCompare(b.words.title)).slice(0, SKILL_CAPS.perAgent)
    .map((k) => ({ id: k.id, short: k.short, title: k.words.title, when: k.words.when, steps: k.words.steps }));
}

// ---- The owner's writes (dashboard/skillActions.ts checks the role first and logs each on Audit)

async function liveCount(): Promise<number> {
  const { count, error } = await db().from("skills").select("id", { count: "exact", head: true }).is("removed_at", null);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

async function titleTaken(title: string, except?: string): Promise<boolean> {
  const { data, error } = await db().from("skills").select("id, title").is("removed_at", null).ilike("title", title.replace(/[%_\\]/g, (c) => `\\${c}`));
  if (error) throw new Error(error.message);
  return ((data ?? []) as { id: string; title: string }[]).some((r) => r.id !== except && r.title.toLowerCase() === title.toLowerCase());
}

/** Where a skill came from when it isn't the owner's own (slice 3): built-in or community, its file and version, its author. */
export interface Origin { source: SkillSource; ref: string | null; author: string | null }

/** A new skill, version 1 (the owner's own unless an origin says otherwise). Returns its id. */
export async function createSkill(raw: unknown, by: string, how: "owner" | "agent" | "import" = "owner", note?: string, origin?: Origin): Promise<{ ok: true; id: string } | { ok: false; text: string }> {
  const c = cleanSkill(raw, usableTools());
  if ("problem" in c) return { ok: false, text: c.problem };
  const room = libraryRoom(await liveCount());
  if ("problem" in room) return { ok: false, text: room.problem };
  if (await titleTaken(c.skill.title)) return { ok: false, text: `There is already a skill called “${c.skill.title}”.` };
  const { data, error } = await db().from("skills").insert({ title: c.skill.title, created_by: by, ...(origin ? { source: origin.source, source_ref: origin.ref, author: origin.author?.slice(0, 80) ?? null } : {}) }).select("id").single();
  if (error || !data) throw new Error(error?.message ?? "The skill wasn’t saved.");
  const id = String(data.id);
  const w = c.skill;
  const ins = await db().from("skill_versions").insert({ skill_id: id, version: 1, title: w.title, use_when: w.when, steps: w.steps, uses: w.uses, how, note: note ?? changeNote(null, w), made_by: by });
  if (ins.error) { await db().from("skills").delete().eq("id", id); throw new Error(ins.error.message); }
  return { ok: true, id };
}

/** The owner's edit: a new version that agents use from their next run. No change makes no version. */
export async function editSkill(id: string, raw: unknown, by: string, how: "owner" | "agent" | "update" = "owner"): Promise<{ ok: true; version: number | null } | { ok: false; text: string }> {
  const d = await readSkill(id);
  if (d === "missing") return { ok: false, text: "Skills aren’t set up yet." };
  if (!d) return { ok: false, text: "That skill is gone." };
  const c = cleanSkill(raw, usableTools());
  if ("problem" in c) return { ok: false, text: c.problem };
  if (sameWords(d.skill.words, c.skill)) return { ok: true, version: null };
  if (c.skill.title.toLowerCase() !== d.skill.words.title.toLowerCase() && await titleTaken(c.skill.title, id)) return { ok: false, text: `There is already a skill called “${c.skill.title}”.` };
  const version = Math.max(0, ...d.versions.map((v) => v.version)) + 1;
  const w = c.skill;
  const note = changeNote(d.skill.words, w, typeof (raw as { note?: unknown })?.note === "string" ? (raw as { note: string }).note : "");
  const ins = await db().from("skill_versions").insert({ skill_id: id, version, title: w.title, use_when: w.when, steps: w.steps, uses: w.uses, how, note, made_by: by });
  if (ins.error) throw new Error(ins.error.message);
  const up = await db().from("skills").update({ live: version, title: w.title, updated_at: new Date().toISOString() }).eq("id", id);
  if (up.error) throw new Error(up.error.message);
  return { ok: true, version };
}

/** Go back: agents use an earlier version again from their next run. Nothing is deleted. */
export async function goBackSkill(id: string, version: number): Promise<{ ok: true; title: string } | { ok: false; text: string }> {
  const { data: v, error } = await db().from("skill_versions").select("title").eq("skill_id", id).eq("version", version).maybeSingle();
  if (error) throw new Error(error.message);
  if (!v) return { ok: false, text: "That version is gone." };
  if (await titleTaken(String(v.title), id)) return { ok: false, text: `Another skill is called “${v.title}” now. Rename that one first.` };
  const up = await db().from("skills").update({ live: version, title: String(v.title), updated_at: new Date().toISOString() }).eq("id", id).is("removed_at", null);
  if (up.error) throw new Error(up.error.message);
  return { ok: true, title: String(v.title) };
}

/** Switches a skill on or off for one agent. On counts against SKILL_CAPS.perAgent. */
export async function setAgentSkill(agentId: string, skillId: string, turnOn: boolean, by: string): Promise<{ ok: true } | { ok: false; text: string }> {
  const [{ data: agent }, { data: skill }, { data: mine, error }] = await Promise.all([
    db().from("agents").select("id").eq("id", agentId).maybeSingle(),
    db().from("skills").select("id").eq("id", skillId).is("removed_at", null).maybeSingle(),
    db().from("agent_skills").select("skill_id, enabled").eq("agent_id", agentId),
  ]);
  if (error) throw new Error(error.message);
  if (!agent) return { ok: false, text: "That agent isn’t here." };
  if (!skill) return { ok: false, text: "That skill is gone." };
  const rows = (mine ?? []) as { skill_id: string; enabled: boolean }[];
  const row = rows.find((r) => r.skill_id === skillId);
  if (turnOn && !row?.enabled) {
    const room = agentRoom(rows.filter((r) => r.enabled).length);
    if ("problem" in room) return { ok: false, text: room.problem };
  }
  const now = new Date().toISOString();
  const res = row
    ? await db().from("agent_skills").update({ updated_at: now, enabled: turnOn }).eq("agent_id", agentId).eq("skill_id", skillId)
    : turnOn ? await db().from("agent_skills").insert({ agent_id: agentId, skill_id: skillId, enabled: true, added_by: by }) : { error: null };
  if (res.error) throw new Error(res.error.message);
  return { ok: true };
}

// ---- Suggestions (slice 2): a model's words, stored as data, waiting for the owner's Keep. Nothing here loads into a run.

export interface SuggestionRow { id: string; agent_id: string | null; run_id: string | null; skill_id: string | null; base_version: number | null; title: string; use_when: string; steps: string; why: string | null; source: "run" | "routine" | "mcp"; made_by: string; outside: boolean; created_at: string }
const SUGGESTION_COLS = "id, agent_id, run_id, skill_id, base_version, title, use_when, steps, why, source, made_by, outside, created_at";
const suggestionsMissing = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /skill_suggestions/.test(e.message ?? ""));

/** The suggestions waiting for the owner, newest first; any past 14 days are marked expired first. Empty before the migration. */
export async function readWaiting(now = Date.now()): Promise<SuggestionRow[]> {
  const { data, error } = await db().from("skill_suggestions").select(SUGGESTION_COLS).eq("state", "proposed").order("created_at", { ascending: false }).limit(SKILL_CAPS.waitingPerBusiness * 3);
  if (suggestionsMissing(error)) return [];
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as SuggestionRow[];
  const gone = rows.filter((r) => suggestionGone(r.created_at, now)).map((r) => r.id);
  if (gone.length) await db().from("skill_suggestions").update({ state: "expired", decided_at: new Date(now).toISOString() }).in("id", gone).eq("state", "proposed");
  return rows.filter((r) => !gone.includes(r.id));
}

/** Short ids of the skills a run opened, from its own skill_read steps (every hop of a long run). */
export async function openedIn(runId: string): Promise<Set<string>> {
  const { data } = await db().from("run_steps").select("input").eq("run_id", runId).eq("tool", SKILL_TOOL).limit(200);
  return new Set(((data ?? []) as { input: unknown }[]).map((r) => stepSkill(r.input)).filter((k): k is string => !!k));
}

export interface SuggestFrom { agentId: string | null; runId: string | null; source: "run" | "routine" | "mcp"; by: string; outside: boolean;
  /** Short ids a change may name: the skills the run opened, the skills a routine's note carried, or (null) the whole library. */
  opened: ReadonlySet<string> | null }

/** Saves one suggestion waiting for Keep, within the caps. Returns the run summary's words (or the refusal). */
export async function saveSkillSuggestion(raw: unknown, from: SuggestFrom, now = Date.now()): Promise<{ ok: true; id: string; text: string } | { ok: false; text: string }> {
  const lib = await readLibrary(now);
  if (!lib) return { ok: false, text: "Skills aren’t set up yet." };
  const live: Record<string, SkillWords> = {}, byShort: Record<string, Skill> = {};
  for (const k of lib.skills) { live[k.short] = k.words; byShort[k.short] = k; }
  const c = cleanSuggestion(raw, from.opened ?? new Set(Object.keys(live)), live);
  if ("problem" in c) return { ok: false, text: c.problem };
  const waiting = await readWaiting(now);
  const room = suggestionRoom(from.agentId ? waiting.filter((w) => w.agent_id === from.agentId).length : 0, waiting.length);
  if ("problem" in room) return { ok: false, text: room.problem };
  const s = c.ok;
  if (s.kind === "new" && lib.skills.some((k) => k.words.title.toLowerCase() === s.words.title.toLowerCase())) return { ok: false, text: `There is already a skill called “${s.words.title}”.` };
  const base = s.kind === "change" ? byShort[s.short] : null;
  const { data, error } = await db().from("skill_suggestions").insert({
    agent_id: from.agentId, run_id: from.runId, skill_id: base?.id ?? null, base_version: base?.live ?? null,
    title: s.words.title, use_when: s.words.when, steps: s.words.steps, why: s.kind === "change" ? s.why : null,
    source: from.source, made_by: from.by, outside: from.outside,
  }).select("id").single();
  if (error || !data) { if (suggestionsMissing(error)) return { ok: false, text: "Skill suggestions aren’t set up yet." }; throw new Error(error?.message ?? "Not saved."); }
  return { ok: true, id: String(data.id), text: s.kind === "change" ? `a change to “${s.words.title}”` : `a new skill, “${s.words.title}”` };
}

async function oneWaiting(id: string): Promise<SuggestionRow | null> {
  const { data, error } = await db().from("skill_suggestions").select(SUGGESTION_COLS).eq("id", id).eq("state", "proposed").maybeSingle();
  if (error) throw new Error(error.message);
  return (data as SuggestionRow | null) ?? null;
}

const decide = (id: string, state: "kept" | "discarded", by: string) =>
  db().from("skill_suggestions").update({ state, decided_by: by, decided_at: new Date().toISOString() }).eq("id", id).eq("state", "proposed");

/** The owner's Keep: a new skill (switched on for the agent that suggested it, room allowing) or a new version of the steps. */
export async function keepSuggestion(id: string, by: string, now = Date.now()): Promise<{ ok: true; skillId: string; title: string; version: number; text: string; agentId: string | null } | { ok: false; text: string }> {
  const s = await oneWaiting(id);
  if (!s || suggestionGone(s.created_at, now)) return { ok: false, text: "That suggestion is gone." };
  const who = s.agent_id ? `${s.agent_id}’s suggestion` : "A suggestion from your AI";
  if (!s.skill_id) {
    const r = await createSkill({ title: s.title, when: s.use_when, steps: s.steps, uses: [] }, by, "agent", who.slice(0, SKILL_CAPS.note));
    if (!r.ok) return r;
    let on = "";
    if (s.agent_id) { const o = await setAgentSkill(s.agent_id, r.id, true, by); on = o.ok ? ", on for the agent that suggested it" : `. ${o.text}`; }
    const d = await decide(id, "kept", by); if (d.error) throw new Error(d.error.message);
    return { ok: true, skillId: r.id, title: s.title, version: 1, agentId: s.agent_id, text: `Kept “${s.title}” in your library${on}.` };
  }
  const cur = await readSkill(s.skill_id, now);
  if (cur === "missing" || !cur) return { ok: false, text: "That skill is gone." };
  if (s.base_version !== null && cur.skill.live !== s.base_version) return { ok: false, text: `“${cur.skill.words.title}” changed since this was suggested. Discard it, or edit the skill yourself.` };
  const note = `${who}${s.why ? `: ${s.why}` : ""}`.slice(0, SKILL_CAPS.note);
  const r = await editSkill(s.skill_id, { ...cur.skill.words, steps: s.steps, note }, by, "agent");
  if (!r.ok) return r;
  const d = await decide(id, "kept", by); if (d.error) throw new Error(d.error.message);
  const version = r.version ?? cur.skill.live;
  return { ok: true, skillId: s.skill_id, title: cur.skill.words.title, version, agentId: s.agent_id, text: `Kept as v${version}. Agents with it use it from their next run.` };
}

/** The owner's Discard: nothing changes, the suggestion is kept as discarded for the record. */
export async function discardSuggestion(id: string, by: string): Promise<{ ok: true; title: string; agentId: string | null; skillId: string | null } | { ok: false; text: string }> {
  const s = await oneWaiting(id);
  if (!s) return { ok: false, text: "That suggestion is gone." };
  const d = await decide(id, "discarded", by); if (d.error) throw new Error(d.error.message);
  return { ok: true, title: s.title, agentId: s.agent_id, skillId: s.skill_id };
}

/** A kept lesson added to a skill's steps (the lesson's Keep picker): a new version, owner only. */
export async function addLineToSkill(skillId: string, line: string, by: string): Promise<{ ok: true; title: string; version: number } | { ok: false; text: string }> {
  const cur = await readSkill(skillId);
  if (cur === "missing" || !cur) return { ok: false, text: "That skill is gone." };
  const steps = stepsWithLine(cur.skill.words.steps, line);
  if (!steps) return { ok: false, text: `That would make the steps longer than ${SKILL_CAPS.steps.toLocaleString("en-US")} characters.` };
  const r = await editSkill(skillId, { ...cur.skill.words, steps, note: "Added a kept lesson" }, by);
  if (!r.ok) return r;
  return { ok: true, title: cur.skill.words.title, version: r.version ?? cur.skill.live };
}

/** withRun's step after a finished work run: the run's one suggestion, a change only to a skill it opened. Returns words for the run's summary. */
export async function suggestSkill(agentId: string, runId: string, raw: unknown, outside: boolean): Promise<string> {
  try {
    const r = await saveSkillSuggestion(raw, { agentId, runId, source: "run", by: agentId, outside, opened: await openedIn(runId) });
    return r.ok ? ` Suggested ${r.text}; it waits for the owner’s Keep.` : ` Skill suggestion not kept: ${r.text}`;
  } catch (e) { return ` Skill suggestion not saved: ${(e instanceof Error ? e.message : String(e)).slice(0, 100)}.`; }
}

// ---- Built-in, community and imported skills (slice 3): each lands in the library on for no one, through createSkill

/** The library skill that came from this built-in or community file, if any. */
async function fromFile(source: "builtin" | "community", fileId: string): Promise<{ id: string; title: string } | null> {
  const { data, error } = await db().from("skills").select("id, title, source_ref").eq("source", source).is("removed_at", null).like("source_ref", `${fileId}@%`);
  if (error) throw new Error(error.message);
  const r = ((data ?? []) as { id: string; title: string; source_ref: string | null }[]).find((x) => readRef(x.source_ref)?.id === fileId);
  return r ? { id: r.id, title: r.title } : null;
}

/** Add to library: a built-in or community skill, on for no one. Refused when the library has it already. */
export async function addFromFile(f: SkillFile, source: "builtin" | "community", by: string): Promise<{ ok: true; id: string } | { ok: false; text: string }> {
  const had = await fromFile(source, f.id);
  if (had) return { ok: false, text: `“${had.title}” is in your library already.` };
  return createSkill(fileWords(f), by, "import", `Added from ${source === "builtin" ? "Built-in" : `Community, by ${f.author}`.slice(0, 100)}`, { source, ref: refOf(f.id, f.version), author: source === "builtin" ? null : f.author });
}

/** Import a SKILL.md: its words, checked again by cleanSkill, as the owner's own skill on for no one. */
export async function importSkill(words: { title: string; when: string; steps: string }, by: string) {
  return createSkill({ ...words, uses: [] }, by, "import", "Imported from a SKILL.md");
}

/** Take a newer built-in or community version: a new version of the words, live from agents' next run, Go back as ever. */
export async function takeUpdate(skillId: string, f: SkillFile, by: string): Promise<{ ok: true; version: number | null; title: string } | { ok: false; text: string }> {
  const r = await editSkill(skillId, { ...fileWords(f), note: `Took v${f.version} from ${f.author === "OPERATOR" ? "Built-in" : f.author}`.slice(0, SKILL_CAPS.note) }, by, "update");
  if (!r.ok) return r;
  const up = await db().from("skills").update({ source_ref: refOf(f.id, f.version), updated_at: new Date().toISOString() }).eq("id", skillId).is("removed_at", null);
  if (up.error) throw new Error(up.error.message);
  return { ok: true, version: r.version, title: f.title };
}

/**
 * The skills an agent pack brings, for the agent it just installed: each added to the library (or the one already there by
 * that title) and switched on for that agent, room allowing. Words only; a skill never grants anything. Skipped before the
 * migration; a skill that can't be added is left out, never failing the install.
 */
export async function installPackSkills(skills: readonly { title: string; when: string; steps: string }[], agentId: string, o: { source: SkillSource; packId: string; author: string }, by: string): Promise<number> {
  if (!skills.length) return 0;
  const lib = await readLibrary();
  if (!lib) return 0;
  let n = 0;
  for (const k of skills) {
    const same = lib.skills.find((s) => s.words.title.toLowerCase() === k.title.trim().toLowerCase());
    const id = same ? same.id : await createSkill({ ...k, uses: [] }, by, "import", `From the ${o.packId} pack`.slice(0, SKILL_CAPS.note), { source: o.source, ref: null, author: o.source === "builtin" ? null : o.author }).then((r) => (r.ok ? r.id : null), () => null);
    if (!id) continue;
    const on = await setAgentSkill(agentId, id, true, by).catch(() => ({ ok: false }));
    if (on.ok) n++;
  }
  return n;
}
