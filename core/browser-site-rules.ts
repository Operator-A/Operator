// Sites and sign-ins (docs/browser.md, agents browse the web slice 2): which sites agents may look at, and when a
// site's saved sign-in is used. Pure, so the rules are tested without a database or a browser.
//
// The owner signs in to a site themselves in a live browser (OPERATOR never sees the password); Browserbase keeps
// the browser's saved session (a Context) and the vault keeps its id. Every job step of the business that looks at web
// pages opens a signed-in site signed in (decided 2026-12-18: no per-step picks; the owner's sign-in is the grant, and
// Forget takes it back). A signed-in browser stays on its site: going anywhere
// else opens a fresh browser that is signed out. Look's guard still holds when signed in, so nothing is sent.
import { hostAllowed } from "@/core/browser-rules";

/** Caps in code. A business may list at most `sites` sites; each run switches browsers at most `switches` times. */
export const SITE_CAPS = {
  sites: 30,
  /** fresh browsers a run may open when it moves between signed-in and signed-out sites */
  switches: 6,
  /** how long the owner's live sign-in browser stays open */
  signInMinutes: 10,
} as const;

export type SiteStatus = "none" | "signed_in" | "expired";
export const SITE_STATUSES: readonly SiteStatus[] = ["none", "signed_in", "expired"];
/** Where agents may look: any public site (signed out unless the owner signed in to it), or only the listed sites. */
export type Reach = "any" | "only";
export const REACH_SETTING = "reach";
export const readReach = (v: unknown): Reach => (v === "only" ? "only" : "any");

/** A site row as code reads it: never the sealed sign-in. */
export interface SiteRow {
  host: string; status: SiteStatus; signedInAt: string | null;
  /** Slice 3: the owner marked it Can send forms, so a form agents fill there may go to an approver (docs/browser.md). */
  canSend: boolean;
}


/**
 * A site the owner typed, as a host: "https://www.shop.example.com/login" → "shop.example.com". A leading www. is
 * dropped (it matches www. anyway). Only a public name: no IP address, port, user or private suffix.
 */
export function siteHost(raw: unknown): { host: string } | { problem: string } {
  const s = String(raw ?? "").trim().toLowerCase();
  if (!s) return { problem: "Type the site's address." };
  if (s.length > 300) return { problem: "That address is too long." };
  let u: URL;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(s) ? s : `https://${s}`); } catch { return { problem: "That isn't a web address." }; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { problem: "Only web sites (http or https)." };
  if (u.username || u.password) return { problem: "Leave the user name and password out; you sign in in the live browser." };
  if (u.port) return { problem: "Leave the port out." };
  const host = u.hostname.replace(/^www\./, "");
  if (/^[0-9.]+$/.test(host) || host.includes(":")) return { problem: "Use the site's name, not an IP address." };
  if (!hostAllowed(host) || host.length > 253) return { problem: "That isn't a public site." };
  return { host };
}

/** Whether a page's host is on a site: the site itself or any name under it. */
export const onSite = (host: string, site: string) => {
  const h = String(host ?? "").toLowerCase().replace(/^www\./, "");
  return h === site || h.endsWith(`.${site}`);
};

/** The listed site a host belongs to, the most specific when two match. */
export function siteOf(host: string, sites: readonly SiteRow[]): SiteRow | null {
  let best: SiteRow | null = null;
  for (const s of sites) if (onSite(host, s.host) && (!best || s.host.length > best.host.length)) best = s;
  return best;
}

/** The site whose sign-in a host opens with (the most specific listed site, when signed in), or null to open it signed out. */
export function signInFor(host: string, sites: readonly SiteRow[]): string | null {
  const s = siteOf(host, sites);
  return s && s.status === "signed_in" ? s.host : null;
}

/** Whether the business's reach lets agents open this host at all. */
export const reachAllows = (host: string, reach: Reach, sites: readonly SiteRow[]) => reach === "any" || !!siteOf(host, sites);

