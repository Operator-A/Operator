import "server-only";
// Live events (docs/live-events.md, slice 1): what happens to a signed event, as the business it was
// sent to (the hook route wraps everything here in withOrg). The rules are in core/event-rules.ts; the
// signature is checked in integrations/mcp.ts before anything here runs.
//
// A kept event starts only the jobs the owner saved with it as a start (dashboard/job-starts.ts, job starts slice 1, decided
// 2026-12-19), which writes its outcome. It never picks a step, recipient, URL, product or category.
import { db } from "@/core/db";
import { KEEP_DAYS, type EventFacts, type EventSource } from "@/core/event-rules";
import type { RequestFacts } from "@/core/start-link-rules";

const DAY = 24 * 3600_000;

/** Keeps a signed event. Null when the service already sent it (a retry): it is never kept twice. */
export async function keepEvent(source: EventSource, providerId: string, facts: EventFacts): Promise<string | null> {
  const { data, error } = await db().from("inbound_events").insert({ source, event_type: facts.type, provider_id: providerId, facts }).select("id").single();
  if (error) { if (error.code === "23505") return null; throw new Error(error.message); }
  return data.id as string;
}

/** Drops event rows older than KEEP_DAYS. Returns how many. */
export async function pruneEvents(now = Date.now()): Promise<number> {
  const { data, error } = await db().from("inbound_events").delete().lt("received_at", new Date(now - KEEP_DAYS * DAY).toISOString()).select("id");
  if (error) throw new Error(error.message);
  return data?.length ?? 0;
}

/**
 * Keeps a request from another app (job starts slice 2) in the same log, source 'api', once its token checked out. Null when
 * the caller already sent it (the same Idempotency-Key): it is never kept twice.
 */
export async function keepRequest(providerId: string, facts: RequestFacts): Promise<string | null> {
  const { data, error } = await db().from("inbound_events").insert({ source: "api", event_type: facts.type, provider_id: providerId, facts }).select("id").single();
  if (error) { if (error.code === "23505") return null; throw new Error(error.message); }
  return data.id as string;
}
