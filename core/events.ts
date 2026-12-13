import "server-only";
// Live events (docs/live-events.md, slice 1): what happens to a signed event, as the business it was
// sent to (the hook route wraps everything here in withOrg). The rules are in core/event-rules.ts; the
// signature is checked in integrations/mcp.ts before anything here runs.
//
// Since chains were removed (jobs slice 2, decided 2026-12-12) an event starts nothing: it is kept, with its outcome
// saying so, until jobs can start on events. It never picks an agent, recipient, URL, product or category.
import { db } from "@/core/db";
import { EVENT_BY_TYPE, KEEP_DAYS, NOTHING_STARTS, type EventFacts, type EventSource, type EventType } from "@/core/event-rules";

const DAY = 24 * 3600_000;

/** Keeps a signed event. Null when the service already sent it (a retry): it is never kept twice. */
export async function keepEvent(source: EventSource, providerId: string, facts: EventFacts): Promise<string | null> {
  const { data, error } = await db().from("inbound_events").insert({ source, event_type: facts.type, provider_id: providerId, facts }).select("id").single();
  if (error) { if (error.code === "23505") return null; throw new Error(error.message); }
  return data.id as string;
}

/** Writes on a kept event's row that nothing started from it (no job starts on events yet). Runs after the service has its answer. */
export async function startForEvent(_origin: string, id: string): Promise<string> {
  const { error } = await db().from("inbound_events").update({ outcome: NOTHING_STARTS }).eq("id", id);
  if (error) console.error("[events] outcome", error.message);
  return NOTHING_STARTS;
}

/** Drops event rows older than KEEP_DAYS. Returns how many. */
export async function pruneEvents(now = Date.now()): Promise<number> {
  const { data, error } = await db().from("inbound_events").delete().lt("received_at", new Date(now - KEEP_DAYS * DAY).toISOString()).select("id");
  if (error) throw new Error(error.message);
  return data?.length ?? 0;
}

export interface EventRow { id: string; label: string; at: string; outcome: string | null; test: boolean; held: number }

/** The newest events, for Status. */
export async function recentEvents(limit = 20): Promise<EventRow[]> {
  const { data, error } = await db().from("inbound_events").select("id, event_type, facts, outcome, held, received_at").order("received_at", { ascending: false }).limit(limit);
  if (error) return [];
  return (data ?? []).map((r) => ({
    id: r.id as string,
    label: EVENT_BY_TYPE[r.event_type as EventType]?.label ?? String(r.event_type),
    at: r.received_at as string,
    outcome: (r.outcome as string | null) ?? null,
    test: (r.facts as EventFacts | null)?.test === true,
    held: ((r.held as string[] | null) ?? []).length,
  }));
}
