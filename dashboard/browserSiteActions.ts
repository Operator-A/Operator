"use server";
// Sites and sign-ins (docs/browser.md, agents browse the web slice 2): the owner's actions on Connections › Web ›
// Sites. Each checks the role first (owner only) and is logged on Audit. Signing in happens in a live browser the
// owner drives themselves; OPERATOR never sees the password. No action here sends anything: a signed-in site is still
// read only under Look. Can send forms (slice 3) only lets a form agents fill there go to an approver as a card.
import { revalidatePath } from "next/cache";
import { audit } from "@/core/audit";
import { REACH_SETTING, checkPicks, siteHost, type Reach } from "@/core/browser-site-rules";
import { addSite, listSites, removeSite, setSiteCanSend, setSitePicks } from "@/core/browser-sites";
import { cancelSiteSignIn, forgetSiteSignIn, saveMcpSetting, saveSiteSignIn, startSiteSignIn } from "@/integrations/mcp";
import type { ActionResult } from "./actions";
import { asRole, getCrewFloor } from "./data";

const fail = (e: unknown): ActionResult => ({ ok: false, text: e instanceof Error ? e.message : String(e) });
const done = (text: string): ActionResult => { revalidatePath("/connections/web"); return { ok: true, text }; };

/** A host the client sent, checked again: only one already on the business's list. */
async function listed(raw: unknown): Promise<string | null> {
  const h = siteHost(raw);
  if ("problem" in h) return null;
  const sites = (await listSites()) ?? [];
  return sites.some((s) => s.host === h.host) ? h.host : null;
}

export async function siteAdd(raw: string): Promise<ActionResult & { host?: string }> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const h = siteHost(raw);
  if ("problem" in h) return { ok: false, text: h.problem };
  try {
    await addSite(h.host, me.email);
    await audit(me, "browser_site_add", h.host);
    return { ...done(`${h.host} is on the list. No agent opens it signed in until you sign in and pick them.`), host: h.host };
  } catch (e) { return fail(e); }
}

/** Opens the live browser for the owner to sign in. The address it returns is shown only in the sheet's frame. */
export async function siteSignInStart(raw: string): Promise<ActionResult & { live?: string; minutes?: number; opened?: boolean }> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const host = await listed(raw).catch(() => null);
  if (!host) return { ok: false, text: "That site isn't on the list." };
  try {
    const r = await startSiteSignIn(host);
    await audit(me, "browser_signin_start", host);
    revalidatePath("/connections/web");
    return { ok: true, text: "Sign in in the browser below, then tap Save sign-in.", live: r.live, minutes: r.minutes, opened: r.opened };
  } catch (e) { return fail(e); }
}

export async function siteSignInSave(raw: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const host = await listed(raw).catch(() => null);
  if (!host) return { ok: false, text: "That site isn't on the list." };
  try {
    await saveSiteSignIn(host);
    await audit(me, "browser_signin_save", host);
    return done(`Sign-in saved for ${host}. Pick the agents who may use it.`);
  } catch (e) { return fail(e); }
}

export async function siteSignInCancel(raw: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const host = await listed(raw).catch(() => null);
  if (!host) return { ok: false, text: "That site isn't on the list." };
  try {
    await cancelSiteSignIn(host);
    await audit(me, "browser_signin_cancel", host);
    return done("Closed. Nothing was saved.");
  } catch (e) { return fail(e); }
}

/** Forget deletes the saved sign-in at Browserbase; with `remove`, the site leaves the list too. */
export async function siteForget(raw: string, remove = false): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const host = await listed(raw).catch(() => null);
  if (!host) return { ok: false, text: "That site isn't on the list." };
  try {
    await forgetSiteSignIn(host);
    if (remove) await removeSite(host);
    await audit(me, remove ? "browser_site_remove" : "browser_signin_forget", host);
    return done(remove ? `${host} is off the list.` : `Forgot the sign-in for ${host}. Agents open it signed out.`);
  } catch (e) { return fail(e); }
}

/** Which agents open a site signed in. Only agents that hold Look at web pages can be picked. */
export async function sitePicks(raw: string, agents: string[]): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const host = await listed(raw).catch(() => null);
  if (!host) return { ok: false, text: "That site isn't on the list." };
  try {
    const f = await getCrewFloor();
    const looks = Object.keys(f.grants).filter((a) => f.grants[a].includes("browser_look"));
    const picks = checkPicks(agents, looks);
    if ("problem" in picks) return { ok: false, text: picks.problem.replace("this business's agents", "the agents with Look at web pages") };
    await setSitePicks(host, picks);
    await audit(me, "browser_site_agents", host, { agents: picks });
    return done(picks.length ? `${picks.map((a) => f.agents[a]?.name ?? a).join(", ")} open ${host} signed in.` : `No agent opens ${host} signed in.`);
  } catch (e) { return fail(e); }
}

/** Any public site, or only the listed sites. */
export async function siteReach(reach: Reach): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (reach !== "any" && reach !== "only") return { ok: false, text: "Pick Any public site or Only these sites." };
  try {
    await saveMcpSetting("browser", REACH_SETTING, reach === "only" ? "only" : null);
    await audit(me, "browser_reach", "browser", { reach });
    return done(reach === "only" ? "Agents may look only at the listed sites." : "Agents may look at any public site.");
  } catch (e) { return fail(e); }
}

/** Slice 3: marks a listed site Can send forms, or not. A form there still waits for an approver at Ask me. */
export async function siteCanSend(raw: string, on: boolean): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const host = await listed(raw).catch(() => null);
  if (!host) return { ok: false, text: "That site isn't on the list." };
  try {
    await setSiteCanSend(host, on === true);
    await audit(me, on === true ? "browser_site_can_send" : "browser_site_no_send", host);
    return done(on === true ? `Agents you give Fill and send a form may stage forms on ${host}. Each one waits for your approval.` : `No form goes out on ${host} any more. Forms already waiting are refused when they'd be sent.`);
  } catch (e) { return fail(e); }
}
