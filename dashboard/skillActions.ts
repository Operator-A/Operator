"use server";
// Skills library (docs/skills.md, skills library slice 1): the owner's taps. New skill, Save (a new version agents use from
// their next run, no try: a skill is words and grants nothing), Go back to an earlier version, and switching a skill on or
// off for an agent. Owner only (decided 2026-12-10), each checks the role first with asRole and is logged on Audit. The
// client never refreshes the page itself: revalidatePath redraws it.
import { revalidatePath } from "next/cache";
import { audit } from "@/core/audit";
import { addFromFile, addLineToSkill, createSkill, discardSuggestion, editSkill, goBackSkill, importSkill, keepSuggestion, readSkill, setAgentSkill, takeUpdate } from "@/core/skills";
import { builtInSkills, communitySkills } from "@/core/skills-catalog";
import { SKILL_FILE_ID, updateFor } from "@/core/skill-catalog-rules";
import { parseSkillMd } from "@/core/skill-md-rules";
import { asRole } from "./data";
import { db } from "@/core/db";
import { withActor } from "@/core/actor";
import { discardLesson } from "@/core/memory";

interface Result { ok: boolean; text: string; href?: string }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AGENT = /^[a-z0-9_]{1,60}$/;
const fail = (e: unknown): Result => ({ ok: false, text: e instanceof Error ? e.message : String(e) });
const str = (v: unknown) => (typeof v === "string" ? v : "");
const words = (input: unknown) => {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  return { title: str(o.title), when: str(o.when), steps: str(o.steps), uses: Array.isArray(o.uses) ? o.uses.filter((u): u is string => typeof u === "string").slice(0, 20) : [], note: str(o.note) };
};
const redraw = (id?: string, agentId?: string) => { revalidatePath("/skills"); if (id) revalidatePath(`/skills/${id}`); if (agentId) revalidatePath(`/agents/${agentId}`); };

/** New skill, version 1, on for no one yet; the page then opens it. Owner only. */
export async function newSkill(input: { title: string; when: string; steps: string; uses: string[] }): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    const w = words(input);
    const r = await createSkill(w, me.email);
    if (!r.ok) return r;
    await audit(me, "skill_add", r.id, { title: w.title.slice(0, 60), uses: w.uses.length });
    redraw();
    return { ok: true, text: "Saved. Switch it on for the agents that should use it.", href: `/skills/${r.id}` };
  } catch (e) { return fail(e); }
}

/** Save an edit as a new version: agents with it use it from their next run. Owner only. */
export async function saveSkill(skillId: string, input: { title: string; when: string; steps: string; uses: string[]; note?: string }): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (typeof skillId !== "string" || !UUID.test(skillId)) return { ok: false, text: "Unknown skill." };
  try {
    const w = words(input);
    const r = await editSkill(skillId, w, me.email);
    if (!r.ok) return r;
    if (r.version === null) return { ok: true, text: "Nothing changed." };
    await audit(me, "skill_edit", skillId, { title: w.title.slice(0, 60), version: r.version });
    redraw(skillId);
    return { ok: true, text: `Saved as v${r.version}. Agents with it use it from their next run.` };
  } catch (e) { return fail(e); }
}

/** Go back to an earlier version: agents use it again from their next run. Owner only. */
export async function goBackSkillAt(skillId: string, version: number): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (typeof skillId !== "string" || !UUID.test(skillId) || !Number.isInteger(version) || version < 1) return { ok: false, text: "Unknown version." };
  try {
    const r = await goBackSkill(skillId, version);
    if (!r.ok) return r;
    await audit(me, "skill_back", skillId, { title: r.title.slice(0, 60), version });
    redraw(skillId);
    return { ok: true, text: `Back on v${version}. Agents use it from their next run.` };
  } catch (e) { return fail(e); }
}

/** Switch a skill on or off for one agent (at most 12 on). Owner only. */
export async function setSkillOn(agentId: string, skillId: string, on: boolean): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (typeof agentId !== "string" || !AGENT.test(agentId)) return { ok: false, text: "That agent isn’t here." };
  if (typeof skillId !== "string" || !UUID.test(skillId)) return { ok: false, text: "Unknown skill." };
  const turnOn = on === true;
  try {
    const r = await setAgentSkill(agentId, skillId, turnOn, me.email);
    if (!r.ok) return r;
    await audit(me, turnOn ? "skill_on" : "skill_off", skillId, { agent: agentId });
    redraw(skillId, agentId);
    return { ok: true, text: turnOn ? "On. It’s used from the agent’s next run." : "Off. The agent stops using it." };
  } catch (e) { return fail(e); }
}

