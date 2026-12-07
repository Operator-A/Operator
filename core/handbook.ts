import "server-only";
// The Handbook's store (docs/handbook.md; the brand book's store until handbook slice 1): handbook_sections, one row
// per version of a section (About us, the Policies, the Voice sections), and one How we work page per department
// (section 'dept' with a department_id, slice 3), read apart from the general chapters.
// Pure rules are in core/handbook-rules.ts. Reads and writes go through db(), scoped to the current org.
// A draft never reaches a run: only keepDraft (the owner's tap, checked with asRole by the caller) makes
// a version count. Before the migration is applied every read here answers "nothing kept".
import { db } from "@/core/db";
import { orgId } from "@/core/tenancy";
import {
  handbookCard, checkDeptPage, checkSection, deptDraftOf, deptLinesFor, draftsOf, keptOf, nextVersion, sectionOf, DEPT_SECTION,
  type BrandRow, type BrandSource, type Fields, type Kept, type SectionId,
} from "@/core/handbook-rules";
import { loadOrg } from "@/core/org";
import { companySeat, seatOf } from "@/core/org-rules";

const COLS = "id, section, version, state, fields, source, made_by, run_id, kept_at, checked_at, created_at";

/** Every live row (drafts and kept), oldest first. Empty when the table isn't there yet. */
export async function loadHandbookRows(): Promise<BrandRow[]> {
  const { data, error } = await db().from("handbook_sections").select(COLS).is("department_id", null).in("state", ["draft", "kept"]).order("created_at", { ascending: true }).limit(200);
  if (error) { if (!/handbook_sections/.test(error.message)) console.error("[handbook]", error.message); return []; }
  return (data ?? []) as BrandRow[];
}

/** The kept sections, newest kept version of each. */
export async function loadKept(): Promise<Kept> { return keptOf(await loadHandbookRows()); }

/** The kept sections and any waiting drafts newer than them. */
export async function loadBook(): Promise<{ kept: Kept; drafts: Partial<Record<SectionId, BrandRow>> }> {
  const rows = await loadHandbookRows();
  return { kept: keptOf(rows), drafts: draftsOf(rows) };
}

type KeptRow = BrandRow & { department_id: string | null };
const cache = new Map<string, { rows: KeptRow[]; at: number }>();
const TTL_MS = 60_000;

/** Every kept row, general and department pages: one indexed read, cached for a minute per business. */
async function keptRows(): Promise<KeptRow[]> {
  const org = await orgId();
  const hit = cache.get(org);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.rows;
  const { data, error } = await db().from("handbook_sections").select(`${COLS}, department_id`).eq("state", "kept").limit(80);
  if (error && !/handbook_sections|department_id/.test(error.message)) console.error("[handbook] card", error.message);
  const rows = error ? [] : (data ?? []) as KeptRow[];
  cache.set(org, { rows, at: Date.now() });
  return rows;
}

/**
 * The handbook card for one agent's runs, built in code from kept rows: the general chapters, plus its own
 * department's page (or, for the chief of staff, one line per department; deptLinesFor). "" with nothing kept.
 */
export async function loadHandbookCard(agentId?: string): Promise<string> {
  const [rows, o] = await Promise.all([keptRows(), agentId ? loadOrg().catch(() => null) : Promise.resolve(null)]);
  const general = keptOf(rows.filter((r) => r.department_id == null));
  if (!agentId || !o) return handbookCard(general);
  const seat = seatOf(o, agentId);
  const company = !!seat && companySeat(o)?.id === seat.id;
  const pages = o.departments.map((d) => ({ id: d.id, name: d.name, fields: (rows.find((r) => r.section === DEPT_SECTION && r.department_id === d.id)?.fields as Fields | undefined) ?? null }));
  return handbookCard(general, deptLinesFor(seat?.departmentId ?? null, company, pages));
}

/** Every department's kept page (fields, its row for Still true?), by department id. */
export async function loadDeptPages(): Promise<Record<string, { fields: Fields; version: number; keptAt: string | null; row: BrandRow }>> {
  const rows = await keptRows();
  return Object.fromEntries(rows.filter((r) => r.section === DEPT_SECTION && r.department_id).map((r) => [r.department_id as string, { fields: r.fields as Fields, version: r.version, keptAt: r.kept_at, row: r }]));
}

