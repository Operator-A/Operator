import "server-only";
// The shared brain, slice 4 (docs/shared-brain.md, card 233): Avery's two tools for it, offered in the
// setup interview and in chat.
//
// - Businesses like yours (read): she names a topic from a fixed list (BRAIN_TOPICS), nothing else.
//   A deployment that hosts many businesses (core/admin-org.ts) answers through similarBusinesses
//   (core/shared-brain.ts) with counts said by code from the live count and lessons from OPERATOR's playbook.
//   A deployment for one business has no shared brain, so the tool isn't offered. Code, not the model, shows the founder what she was given (similarNote).
// - Kind of business (report, setup only): she picks one from BUSINESS_KINDS; code saves it after a run
//   that finishes, and only when the owner hasn't picked one on Settings > Shared brain.
import { hostsManyBusinesses } from "@/core/admin-org";
import { similarBusinesses } from "@/core/shared-brain";
import { brainSettings, savedSnapshot } from "@/core/brain";
import { workedBlock, workedNote, type Similar} from "@/core/brain-rules";

/**
 * Slice 4b (card 234): what has worked for the action types an agent holds, handed to it by code before
 * it drafts (a deployment that hosts many businesses; null on one for a single business or when nothing came back). The block goes in
 * its prompt; the note goes on each approval card it stages, so the owner sees what it was shown.
 */
export async function workedFor(actionTypes: readonly string[]): Promise<{ block: string; note: string } | null> {
  const types = [...new Set(actionTypes)].slice(0, 3);
  if (!hostsManyBusinesses() || !types.length) return null;
  const [s, snap] = await Promise.all([brainSettings(), savedSnapshot()]);
  const got = await Promise.all(types.map((action) => similarBusinesses({ topic: "approvals", kind: s.kind, revenue: snap?.revenue_band ?? "unknown", action })));
  const merged: Similar = { counts: got.flatMap((g) => g?.counts ?? []), playbook: [] };
  const seen = new Set<string>();
  for (const l of got.flatMap((g) => g?.playbook ?? [])) if (!seen.has(l.title)) { seen.add(l.title); merged.playbook.push(l); }
  merged.playbook = merged.playbook.slice(0, 3);
  const block = workedBlock(merged), note = workedNote(merged);
  return block && note ? { block, note } : null;
}