/** Keep a suggestion (slice 2): a new skill on for the agent that suggested it, or a new version of the steps. Owner only. */
export async function keepSkillSuggestion(id: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (typeof id !== "string" || !UUID.test(id)) return { ok: false, text: "Unknown suggestion." };
  try {
    const r = await keepSuggestion(id, me.email);
    if (!r.ok) return r;
    await audit(me, "skill_keep", r.skillId, { title: r.title.slice(0, 60), version: r.version, agent: r.agentId });
    redraw(r.skillId, r.agentId ?? undefined);
    return { ok: true, text: r.text };
  } catch (e) { return fail(e); }
}

/** Discard a suggestion: nothing changes. Owner only. */
export async function discardSkillSuggestion(id: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (typeof id !== "string" || !UUID.test(id)) return { ok: false, text: "Unknown suggestion." };
  try {
    const r = await discardSuggestion(id, me.email);
    if (!r.ok) return r;
    await audit(me, "skill_discard", r.skillId ?? id, { title: r.title.slice(0, 60), agent: r.agentId });
    redraw(r.skillId ?? undefined, r.agentId ?? undefined);
    return { ok: true, text: "Discarded. Nothing changed." };
  } catch (e) { return fail(e); }
}

/** "Add to a skill" on a waiting lesson's Keep picker: the lesson becomes the last step of one skill (a new version), and the
 * lesson itself is discarded so it doesn't also load as a note. Owner only. */
export async function lessonToSkill(lessonId: string, skillId: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (typeof lessonId !== "string" || !UUID.test(lessonId) || typeof skillId !== "string" || !UUID.test(skillId)) return { ok: false, text: "Unknown lesson or skill." };
  try {
    const { data: l, error } = await db().from("agent_memory").select("text").eq("id", lessonId).eq("grp", "lesson").eq("state", "proposed").maybeSingle();
    if (error) throw new Error(error.message);
    if (!l) return { ok: false, text: "That lesson is gone." };
    const r = await addLineToSkill(skillId, String(l.text), me.email);
    if (!r.ok) return r;
    await withActor(me.email, () => discardLesson(lessonId));
    await audit(me, "skill_edit", skillId, { title: r.title.slice(0, 60), version: r.version, from: "lesson" });
    redraw(skillId);
    revalidatePath("/", "layout");
    return { ok: true, text: `Added to “${r.title}” as v${r.version}.` };
  } catch (e) { return fail(e); }
}

// ---- Slice 3: Browse more, Import a SKILL.md and a newer version. Each lands on for no one; owner only, logged on Audit.

/** Add to library: a built-in or community skill, on for no one. Owner only. */
export async function addCatalogSkill(from: "builtin" | "community", fileId: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if ((from !== "builtin" && from !== "community") || typeof fileId !== "string" || !SKILL_FILE_ID.test(fileId)) return { ok: false, text: "Unknown skill." };
  try {
    const f = from === "builtin" ? builtInSkills().find((x) => x.id === fileId) : (await communitySkills()).skills.find((x) => x.file.id === fileId)?.file;
    if (!f) return { ok: false, text: "That skill isn’t offered any more." };
    const r = await addFromFile(f, from, me.email);
    if (!r.ok) return r;
    await audit(me, "skill_add", r.id, { title: f.title.slice(0, 60), from, file: f.id, version: f.version });
    redraw(r.id);
    revalidatePath("/skills/browse");
    return { ok: true, text: "Added to your library, on for no one yet." };
  } catch (e) { return fail(e); }
}

/** Import a SKILL.md: its words only (code, links and addresses left out), on for no one. Owner only. */
export async function importSkillMd(text: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    const p = parseSkillMd(text);
    if ("problem" in p) return { ok: false, text: p.problem };
    const r = await importSkill(p.ok, me.email);
    if (!r.ok) return r;
    await audit(me, "skill_add", r.id, { title: p.ok.title.slice(0, 60), from: "import", left: p.ok.left.length });
    redraw(r.id);
    revalidatePath("/skills/browse");
    return { ok: true, text: `Imported as “${p.ok.title}”, on for no one yet.`, href: `/skills/${r.id}` };
  } catch (e) { return fail(e); }
}

/** Take the newer built-in or community version offered on a skill: a new version, Go back as ever. Owner only. */
export async function takeSkillUpdate(skillId: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (typeof skillId !== "string" || !UUID.test(skillId)) return { ok: false, text: "Unknown skill." };
  try {
    const d = await readSkill(skillId);
    if (d === "missing" || !d) return { ok: false, text: "That skill is gone." };
    const up = updateFor(d.skill, { builtin: builtInSkills(), community: (await communitySkills()).skills.map((c) => c.file) });
    if (!up) return { ok: false, text: "There’s no newer version to take." };
    const r = await takeUpdate(skillId, up, me.email);
    if (!r.ok) return r;
    await audit(me, "skill_edit", skillId, { title: r.title.slice(0, 60), version: r.version, from: "update", took: up.version });
    redraw(skillId);
    return { ok: true, text: r.version ? `Took v${up.version}, saved as v${r.version}. Agents with it use it from their next run.` : `Took v${up.version}. The words were the same.` };
  } catch (e) { return fail(e); }
}
