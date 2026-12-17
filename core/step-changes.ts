import "server-only";
// What each job step changed (changes list, decided 2026-12-17): one read of the run's cards, as they stand now, plus the
// proposals the safety check refused that the step kept on its row. Reads only, through db(), so only this business's rows.
// The rows and words are worked out in core/step-changes-rules.ts.
import { db } from "@/core/db";
import { isUuid } from "@/core/job-rules";
import { changeFields } from "@/core/recap-rules";
import { changesOf, type CardFacts, type StepChange } from "@/core/step-changes-rules";
import type { Preview } from "@/core/jobmap-rules";

/** Each tool step's rows, by step key. Empty when the read fails, so the page still shows. */
export async function stepChanges(rows: readonly { key: string; action_ids: readonly string[]; previews: readonly Preview[] | null }[]): Promise<Record<string, StepChange[]>> {
  const ids = [...new Set(rows.flatMap((r) => r.action_ids.filter(isUuid)))].slice(0, 300);
  const { data, error } = ids.length
    ? await db().from("agent_actions").select("id, status, reason, decided_at, executed_at, approvals(title, preview)").in("id", ids)
    : { data: [], error: null };
  const cards = new Map<string, CardFacts>();
  for (const a of (error ? [] : data ?? []) as { id: string; status: string; reason: string | null; decided_at: string | null; executed_at: string | null; approvals: unknown }[]) {
    const ap = (Array.isArray(a.approvals) ? a.approvals[0] : a.approvals) as { title?: string; preview?: unknown } | null;
    cards.set(a.id, { id: a.id, status: a.status, title: ap?.title ?? "A card", fields: changeFields(ap?.preview ?? null), decidedAt: a.decided_at, executedAt: a.executed_at, reason: a.reason });
  }
  const out: Record<string, StepChange[]> = {};
  for (const r of rows) {
    const mine = r.action_ids.flatMap((id) => (cards.has(id) ? [cards.get(id)!] : []));
    const notMade = (r.previews ?? []).flatMap((p) => (p.refused ? [{ title: p.title, why: p.refused }] : []));
    if (mine.length || notMade.length) out[r.key] = changesOf(mine, notMade);
  }
  return out;
}
