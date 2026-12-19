// Start a job from another app (docs/live-events.md, job starts slice 2, decided 2026-12-19): the start link's shapes and
// what a request may carry. Pure: no database, no network, no crypto, so the job editor can use the words and
// `npm run check:start-link` can test every rule. Tokens are made and hashed in core/start-link.ts.
//
// A request only says "start this job". It starts only a job whose saved map has From another app on, with that job's own
// token. What it carries (a note and up to 12 named facts) is cut in code and reaches the steps as data, never as
// instructions: it never picks a step, recipient, URL, product or category.

/** In code: how big a request may be and what it may carry. */
export const LINK_CAPS = { bodyBytes: 16 * 1024, note: 2000, facts: 12, value: 200 } as const;
export const TOKEN_PREFIX = "op_start_";
/** A start token: the prefix and 32 base64url characters (192 random bits), shown once. */
export const TOKEN = /^op_start_[A-Za-z0-9_-]{32}$/;
/** A start id, the last part of the address: "st_" and 16 base64url characters (96 random bits). */
export const START_ID = /^st_[A-Za-z0-9_-]{16}$/;
/** A fact's name: lower case, digits and underscores, starting with a letter. */
export const FACT_NAME = /^[a-z][a-z0-9_]{0,39}$/;
/** An Idempotency-Key a caller may send, so its retry is a duplicate. */
export const IDEM_KEY = /^[A-Za-z0-9_.:-]{8,64}$/;

/** The start address of a job: /api/start/<org>/<job>/<start id>. */
export const startPath = (org: string, job: string, startId: string) => `/api/start/${org}/${job}/${startId}`;

/** The token from an Authorization header, or null when it isn't a start token. */
export function bearerOf(header: string | null): string | null {
  const m = /^Bearer\s+(\S+)$/.exec((header ?? "").trim());
  return m && TOKEN.test(m[1]) ? m[1] : null;
}

/** What a request from another app carries once read: the note and named facts, cut in code. Kept like an event. */
export interface RequestFacts {
  type: "api.request";
  label: string;
  /** The job the request named, by its title as saved (code's words). */
  job: string;
  ids: Record<string, string>;
  /** Number facts, as sent (finite numbers only). */
  numbers: Record<string, number>;
  /** Text facts, cut: the caller's words, untrusted. */
  texts: Record<string, string>;
  /** The note, cut: the caller's words, untrusted. */
  untrusted: string | null;
  /** Send a test: a sample request that starts a practice run. */
  test: boolean;
}

const plain = (v: string, n: number) => {
  const s = v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

/**
 * Reads a request's body: empty is fine (start with nothing). A note (text) and facts (an object of at most 12 names, each a
 * string or a number). Anything else in the body is left out and listed. A problem when it can't be read at all.
 */
export function readRequest(raw: string, job: string, test = false): { facts: RequestFacts; left: string[] } | { problem: string } {
  if (raw.length > LINK_CAPS.bodyBytes) return { problem: `The body is over ${LINK_CAPS.bodyBytes / 1024} KB.` };
  let body: unknown = {};
  if (raw.trim()) { try { body = JSON.parse(raw); } catch { return { problem: "The body isn’t JSON." }; } }
  if (!body || typeof body !== "object" || Array.isArray(body)) return { problem: "The body must be a JSON object." };
  const b = body as Record<string, unknown>;
  const left: string[] = Object.keys(b).filter((k) => k !== "note" && k !== "facts").slice(0, 10);
  if (b.note !== undefined && typeof b.note !== "string") return { problem: "note must be text." };
  const note = typeof b.note === "string" && b.note.trim() ? plain(b.note, LINK_CAPS.note) : null;
  const f = b.facts ?? {};
  if (!f || typeof f !== "object" || Array.isArray(f)) return { problem: "facts must be an object of names and values." };
  const numbers: Record<string, number> = {}, texts: Record<string, string> = {};
  let n = 0;
  for (const [k, v] of Object.entries(f as Record<string, unknown>)) {
    if (!FACT_NAME.test(k)) { left.push(`facts.${k.slice(0, 40)}`); continue; }
    if (n >= LINK_CAPS.facts) { left.push(`facts.${k}`); continue; }
    if (typeof v === "number" && Number.isFinite(v)) { numbers[k] = v; n++; }
    else if (typeof v === "string" && v.trim()) { texts[k] = plain(v, LINK_CAPS.value); n++; }
    else if (typeof v === "boolean") { texts[k] = v ? "yes" : "no"; n++; }
    else left.push(`facts.${k}`);
  }
  return { facts: { type: "api.request", label: "From another app", job: plain(job, 80), ids: {}, numbers, texts, untrusted: note, test }, left };
}

/** The sample request Send a test starts a practice run with. */
export const SAMPLE_BODY = JSON.stringify({ note: "A test from the job editor", facts: { source: "test", amount: 42 } });

/** The example the editor shows, with the address and token as placeholders the owner fills in. */
export const exampleCurl = (address: string) =>
  `curl -X POST ${address} \\\n  -H "Authorization: Bearer [token]" \\\n  -H "Content-Type: application/json" \\\n  -d '{"note":"New signup form","facts":{"company":"Acme Co","seats":40}}'`;
