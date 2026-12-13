import "server-only";
// A business's own packs (docs/packs.md, packs slice 6): files the owner uploaded or exported, kept in org_packs for
// that business only (db() scopes every read and write to it). Each saved pack is checked again on every read by the
// same code that checked it at upload (core/pack-upload-rules.ts), so one that a newer check refuses is left out
// rather than offered. Installing one is the same install as a built-in pack (core/pack-install.ts): everything off.
// From packs slice 7 it also keeps a copy of each community pack the business added (source "community"), so the
// department keeps its newer-version offers and Reset even if the pack later leaves the catalog.
import { db } from "@/core/db";
import { PACKS, packById } from "@/core/packs";
import { checkPack} from "@/core/pack-upload-rules";
import { OPERATOR_VERSION } from "@/core/version";
import type { Pack } from "@/core/pack-rules";

export type OrgPackSource = "upload" | "export" | "community";
export interface OrgPack { pack: Pack; source: OrgPackSource; addedBy: string; addedAt: string }

const BUILT_IN = PACKS.map((p) => p.id);
const COLS = "id, kind, version, body, source, added_by, added_at";
type RowShape = { id: string; kind: string; version: number; body: unknown; source: string; added_by: string; added_at: string };

const read = (r: RowShape): OrgPack | null => {
  const c = checkPack(r.body, OPERATOR_VERSION, BUILT_IN);
  if ("problems" in c || c.pack.id !== r.id || c.pack.kind !== r.kind) return null;
  return { pack: c.pack, source: r.source === "export" || r.source === "community" ? r.source : "upload", addedBy: String(r.added_by), addedAt: String(r.added_at) };
};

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

/**
 * After a community pack is added (or its newer version taken), keeps a copy of it in this business's packs. Does
 * nothing for a built-in pack, for one the business uploaded or exported, or when the copy is already as new.
 */
export async function keepCommunityCopy(p: Pack, by: string): Promise<void> {
  if (packById(p.id, p.kind)) return;
  const had = await db().from("org_packs").select("kind, version, source").eq("id", p.id).maybeSingle();
  if (had.error) return;
  const h = had.data as { kind: string; version: number; source: string } | null;
  if (h && (h.source !== "community" || h.kind !== p.kind || h.version >= p.version)) return;
  const c = checkPack(p, OPERATOR_VERSION, BUILT_IN);
  if ("problems" in c) return;
  await db().from("org_packs").upsert({ id: p.id, kind: p.kind, version: p.version, name: p.name, body: c.pack, source: "community", added_by: by.slice(0, 320), added_at: new Date().toISOString() }, { onConflict: "id" });
}