/** Hosts a browser may go to by itself (a link, a redirect): its signed-in site only, or the listed sites, or any. */
export function allowedHosts(site: string | null, reach: Reach, sites: readonly SiteRow[]): string[] | null {
  if (site) return [site];
  return reach === "only" ? sites.map((s) => s.host) : null;
}

/** Whether a page change to this host may happen in a browser opened with `allow` (null: any public host). */
export const navAllowed = (host: string, allow: readonly string[] | null) => !allow || allow.some((s) => onSite(host, s));

export const OFF_REACH = "This business lets agents look only at the sites listed on Connections › Web › Sites.";
export const LEFT_SITE = "That page is outside the signed-in site, so it was stopped. Open its address with navigate to look at it signed out.";
export const SIGNED_OUT_NOTE = (site: string) => `The saved sign-in for ${site} looks expired (the site asked to sign in). The owner was asked to sign in again; carry on signed out.`;

/**
 * What the browser does before opening a page: open it in the browser it has, or first switch to a fresh browser
 * signed in to the page's site (or signed out, leaving one). `current` is the site the open browser is signed in
 * to (null: signed out; undefined: no browser yet).
 */
export function planOpen(o: { host: string; reach: Reach; sites: readonly SiteRow[]; current: string | null | undefined; switches: number }):
  { refuse: string } | { site: string | null; reopen: boolean } {
  if (!reachAllows(o.host, o.reach, o.sites)) return { refuse: OFF_REACH };
  const site = signInFor(o.host, o.sites);
  if (o.current === undefined || o.current === site) return { site, reopen: false };
  if (o.switches >= SITE_CAPS.switches) return { refuse: `At most ${SITE_CAPS.switches} switches between signed-in and signed-out sites a run.` };
  return { site, reopen: true };
}

/** Whether another site may be added. */
export const roomForSite = (count: number) => count < SITE_CAPS.sites;

/** A site row for the Sites tab, in plain words. */
export interface SiteView { host: string; signed: string; tone: "ok" | "bad" | "plain"; uses: string; act: "Sign in" | "Sign in again" | "Forget"; forms: "Yes" | "No"; canSend: boolean }

const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Who opens a site signed in: every job step that looks at web pages, while the sign-in works. */
export const SIGNED_IN_USES = "Every job step";

export function siteView(s: SiteRow): SiteView {
  const signed = s.status === "signed_in" ? `Signed in${s.signedInAt ? ` ${DAY.format(new Date(s.signedInAt))}` : ""}` : s.status === "expired" ? "Sign-in expired" : "Not signed in";
  return {
    host: s.host,
    signed,
    tone: s.status === "signed_in" ? "ok" : s.status === "expired" ? "bad" : "plain",
    uses: s.status === "signed_in" ? SIGNED_IN_USES : "—",
    act: s.status === "signed_in" ? "Forget" : s.status === "expired" ? "Sign in again" : "Sign in",
    forms: s.canSend ? "Yes" : "No",
    canSend: s.canSend,
  };
}

/** The line under "Where agents may look". */
export function reachLine(reach: Reach, count: number): string {
  return reach === "any"
    ? `Any public site, signed out, plus the sites below${count ? "" : " once you add one"}`
    : count ? `Only the ${count} site${count === 1 ? "" : "s"} below. Everything else is refused` : "Only the sites below. Add one, or agents can't look at any page";
}

/** A site row read from the database, checked, never with its sealed sign-in. */
export function readSiteRow(r: { host?: unknown; status?: unknown; signed_in_at?: unknown; can_send?: unknown }): SiteRow | null {
  const h = siteHost(r.host);
  if ("problem" in h || h.host !== r.host) return null;
  const status = (SITE_STATUSES as readonly unknown[]).includes(r.status) ? (r.status as SiteStatus) : "none";
  return { host: h.host, status, signedInAt: typeof r.signed_in_at === "string" ? r.signed_in_at : null, canSend: r.can_send === true };
}
