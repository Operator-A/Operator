// The community catalog's address (docs/job-maps.md, decided 2026-11-29): files people share with everyone on OPERATOR, kept
// in the public repo Operator-A/packs and merged only after a review. Only its jobs are read (core/jobs-catalog.ts);
// department and agent packs left with the agents (decided 2026-12-13) and skills were removed (decided 2026-12-22).
// No database or network here.
import { createHash } from "node:crypto";
import { PACK_MAX_BYTES } from "@/core/pack-rules";

/** Where the catalog is read from: the repo's main branch as raw files. A self-hoster may point it elsewhere (https only). */
export const CATALOG_URL = "https://raw.githubusercontent.com/Operator-A/packs/main/";
export const CATALOG_CAPS = { indexBytes: 100_000, entries: 200, fileBytes: PACK_MAX_BYTES, everyMs: 3_600_000, retryMs: 300_000 } as const;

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

/** A catalog file's sha256, as index.json lists it. */
export const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
