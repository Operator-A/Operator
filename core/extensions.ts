import "server-only";
// The one place the app reaches the cloud layer's slots (docs/extensions.md). "operator-extensions"
// is core/extensions/none.ts in the open edition and ee/index.ts in the cloud edition; only this
// file imports it (check:open-core).
import ext from "operator-extensions";
import type { Extensions } from "@/core/extension-types";
import type { Similar, SimilarAsk } from "@/core/brain-rules";
import { readHowTo, type CheckTile, type SetupHowTo } from "@/core/setup-check-rules";

export const extensions: Extensions = ext;
export const edition = () => extensions.edition;

/** Once per scheduler round, after every business (the cloud edition's weekly shared-brain sync). Never throws. */
export async function afterSchedule(now: number): Promise<string | null> {
  try { return await extensions.afterSchedule(now); }
  catch (e) { return `failed: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`; }
}

/** Businesses like this one (card 233): null in the open edition, and when the shared brain can't be read. Never throws. */
export async function similarBusinesses(ask: SimilarAsk): Promise<Similar | null> {
  try { return await extensions.similarBusinesses(ask); } catch { return null; }
}

/** Staff-reviewed how-tos for one tool's setup check (card 285), each checked again here; empty when none or unreadable. Never throws. */
export async function setupHowTos(tile: CheckTile): Promise<SetupHowTo[]> {
  try {
    const got = await extensions.setupHowTos(tile);
    return got.flatMap((h) => { const r = readHowTo(h); return "howTo" in r && r.howTo.tile === tile ? [r.howTo] : []; });
  } catch { return []; }
}