/** Each department's newest waiting draft (slice 4), by department id: one read of department drafts and kept versions. */
export async function loadDeptDrafts(): Promise<Record<string, BrandRow>> {
  const { data, error } = await db().from("handbook_sections").select(`${COLS}, department_id`).eq("section", DEPT_SECTION).in("state", ["draft", "kept"]).limit(200);
  if (error) return {};
  const by = new Map<string, BrandRow[]>();
  for (const r of (data ?? []) as KeptRow[]) if (r.department_id) by.set(r.department_id, [...(by.get(r.department_id) ?? []), r]);
  const out: Record<string, BrandRow> = {};
  for (const [id, rows] of by) { const d = deptDraftOf(rows); if (d) out[id] = d; }
  return out;
}

/**
 * Saves a department page as a draft (slice 4: an agent's handbook_draft, seated in that department): checked (shape,
 * caps, no links) and kept nowhere until the owner's Keep. The caller names the department from the agent's own seat.
 */
export async function saveDeptDraft(deptId: string, raw: unknown, by: string, runId: string | null): Promise<{ id: string; version: number } | { problem: string }> {
  const ok = checkDeptPage(raw);
  if ("problem" in ok) return ok;
  const { data: had, error: e1 } = await db().from("handbook_sections").select("version").eq("section", DEPT_SECTION).eq("department_id", deptId);
  if (e1) return { problem: "Department pages aren't set up yet (their migration hasn't been applied)." };
  const version = Math.max(0, ...((had ?? []) as { version: number }[]).map((r) => r.version)) + 1;
  const { data, error } = await db().from("handbook_sections").insert({ section: DEPT_SECTION, department_id: deptId, version, state: "draft", fields: ok.fields, source: "agent", made_by: by.slice(0, 320), run_id: runId }).select("id").single();
  if (error) return { problem: `Not saved: ${error.message}` };
  return { id: String(data.id), version };
}

/**
 * "Yes, still true" (slice 4): the owner looked at a kept section or department page and it still holds. Only the
 * date it was last looked at changes; nothing agents read does. The caller has checked the member is an owner.
 */
export async function confirmKept(id: string): Promise<{ section: string; departmentId: string | null } | { problem: string }> {
  const { data, error } = await db().from("handbook_sections").update({ checked_at: new Date().toISOString() }).eq("id", id).eq("state", "kept").select("section, department_id").maybeSingle();
  if (error) return { problem: /checked_at/.test(error.message) ? "Still true? isn't set up yet (its migration hasn't been applied)." : `Not saved: ${error.message}` };
  if (!data) return { problem: "That version isn't the kept one any more." };
  await forgetHandbook();
  return { section: String(data.section), departmentId: (data.department_id as string | null) ?? null };
}

/**
 * Saves a department's How we work page in the owner's own words: checked (shape, caps, no links), kept straight
 * away as a new version, the old one marked replaced. The caller has checked the member is an owner (asRole).
 */
export async function saveDeptPage(deptId: string, raw: unknown, by: string): Promise<{ version: number } | { problem: string }> {
  const ok = checkDeptPage(raw);
  if ("problem" in ok) return ok;
  const { data: had, error: e1 } = await db().from("handbook_sections").select("version").eq("section", DEPT_SECTION).eq("department_id", deptId);
  if (e1) return { problem: "Department pages aren't set up yet (their migration hasn't been applied)." };
  const version = Math.max(0, ...((had ?? []) as { version: number }[]).map((r) => r.version)) + 1;
  const old = await db().from("handbook_sections").update({ state: "replaced" }).eq("section", DEPT_SECTION).eq("department_id", deptId).eq("state", "kept");
  if (old.error) return { problem: `Not saved: ${old.error.message}` };
  const now = new Date().toISOString();
  const { error } = await db().from("handbook_sections").insert({ section: DEPT_SECTION, department_id: deptId, version, state: "kept", fields: ok.fields, source: "edit", made_by: by.slice(0, 320), kept_by: by.slice(0, 320), kept_at: now });
  if (error) return { problem: `Not saved: ${error.message}` };
  // a waiting draft is now behind what the owner wrote
  await db().from("handbook_sections").update({ state: "discarded" }).eq("section", DEPT_SECTION).eq("department_id", deptId).eq("state", "draft").lt("version", version);
  await forgetHandbook();
  return { version };
}

