import "server-only";
// Removing a business (docs/tenancy.md "Removing a business", decided 2026-12-16). An owner of the admin business
// (core/admin-org.ts) removes another business with all its data: its stored files first, then every row it has in
// one database transaction (remove_business, which finds the tables from the catalog), then one line on the admin
// business's own Audit log. The rules (core/remove-business-rules.ts) are checked here again on the server, with the
// name read from the business's own row, never from the form. Nothing outside OPERATOR is touched: apps the business
// connected (a Shopify store, a Google sign-in, a Claude routine) aren't disconnected there.
import { adminOrgId } from "@/core/admin-org";
import { audit } from "@/core/audit";
import { adminBusinesses, businessFiles, businessSize, orgRowName, removeBusinessRows, removeStoredFiles } from "@/core/db";
import { fileBatches, removeBlock, removedSummary, seesBusinesses, type RemovedSummary } from "@/core/remove-business-rules";
import { scrubSecrets } from "@/core/mcp-rules";

export type RemoveResult = { ok: true; name: string; removed: RemovedSummary } | { ok: false; problem: string };

const say = (e: unknown) => scrubSecrets(e instanceof Error ? e.message : String(e)).slice(0, 200);

/**
 * Removes one business. `me` is the signed-in member (the caller checks asRole("owner") first); `target` is the
 * business's id and `typed` what the person typed to confirm. Can't be undone.
 */
export async function removeBusiness(me: { orgId: string; role: string; email: string }, target: string, typed: unknown): Promise<RemoveResult> {
  const adminId = adminOrgId();
  let name: string | null = null;
  try {
    name = /^[0-9a-f-]{36}$/.test(target) ? await orgRowName(target) : null;
  } catch (e) {
    return { ok: false, problem: say(e) };
  }
  const block = removeBlock({ me, adminId, target: name === null ? null : { id: target, name }, typed });
  if (block) return { ok: false, problem: block };
  let files = 0;
  try {
    const stored = await businessFiles(target);
    for (const b of fileBatches(stored)) {
      await removeStoredFiles(b.bucket, b.names);
      files += b.names.length;
    }
    const counts = await removeBusinessRows(target, name!);
    const removed = removedSummary(counts, files);
    await audit(me, "remove_business", name, { id: target, ...removed });
    return { ok: true, name: name!, removed };
  } catch (e) {
    if (files) await audit(me, "remove_business_failed", name, { id: target, files, problem: say(e) });
    return { ok: false, problem: files ? `${say(e)} ${files} of its files were already removed; try again to finish.` : say(e) };
  }
}

export interface BusinessLine { id: string; name: string; createdAt: string; people: number; lastActive: string | null; ownerEmail: string | null; admin: boolean; mine: boolean }

/** Settings > Businesses: every business, for an owner of the admin business only (null for anyone else). */
export async function listBusinesses(me: { orgId: string; role: string; email: string }): Promise<BusinessLine[] | null> {
  const adminId = adminOrgId();
  if (!seesBusinesses(me, adminId)) return null;
  const rows = await adminBusinesses(me.email);
  return rows.map((r) => ({ ...r, admin: r.id === adminId }));
}

/** The confirm page: one business and what would go, counted in code (null when not allowed or not found). */
export async function businessPreview(me: { orgId: string; role: string; email: string }, id: string): Promise<{ line: BusinessLine; size: RemovedSummary } | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const all = await listBusinesses(me);
  const line = all?.find((b) => b.id === id);
  if (!line) return null;
  const [counts, files] = await Promise.all([businessSize(id), businessFiles(id)]);
  return { line, size: removedSummary(counts, files.length) };
}
