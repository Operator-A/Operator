// Sites and sign-ins (docs/browser.md, agents browse the web slice 2): the business's site list, read and written
// through db(). Never the saved sign-in itself: that is sealed in the vault and opened only by integrations/mcp.ts
// (startSiteSignIn, saveSiteSignIn, cancelSiteSignIn, forgetSiteSignIn). Owner-only changes go through
// dashboard/browserSiteActions.ts, which checks the role first.
import { db } from "@/core/db";
import { mcpStatus } from "@/integrations/mcp";
import { REACH_SETTING, SITE_CAPS, readReach, readSiteRow, roomForSite, type Reach, type SiteRow } from "@/core/browser-site-rules";

export const SITES_MISSING = "The browser_sites table isn't set up yet: apply 20270217090000_browser_sites.sql.";
const missing = (m: string) => /relation .* does not exist|schema cache|column .* does not exist/i.test(m);

/** The business's sites, or null before the table exists. */
export async function listSites(): Promise<SiteRow[] | null> {
  const { data, error } = await db().from("browser_sites").select("host, agents, status, signed_in_at, can_send").order("host").limit(SITE_CAPS.sites);
  if (error) { if (missing(error.message)) return null; throw new Error(error.message); }
  return (data ?? []).map(readSiteRow).filter((r): r is SiteRow => !!r);
}

/** Where agents may look, kept on the Browser connection's settings. */
export async function readReachSetting(): Promise<Reach> {
  const st = await mcpStatus("browser").catch(() => null);
  return readReach(st?.settings?.[REACH_SETTING]);
}

/** What a run's browser needs to decide where it may go and which sign-in it opens. Never fails a run. */
export async function sitesForRun(): Promise<{ reach: Reach; sites: SiteRow[] }> {
  const [reach, sites] = await Promise.all([readReachSetting(), listSites().catch(() => null)]);
  return { reach: sites ? reach : "any", sites: sites ?? [] };
}

export async function addSite(host: string, by: string): Promise<void> {
  const { count, error: e1 } = await db().from("browser_sites").select("host", { count: "exact", head: true });
  if (e1) throw new Error(missing(e1.message) ? SITES_MISSING : e1.message);
  if (!roomForSite(count ?? 0)) throw new Error(`At most ${SITE_CAPS.sites} sites.`);
  const { error } = await db().from("browser_sites").insert({ host, added_by: by.slice(0, 200) });
  if (error) throw new Error(error.code === "23505" ? "That site is already on the list." : missing(error.message) ? SITES_MISSING : error.message);
}

export async function setSitePicks(host: string, agents: string[]): Promise<void> {
  const { error, count } = await db().from("browser_sites").update({ agents, updated_at: new Date().toISOString() }, { count: "exact" }).eq("host", host);
  if (error) throw new Error(error.message);
  if (!count) throw new Error("That site isn't on the list.");
}

/** Slice 3: whether forms agents fill on this site may go to an approver (owner only, dashboard/browserSiteActions.ts). */
export async function setSiteCanSend(host: string, on: boolean): Promise<void> {
  const { error, count } = await db().from("browser_sites").update({ can_send: on, updated_at: new Date().toISOString() }, { count: "exact" }).eq("host", host);
  if (error) throw new Error(error.message);
  if (!count) throw new Error("That site isn't on the list.");
}

/** Takes a site off the list. Its saved sign-in must be forgotten first (forgetSiteSignIn). */
export async function removeSite(host: string): Promise<void> {
  const { error } = await db().from("browser_sites").delete().eq("host", host).eq("status", "none").is("context_sealed", null);
  if (error) throw new Error(error.message);
}

/** A run saw a signed-in site ask to sign in again: the sign-in shows as expired, and agents open it signed out. */
export async function markSignInExpired(host: string): Promise<void> {
  await db().from("browser_sites").update({ status: "expired", updated_at: new Date().toISOString() }).eq("host", host).eq("status", "signed_in");
}
