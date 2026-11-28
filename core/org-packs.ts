import "server-only";
// A business's own packs (docs/packs.md, packs slice 6): files the owner uploaded or exported, kept in org_packs for
// that business only (db() scopes every read and write to it). Each saved pack is checked again on every read by the
// same code that checked it at upload (core/pack-upload-rules.ts), so one that a newer check refuses is left out
// rather than offered. Installing one is the same install as a built-in pack (core/pack-install.ts): everything off.
import { db } from "@/core/db";
import { PACKS, packById } from "@/core/packs";
import { checkPack, replaceProblem } from "@/core/pack-upload-rules";
import { OPERATOR_VERSION } from "@/core/version";
import type { Pack } from "@/core/pack-rules";

export interface OrgPack { pack: Pack; source: "upload" | "export"; addedBy: string; addedAt: string }

const BUILT_IN = PACKS.map((p) => p.id);
const COLS = "id, kind, version, body, source, added_by, added_at";
type RowShape = { id: string; kind: string; version: number; body: unknown; source: string; added_by: string; added_at: string };

const read = (r: RowShape): OrgPack | null => {
  const c = checkPack(r.body, OPERATOR_VERSION, BUILT_IN);
  if ("problems" in c || c.pack.id !== r.id || c.pack.kind !== r.kind) return null;
  return { pack: c.pack, source: r.source === "export" ? "export" : "upload", addedBy: String(r.added_by), addedAt: String(r.added_at) };
};

/** This business's own packs that still pass every check, newest first. [] before the org_packs migration. */
export async function orgPacks(): Promise<OrgPack[]> {
  const { data, error } = await db().from("org_packs").select(COLS).order("added_at", { ascending: false });
  if (error) return [];
  return ((data ?? []) as RowShape[]).map(read).filter((x): x is OrgPack => !!x);
}

/** One of this business's own packs by id, of either kind, or null. */
export async function orgPack(id: string): Promise<OrgPack | null> {
  const { data, error } = await db().from("org_packs").select(COLS).eq("id", id).maybeSingle();
  return error || !data ? null : read(data as RowShape);
}

/** One of this business's own packs by id and kind, or null. */
export async function orgPackById<K extends Pack["kind"]>(id: string, kind: K): Promise<(OrgPack & { pack: Extract<Pack, { kind: K }> }) | null> {
  const p = await orgPack(id);
  return p && p.pack.kind === kind ? (p as OrgPack & { pack: Extract<Pack, { kind: K }> }) : null;
}

/** A pack by id and kind for an install, an update offer or a reset: built in first, else this business's own. */
export async function findPack<K extends Pack["kind"]>(id: string, kind: K): Promise<Extract<Pack, { kind: K }> | null> {
  return packById(id, kind) ?? (await orgPackById(id, kind))?.pack ?? null;
}

/**
 * Keeps a checked pack in this business's packs. The same id at a higher version replaces it (departments added from
 * the lower one are then offered the newer version); a lower or equal version, or another kind, is refused.
 */
export async function saveOrgPack(raw: unknown, by: string, source: "upload" | "export"): Promise<{ pack: Pack; replaced: boolean }> {
  const c = checkPack(raw, OPERATOR_VERSION, BUILT_IN);
  if ("problems" in c) throw new Error(`Not saved: ${c.problems.join("; ")}.`);
  const p = c.pack;
  const had = await db().from("org_packs").select("kind, version").eq("id", p.id).maybeSingle();
  if (had.error) throw new Error(/org_packs/.test(had.error.message) ? "Uploaded packs need the org_packs migration." : had.error.message);
  const clash = replaceProblem(had.data as { kind: string; version: number } | null, p);
  if (clash) throw new Error(`${clash}.`);
  const row = { id: p.id, kind: p.kind, version: p.version, name: p.name, body: p, source, added_by: by.slice(0, 320), added_at: new Date().toISOString() };
  const { error } = await db().from("org_packs").upsert(row, { onConflict: "id" });
  if (error) throw new Error(error.message);
  return { pack: p, replaced: !!had.data };
}

/** Takes a pack out of this business's packs. Departments and agents already added from it stay as they are. */
export async function removeOrgPack(id: string): Promise<boolean> {
  const { data, error } = await db().from("org_packs").delete().eq("id", id).select("id");
  if (error) throw new Error(error.message);
  return !!data?.length;
}
