// The community catalog (docs/packs.md, packs slice 7, decided 2026-11-29): packs people share with everyone on
// OPERATOR, kept as files in the public repo Operator-A/packs and merged only after a review. The repo's index.json
// lists each file with its version and sha256; a pack is offered only when its file matches that hash and passes
// checkPack, the same checks as an upload (core/pack-upload-rules.ts). The index never chooses an address: a file's
// path is always packs/<id>.json under the one catalog address. No database or network here, so
// `npm run check:pack-catalog` can feed it hostile indexes and files; core/pack-catalog.ts does the reading.
import { createHash } from "node:crypto";
import { PACK_ID, PACK_MAX_BYTES, type Pack } from "@/core/pack-rules";
import { checkPack, parsePackText } from "@/core/pack-upload-rules";
import { CATALOG_REPO } from "@/core/pack-market-view";
export { CATALOG_REPO };

/** Where the catalog is read from: the repo's main branch as raw files. A self-hoster may point it elsewhere (https only). */
export const CATALOG_URL = "https://raw.githubusercontent.com/Operator-A/packs/main/";
export const CATALOG_CAPS = { indexBytes: 100_000, entries: 200, fileBytes: PACK_MAX_BYTES, everyMs: 3_600_000, retryMs: 300_000 } as const;

/** One line of index.json. */
export interface CatalogEntry { id: string; kind: Pack["kind"]; version: number; sha256: string; merged: string | null; pr: number | null }
/** A community pack that passed every check, with where it came from. */
export interface CommunityPack { pack: Pack; merged: string | null; pr: number | null }

const HEX = /^[0-9a-f]{64}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A catalog address: https, no user or port, ending in a slash. Null when it isn't one, so the catalog is off. */
export function catalogBase(raw: string | undefined): string | null {
  const v = (raw ?? CATALOG_URL).trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" || u.username || u.password || u.port || u.search || u.hash) return null;
    return u.href.endsWith("/") ? u.href : `${u.href}/`;
  } catch { return null; }
}

/** A pack file's path in the repo, from its id alone. */
export const catalogFile = (id: string) => `packs/${id}.json`;
/** A pack file on GitHub, for "View it on GitHub". */
export const catalogFileHref = (id: string) => `${CATALOG_REPO}/blob/main/${catalogFile(id)}`;

/** index.json read into entries; a bad line is left out with its reason, so one mistake doesn't hide the rest. */
export function readIndex(text: string): { entries: CatalogEntry[]; problems: string[] } {
  if (typeof text !== "string" || new TextEncoder().encode(text).length > CATALOG_CAPS.indexBytes) return { entries: [], problems: [`index.json is at most ${CATALOG_CAPS.indexBytes / 1000} KB`] };
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { entries: [], problems: ["index.json isn’t JSON"] }; }
  const list = raw && typeof raw === "object" && Array.isArray((raw as { packs?: unknown }).packs) ? (raw as { packs: unknown[] }).packs : null;
  if (!list) return { entries: [], problems: ["index.json needs a packs list"] };
  const entries: CatalogEntry[] = [], problems: string[] = [];
  const seen = new Set<string>();
  for (const [i, x] of list.slice(0, CATALOG_CAPS.entries).entries()) {
    const e = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const id = typeof e.id === "string" && PACK_ID.test(e.id) ? e.id : null;
    const why = !id ? "id: 2 to 31 lowercase letters, digits or dashes"
      : seen.has(id) ? `${id} is listed twice`
      : e.kind !== "department" && e.kind !== "agent" ? `${id}: kind is department or agent`
      : !Number.isInteger(e.version) || (e.version as number) < 1 || (e.version as number) > 9999 ? `${id}: version is a whole number from 1 to 9999`
      : typeof e.sha256 !== "string" || !HEX.test(e.sha256) ? `${id}: sha256 is 64 lowercase hex characters`
      : e.file != null && e.file !== catalogFile(id) ? `${id}: its file is ${catalogFile(id)}`
      : e.merged != null && (typeof e.merged !== "string" || !DAY.test(e.merged) || Number.isNaN(Date.parse(e.merged))) ? `${id}: merged is a date like 2026-11-20`
      : e.pr != null && (!Number.isInteger(e.pr) || (e.pr as number) < 1) ? `${id}: pr is a pull request number`
      : null;
    if (why) { problems.push(`Line ${i + 1}: ${why}`); continue; }
    seen.add(id!);
    entries.push({ id: id!, kind: e.kind as Pack["kind"], version: e.version as number, sha256: e.sha256 as string, merged: (e.merged as string | undefined) ?? null, pr: (e.pr as number | undefined) ?? null });
  }
  if (list.length > CATALOG_CAPS.entries) problems.push(`index.json lists at most ${CATALOG_CAPS.entries} packs; the rest are left out`);
  return { entries, problems };
}

export const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

/** One listed file checked: it matches its hash, passes checkPack, and is the id, kind and version the index says. */
export function checkEntry(e: CatalogEntry, text: string, appVersion: string, builtIn: readonly string[]): { ok: CommunityPack } | { problems: string[] } {
  if (sha256(text) !== e.sha256) return { problems: [`${e.id}: the file doesn’t match its sha256 in index.json`] };
  const parsed = parsePackText(text);
  if ("problem" in parsed) return { problems: [`${e.id}: ${parsed.problem}`] };
  const c = checkPack(parsed.raw, appVersion, builtIn);
  if ("problems" in c) return { problems: c.problems.map((p) => `${e.id}: ${p}`) };
  const p = c.pack;
  const off = [p.id !== e.id && `its id is ${p.id}, not ${e.id}`, p.kind !== e.kind && `it’s a ${p.kind} pack, not ${e.kind}`, p.version !== e.version && `it’s version ${p.version}, not ${e.version}`].filter(Boolean);
  if (off.length) return { problems: off.map((w) => `${e.id}: ${w}`) };
  return { ok: { pack: p, merged: e.merged, pr: e.pr } };
}

/** "Merged Nov 20, pull request #12", or what's known of it. */
export function mergedWords(c: { merged: string | null; pr: number | null }): string | null {
  const day = c.merged ? new Date(`${c.merged}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : null;
  if (day && c.pr) return `${day}, pull request #${c.pr}`;
  return day ?? (c.pr ? `Pull request #${c.pr}` : null);
}

/**
 * The community packs a business sees: the catalog's, and the copies it kept when it added one (so a pack that left
 * the repo still has a page), the higher version of each. Never one with a built-in id, or an id the business uses
 * for a pack it uploaded or exported: its own file wins.
 */
export function communityHere(catalog: readonly CommunityPack[], copies: readonly Pack[], builtIn: readonly string[], ownIds: readonly string[]): (CommunityPack & { kept: boolean })[] {
  const skip = new Set([...builtIn, ...ownIds]);
  const out = new Map<string, CommunityPack & { kept: boolean }>();
  for (const c of catalog) if (!skip.has(c.pack.id)) out.set(c.pack.id, { ...c, kept: false });
  for (const p of copies) {
    if (skip.has(p.id)) continue;
    const had = out.get(p.id);
    if (!had) out.set(p.id, { pack: p, merged: null, pr: null, kept: true });
    else if (had.pack.kind === p.kind && p.version > had.pack.version) out.set(p.id, { pack: p, merged: had.merged, pr: had.pr, kept: true });
  }
  return [...out.values()];
}
