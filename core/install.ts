import "server-only";
// A new business, and the one agent setup installs (docs/setup.md). A new org starts empty with its owner. Setup's
// Chief of Staff (core/packs.ts, the chief-of-staff pack) goes in off duty and hidden-ready, for the store snapshot and the
// brand interview; it is the only pack OPERATOR still installs (department and agent packs left with the agents, decided
// 2026-12-13). Everything it installs is switched off (core/install-rules.ts). Policies aren't installed: every cap and
// setting starts at its default in code.
import { db, createOrgRow } from "@/core/db";
import { withOrg } from "@/core/tenancy";
import { normalEmail } from "@/core/roles";
import { installRows, type InstallRows } from "@/core/install-rules";
import { SETUP_PACK } from "@/core/packs";

const SLUG = /^[a-z0-9][a-z0-9-]{1,40}$/;
const ORDER: (keyof InstallRows)[] = ["departments", "agents", "agent_defs", "agent_playbooks", "seats", "goals"];

/** Installs setup's Chief of Staff into the current org. Only into a business with no agents yet. */
export async function installSetupAgent(): Promise<{ counts: Record<string, number> }> {
  const { count, error: e } = await db().from("agents").select("id", { count: "exact", head: true });
  if (e) throw new Error(e.message);
  if (count) throw new Error("This business already has agents: setup's Chief of Staff installs only into an empty one.");
  const rows = installRows(SETUP_PACK.id, SETUP_PACK);
  const counts: Record<string, number> = {};
  for (const t of ORDER) {
    if (!rows[t].length) continue;
    const { error } = await db().from(t).insert(rows[t]);
    if (error) throw new Error(`Installing stopped at ${t} (${error.message}). Done before it: ${Object.keys(counts).join(", ") || "nothing"}.`);
    counts[t] = rows[t].length;
  }
  return { counts };
}

/** A new, empty org with its first owner. Run by whoever runs the app (npm run org:new), sign-up and New business. */
export async function newOrg(p: { slug: string; name: string; ownerEmail: string; addedBy?: string }): Promise<{ orgId: string }> {
  const slug = p.slug.trim().toLowerCase(), name = p.name.trim(), email = normalEmail(p.ownerEmail);
  if (!SLUG.test(slug)) throw new Error("The slug is 2 to 41 lowercase letters, digits or dashes.");
  if (!name || name.length > 120) throw new Error("The name is 1 to 120 characters.");
  if (!email) throw new Error("The owner's email isn't an email address.");
  const orgId = await createOrgRow(slug, name);
  return withOrg(orgId, async () => {
    const m = await db().from("members").insert({ email, role: "owner", added_by: p.addedBy ?? "org:new" });
    if (m.error) throw new Error(`The org ${slug} was made but its owner wasn't added: ${m.error.message}`);
    return { orgId };
  });
}
