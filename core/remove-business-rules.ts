// Removing a business (docs/tenancy.md "Removing a business", decided 2026-12-16): the pure rules. Only an owner of the
// admin business (core/admin-org.ts) removes one, never the admin business itself, and only after typing its exact name.
// No database, no env, so check:remove-business can test it.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface RemoveAsk {
  /** The signed-in person's business and role. */
  me: { orgId: string; role: string };
  /** The admin business's id (adminOrgId()), or null where none is set. */
  adminId: string | null;
  /** The business to remove, and its name as saved on its row (read on the server, never from the form). */
  target: { id: string; name: string } | null;
  /** What the person typed to confirm. */
  typed: unknown;
}

/** The typed name matches the business's own name exactly (spaces at the ends aside; letter case counts). */
export function nameMatches(typed: unknown, name: string): boolean {
  return typeof typed === "string" && name.trim() !== "" && typed.trim() === name.trim();
}

/** Settings > Businesses: only owners of the admin business see it (and only where one is set). */
export function seesBusinesses(me: { orgId: string; role: string } | null | undefined, adminId: string | null): boolean {
  return !!me && !!adminId && me.orgId === adminId && me.role === "owner";
}

/** Why this removal can't go ahead, or null when it can. */
export function removeBlock(a: RemoveAsk): string | null {
  if (!a.adminId) return "Removing a business needs an admin business on this deployment.";
  if (!seesBusinesses(a.me, a.adminId)) return "Only owners of the admin business can remove a business.";
  if (!a.target || !UUID.test(a.target.id)) return "That business doesn't exist.";
  if (a.target.id === a.adminId) return "The admin business can't be removed.";
  if (!nameMatches(a.typed, a.target.name)) return "Type the business's name exactly to remove it.";
  return null;
}

/** Stored files grouped by bucket, at most `size` names a batch (the storage API removes a list at a time). */
export function fileBatches(files: readonly { bucket: string; name: string }[], size = 100): { bucket: string; names: string[] }[] {
  const by = new Map<string, string[]>();
  for (const f of files) {
    if (!f.bucket || !f.name) continue;
    const list = by.get(f.bucket) ?? [];
    if (!list.includes(f.name)) list.push(f.name);
    by.set(f.bucket, list);
  }
  const out: { bucket: string; names: string[] }[] = [];
  for (const [bucket, names] of [...by.entries()].sort(([x], [y]) => x.localeCompare(y)))
    for (let i = 0; i < names.length; i += size) out.push({ bucket, names: names.slice(i, i + size) });
  return out;
}

/** What went, in the words the confirm page and the audit line use. Counts are worked out here, never by a model. */
export interface RemovedSummary { people: number; jobs: number; runs: number; connections: number; files: number; rows: number }

export function removedSummary(counts: readonly { tbl: string; n: number }[], files: number): RemovedSummary {
  const of = (t: string) => counts.filter((c) => c.tbl === t).reduce((s, c) => s + (Number.isFinite(c.n) && c.n > 0 ? c.n : 0), 0);
  const rows = counts.reduce((s, c) => s + (Number.isFinite(c.n) && c.n > 0 ? c.n : 0), 0);
  return { people: of("members"), jobs: of("job_maps"), runs: of("agent_runs"), connections: of("mcp_connections"), files: Math.max(0, files), rows };
}
