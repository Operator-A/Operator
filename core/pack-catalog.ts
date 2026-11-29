import "server-only";
// Reads the community catalog (docs/packs.md, packs slice 7): index.json, then each listed file, from the one catalog
// address (core/pack-catalog-rules.ts; PACK_CATALOG_URL may point a self-hosted OPERATOR elsewhere, https only, or
// turn it off when empty). At most once an hour per server, a few minutes after a failure; no redirects, a size cap
// on every file, and nothing sent but a GET. Every pack is checked again here before it's offered; one that fails is
// left out. It's public data, the same for every business, so one copy is kept for all of them. OPERATOR never
// writes to GitHub.
import { PACKS } from "@/core/packs";
import { OPERATOR_VERSION } from "@/core/version";
import { CATALOG_CAPS, catalogBase, catalogFile, checkEntry, readIndex, type CommunityPack } from "@/core/pack-catalog-rules";

export type CatalogState = "ok" | "down" | "off";
export interface Catalog { state: CatalogState; packs: CommunityPack[]; problems: string[] }

const BUILT_IN = PACKS.map((p) => p.id);
let kept: { at: number; ttl: number; value: Catalog } | null = null;
let reading: Promise<Catalog> | null = null;

/** One file from the catalog as text, refused over `cap` bytes. */
async function text(url: string, cap: number): Promise<string> {
  const res = await fetch(url, { method: "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`${res.status}`);
  if (Number(res.headers.get("content-length") ?? 0) > cap) throw new Error("too big");
  const body = await res.text();
  if (new TextEncoder().encode(body).length > cap) throw new Error("too big");
  return body;
}

async function read(): Promise<Catalog> {
  const base = catalogBase(process.env.PACK_CATALOG_URL);
  if (!base) return { state: "off", packs: [], problems: [] };
  let idx: string;
  try { idx = await text(`${base}index.json`, CATALOG_CAPS.indexBytes); } catch { return { state: "down", packs: [], problems: [] }; }
  const { entries, problems } = readIndex(idx);
  const files = await Promise.all(entries.map((e) => text(`${base}${catalogFile(e.id)}`, CATALOG_CAPS.fileBytes).then((t) => t, () => null)));
  const packs: CommunityPack[] = [];
  entries.forEach((e, i) => {
    const t = files[i];
    if (t == null) { problems.push(`${e.id}: its file couldn’t be read`); return; }
    const c = checkEntry(e, t, OPERATOR_VERSION, BUILT_IN);
    if ("ok" in c) packs.push(c.ok); else problems.push(...c.problems);
  });
  return { state: "ok", packs, problems };
}

/** The community catalog, read at most once an hour (a few minutes after a failure). Never throws. */
export async function communityCatalog(): Promise<Catalog> {
  if (kept && Date.now() - kept.at < kept.ttl) return kept.value;
  reading ??= read().catch((): Catalog => ({ state: "down", packs: [], problems: [] })).then((value) => {
    kept = { at: Date.now(), ttl: value.state === "down" ? CATALOG_CAPS.retryMs : CATALOG_CAPS.everyMs, value };
    reading = null;
    return value;
  });
  return reading;
}

/** One community pack from the catalog by id and kind, or null. */
export async function catalogPackById<K extends CommunityPack["pack"]["kind"]>(id: string, kind: K): Promise<Extract<CommunityPack["pack"], { kind: K }> | null> {
  const c = (await communityCatalog()).packs.find((x) => x.pack.id === id && x.pack.kind === kind);
  return (c?.pack as Extract<CommunityPack["pack"], { kind: K }> | undefined) ?? null;
}