/** The time a page works Still true? out against (read once per request, in the page's read round). */
export async function handbookNow(): Promise<number> { return Date.now(); }

/** Forget the cached card, after a section is kept. */
export async function forgetHandbook(): Promise<void> { cache.delete(await orgId()); }

/**
 * Saves a section's fields as a new draft version. Checked against the section's shape and caps first; changes
 * nothing agents read. `by` is who made it (a member's id, or an agent's id for an agent's draft).
 */
export async function saveDraft(section: SectionId, raw: unknown, source: BrandSource, by: string, runId: string | null = null): Promise<{ id: string; version: number } | { problem: string }> {
  const ok = checkSection(section, raw);
  if ("problem" in ok) return ok;
  const { data: had, error: e1 } = await db().from("handbook_sections").select("section, version").eq("section", section);
  if (e1) return { problem: "The handbook isn't set up yet (its migration hasn't been applied)." };
  const version = nextVersion((had ?? []) as { section: string; version: number }[], section);
  const { data, error } = await db().from("handbook_sections").insert({ section, version, state: "draft", fields: ok.fields as Fields, source, made_by: by.slice(0, 320), run_id: runId }).select("id").single();
  if (error) return { problem: `Not saved: ${error.message}` };
  return { id: String(data.id), version };
}

/**
 * Keeps a draft: it becomes what agents read, and the version it replaces is marked replaced. The caller has
 * checked the member is an owner (asRole). Checked again against the shape before it counts.
 */
export async function keepDraft(id: string, by: string): Promise<{ section: SectionId | typeof DEPT_SECTION; version: number; departmentId: string | null } | { problem: string }> {
  const { data: row, error } = await db().from("handbook_sections").select(`${COLS}, department_id`).eq("id", id).maybeSingle();
  if (error || !row) return { problem: "There is no such draft." };
  const r = row as BrandRow & { department_id: string | null };
  if (r.state !== "draft") return { problem: "That version isn't a waiting draft." };
  // a department page's draft (slice 4): scoped to its own department, checked as a department page
  const dept = r.section === DEPT_SECTION ? r.department_id : null;
  if (r.section === DEPT_SECTION && !dept) return { problem: "That draft names no department." };
  const section = r.section as SectionId | typeof DEPT_SECTION;
  if (!dept && !sectionOf(section as SectionId)) return { problem: "That isn't a handbook section." };
  const ok = dept ? checkDeptPage(r.fields) : checkSection(section as SectionId, r.fields);
  if ("problem" in ok) return ok;
  const now = new Date().toISOString();
  const same = <Q extends { eq: (c: string, v: string) => Q }>(q: Q): Q => (dept ? q.eq("section", DEPT_SECTION).eq("department_id", dept) : q.eq("section", section));
  const old = await same(db().from("handbook_sections").update({ state: "replaced" })).eq("state", "kept");
  if (old.error) return { problem: `Not kept: ${old.error.message}` };
  const kept = await db().from("handbook_sections").update({ state: "kept", fields: ok.fields, kept_by: by.slice(0, 320), kept_at: now }).eq("id", id).eq("state", "draft");
  if (kept.error) return { problem: `Not kept: ${kept.error.message}` };
  // older drafts of the same section are now behind what's kept
  await same(db().from("handbook_sections").update({ state: "discarded" })).eq("state", "draft").lt("version", r.version);
  await forgetHandbook();
  return { section, version: r.version, departmentId: dept };
}

/** Discards a waiting draft. The caller has checked the member is an owner. */
export async function discardDraft(id: string): Promise<{ ok: true } | { problem: string }> {
  const { error } = await db().from("handbook_sections").update({ state: "discarded" }).eq("id", id).eq("state", "draft");
  return error ? { problem: error.message } : { ok: true };
}

/** Every version of one section, newest first, for the Versions list. */
export async function loadSectionRows(section: SectionId): Promise<BrandRow[]> {
  const { data, error } = await db().from("handbook_sections").select(COLS).eq("section", section).order("version", { ascending: false }).limit(50);
  if (error) return [];
  return (data ?? []) as BrandRow[];
}
