import "server-only";
// The Handbook's store (docs/handbook.md; the brand book's store until handbook slice 1): handbook_sections, one row
// per version of a section (About us, the Policies, the Voice sections). Department pages are saved rules now
// (docs/rules.md, saved rules slice 3): rows with section 'dept' are never read.
// Pure rules are in core/handbook-rules.ts. Reads and writes go through db(), scoped to the current org.
// A draft never reaches a run: only keepDraft (the owner's tap, checked with asRole by the caller) makes
// a version count. Before the migration is applied every read here answers "nothing kept".
import { db } from "@/core/db";
import { orgId } from "@/core/tenancy";
import {
  handbookCard, checkSection, draftsOf, keptOf, nextVersion, sectionOf,
  type BrandRow, type BrandSource, type Fields, type Kept, type SectionId,
} from "@/core/handbook-rules";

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

const cache = new Map<string, { rows: BrandRow[]; at: number }>();
const TTL_MS = 60_000;
/** Every kept general row: one indexed read, cached for a minute per business. */
async function keptRows(): Promise<BrandRow[]> {
  const org = await orgId();
  const hit = cache.get(org);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.rows;
  const { data, error } = await db().from("handbook_sections").select(COLS).eq("state", "kept").is("department_id", null).limit(80);
  if (error && !/handbook_sections|department_id/.test(error.message)) console.error("[handbook] card", error.message);
  const rows = error ? [] : (data ?? []) as BrandRow[];
  cache.set(org, { rows, at: Date.now() });
  return rows;
}

/** The handbook card for a run, built in code from kept rows (the general chapters). "" with nothing kept. */
export async function loadHandbookCard(): Promise<string> {
  return handbookCard(keptOf(await keptRows()));
}

/**
 * "Yes, still true" (slice 4): the owner looked at a kept section and it still holds. Only the
 * date it was last looked at changes; nothing agents read does. The caller has checked the member is an owner.
 */
export async function confirmKept(id: string): Promise<{ section: string } | { problem: string }> {
  const { data, error } = await db().from("handbook_sections").update({ checked_at: new Date().toISOString() }).eq("id", id).eq("state", "kept").is("department_id", null).select("section").maybeSingle();
  if (error) return { problem: /checked_at/.test(error.message) ? "Still true? isn't set up yet (its migration hasn't been applied)." : `Not saved: ${error.message}` };
  if (!data) return { problem: "That version isn't the kept one any more." };
  await forgetHandbook();
  return { section: String(data.section) };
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
export async function keepDraft(id: string, by: string): Promise<{ section: SectionId; version: number } | { problem: string }> {
  const { data: row, error } = await db().from("handbook_sections").select(COLS).eq("id", id).is("department_id", null).maybeSingle();
  if (error || !row) return { problem: "There is no such draft." };
  const r = row as BrandRow;
  if (r.state !== "draft") return { problem: "That version isn't a waiting draft." };
  const section = r.section as SectionId;
  if (!sectionOf(section)) return { problem: "That isn't a handbook section." };
  const ok = checkSection(section, r.fields);
  if ("problem" in ok) return ok;
  const now = new Date().toISOString();
  const old = await db().from("handbook_sections").update({ state: "replaced" }).eq("section", section).eq("state", "kept");
  if (old.error) return { problem: `Not kept: ${old.error.message}` };
  const kept = await db().from("handbook_sections").update({ state: "kept", fields: ok.fields, kept_by: by.slice(0, 320), kept_at: now }).eq("id", id).eq("state", "draft");
  if (kept.error) return { problem: `Not kept: ${kept.error.message}` };
  // older drafts of the same section are now behind what's kept
  await db().from("handbook_sections").update({ state: "discarded" }).eq("section", section).eq("state", "draft").lt("version", r.version);
  await forgetHandbook();
  return { section, version: r.version };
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
