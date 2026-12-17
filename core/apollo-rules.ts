// Apollo (docs/apollo.md, decided 2026-12-17). Pure, so `npm run check:apollo` and `npm run check:mcp` can test it.
//
// Apollo's hosted MCP server can send emails, add people to sequences and spend credits, so our own server
// (integrations/apollo-server.ts) runs in the app over Apollo's REST API with one key the owner makes in Apollo,
// limited to the endpoints named here (Settings, Integrations, API Keys, Create new key; a master key is refused):
// - People search (People API Search, 0 credits): people at companies by website, title, seniority and place.
//   Names, titles and whether Apollo holds an email. Never an address or a phone.
// - Saved contacts (Search for Contacts, 0 credits): contacts already saved in the business's own Apollo account.
//   Names, titles, company and whether the email is verified. Never the address itself.
// - Work email (People Enrichment, 1 credit; slice 2): only code calls it, after a run that finished, for a person a
//   model picked from a people search and handed in on a lead (report_leads). It never asks for a personal email or a
//   phone; only an address Apollo marks verified, at the lead's own website, is kept,
//   labelled from Apollo. At most APOLLO_CAPS lookups a run and a day, which the owner may lower (policies).
// The host is fixed (api.apollo.io), the key goes in the x-api-key header, and requests never follow redirects.

export const APOLLO_API = "https://api.apollo.io";
export const PEOPLE_TOOL = "apollo_people";
export const CONTACTS_TOOL = "apollo_saved_contacts";
export const APOLLO_TOOLS = [PEOPLE_TOOL, CONTACTS_TOOL] as const;
/** The work email lookup: a report tool on the profile, called only by code after a run, never offered to a model. */
export const EMAIL_TOOL = "apollo_work_email";
export type ApolloTool = (typeof APOLLO_TOOLS)[number];

/** The only Apollo paths our server calls, by tool, and the one it probes to refuse a key that reaches more. */
export const APOLLO_PATHS = {
  [PEOPLE_TOOL]: "/api/v1/mixed_people/api_search",
  [CONTACTS_TOOL]: "/api/v1/contacts/search",
  [EMAIL_TOOL]: "/api/v1/people/match",
} as const;
/** The endpoints a key is made with, in Apollo's words (Settings, Integrations, API Keys). */
export const KEY_ENDPOINTS = ["api/v1/mixed_people/api_search", "api/v1/contacts/search", "api/v1/people/match"] as const;

/**
 * Work email lookups (decided 2026-12-17): each is one Apollo credit. Start values and the most a business may set;
 * the owner may lower them on Settings (policies max_apollo_emails_per_run, max_apollo_emails_per_day).
 */
export const APOLLO_CAPS = { perRun: 25, perDay: 100 } as const;

/** How many lookups this run may still make: the run's cap and what is left of the day's, never below 0. */
export const lookupsLeft = (c: { perRun: number; perDay: number; usedToday: number; usedThisRun: number }) =>
  Math.max(0, Math.min(c.perRun - c.usedThisRun, c.perDay - c.usedToday - c.usedThisRun));

/** The work email lookup's input: one Apollo person id, nothing else. */
export function checkEmailArgs(raw: unknown): { id: string } | { problem: string } {
  const a = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const extra = Object.keys(a).filter((k) => k !== "id");
  if (extra.length) return { problem: `unknown input: ${extra.join(", ")}` };
  return apolloIdOk(a.id) ? { id: a.id } : { problem: "id is an Apollo person id" };
}
/** The lookup's query: the id, and personal emails and phones switched off by name. */
export const emailQuery = (id: string) => new URLSearchParams({ id, reveal_personal_emails: "false", reveal_phone_number: "false" }).toString();

export interface WorkEmail { email: string; name: string; title: string }
const EMAIL_RE = /^[a-z0-9._%+'-]+@([a-z0-9-]+\.)+[a-z]{2,}$/;
/**
 * People Enrichment's reply, cleaned: the work email only when Apollo marks it verified, with the full name and title. Personal emails and phones are never read. Null when there is no verified work email.
 */
export function readWorkEmail(j: unknown): WorkEmail | null {
  const p = ((j && typeof j === "object" ? (j as { person?: unknown }).person : null) ?? {}) as Record<string, unknown>;
  const email = plain(p.email, 120).toLowerCase();
  if (p.email_status !== "verified" || !EMAIL_RE.test(email)) return null;
  return { email, name: plain(p.name ?? [p.first_name, p.last_name].filter(Boolean).join(" "), 80), title: plain(p.title, 120) };
}
/**
 * Whether a verified address may go on a lead: it must be at the lead's own website (or a part of it), so a person at
 * another company, or a free mail address, never lands on a lead. A lead kept by a profile on a shared host (an
 * Instagram page) has no domain of its own, so no Apollo address fits it.
 */
export function emailFitsLead(email: string, leadDomain: string): boolean {
  const at = email.split("@")[1] ?? "";
  const lead = leadDomain.toLowerCase();
  if (!lead || lead.includes("/") || !lead.includes(".")) return false;
  return at === lead || at.endsWith(`.${lead}`);
}
/**
 * A read we never use (the account's labels). A key limited to the endpoints above gets 403 on it; a master key, or
 * one given more endpoints, answers, and is refused when pasted. Nothing is written.
 */
export const WIDE_PROBE = "/api/v1/labels";

/** Apollo's seniority values (People API Search). */
export const SENIORITIES = ["owner", "founder", "c_suite", "partner", "vp", "head", "director", "manager", "senior", "entry", "intern"] as const;
export type Seniority = (typeof SENIORITIES)[number];

/** How much one call may ask for. More pages are a later call; the reply says how many there are, worked out here. */
export const APOLLO_LIMITS = { domains: 10, titles: 10, locations: 5, text: 100, perPage: 25, maxPage: 20 } as const;

/** An Apollo API key: letters, digits, dashes and underscores. Anything else is refused before Apollo sees it. */
export const looksLikeApolloKey = (k: string) => /^[A-Za-z0-9_-]{16,80}$/.test(k.trim());

/** Apollo record ids are 24 hex characters. */
export const apolloIdOk = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{24}$/.test(s);

const plain = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

/** A company website as Apollo's domain filter takes it: the host alone, lower case, no www. Null when it isn't one. */
export function domainArg(v: unknown): string | null {
  const s = plain(v, 200).toLowerCase();
  if (!s) return null;
  let host: string;
  try { host = new URL(/^https?:\/\//.test(s) ? s : `https://${s}`).hostname; } catch { return null; }
  host = host.replace(/^www\./, "");
  return /^(?=.{4,100}$)([a-z0-9-]+\.)+[a-z]{2,}$/.test(host) ? host : null;
}

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null || v === "" ? [] : [v]);
const texts = (v: unknown, max: number, name: string): string[] | { problem: string } => {
  const out = [...new Set(list(v).map((x) => plain(x, APOLLO_LIMITS.text)).filter(Boolean))];
  return out.length > max ? { problem: `at most ${max} ${name}` } : out;
};
const pageOf = (v: unknown): number | { problem: string } => {
  const n = v === undefined || v === null || v === "" ? 1 : Number(v);
  return Number.isInteger(n) && n >= 1 && n <= APOLLO_LIMITS.maxPage ? n : { problem: `page is 1 to ${APOLLO_LIMITS.maxPage}` };
};

export interface PeopleArgs { tool: typeof PEOPLE_TOOL; domains: string[]; titles: string[]; seniorities: Seniority[]; locations: string[]; page: number }
export interface ContactsArgs { tool: typeof CONTACTS_TOOL; keywords: string; page: number }

/** A read tool's input, checked again on our server. Anything not named here is refused. */
export function checkApolloArgs(tool: string, raw: unknown): PeopleArgs | ContactsArgs | { problem: string } {
  const a = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const allowed: Record<string, string[]> = { [PEOPLE_TOOL]: ["domains", "titles", "seniorities", "locations", "page"], [CONTACTS_TOOL]: ["keywords", "page"] };
  if (!(tool in allowed)) return { problem: `${tool || "that"} isn't an Apollo read tool` };
  const extra = Object.keys(a).filter((k) => !allowed[tool].includes(k));
  if (extra.length) return { problem: `unknown input: ${extra.join(", ")}` };
  const page = pageOf(a.page);
  if (typeof page !== "number") return page;
  if (tool === CONTACTS_TOOL) return { tool: CONTACTS_TOOL, keywords: plain(a.keywords, APOLLO_LIMITS.text), page };
  const rawDomains = list(a.domains);
  const domains = [...new Set(rawDomains.map(domainArg))];
  if (domains.includes(null)) return { problem: "each company website is a plain address, like example.com" };
  if (domains.length > APOLLO_LIMITS.domains) return { problem: `at most ${APOLLO_LIMITS.domains} company websites` };
  const titles = texts(a.titles, APOLLO_LIMITS.titles, "titles");
  if (!Array.isArray(titles)) return titles;
  const locations = texts(a.locations, APOLLO_LIMITS.locations, "places");
  if (!Array.isArray(locations)) return locations;
  const sen = [...new Set(list(a.seniorities).map((x) => plain(x, 20).toLowerCase()))];
  const bad = sen.filter((s) => !(SENIORITIES as readonly string[]).includes(s));
  if (bad.length) return { problem: `seniority is one of ${SENIORITIES.join(", ")}` };
  if (!domains.length && !titles.length && !locations.length) return { problem: "name at least one company website, title or place" };
  return { tool: PEOPLE_TOOL, domains: domains as string[], titles, seniorities: sen as Seniority[], locations, page };
}

/** The query string for a checked input: fixed names only, arrays as Apollo takes them (`name[]=`). */
export function apolloQuery(a: PeopleArgs | ContactsArgs): string {
  const q = new URLSearchParams();
  if (a.tool === PEOPLE_TOOL) {
    for (const d of a.domains) q.append("q_organization_domains_list[]", d);
    for (const t of a.titles) q.append("person_titles[]", t);
    for (const s of a.seniorities) q.append("person_seniorities[]", s);
    for (const l of a.locations) q.append("person_locations[]", l);
  } else if (a.keywords) q.set("q_keywords", a.keywords);
  q.set("page", String(a.page));
  q.set("per_page", String(APOLLO_LIMITS.perPage));
  return q.toString();
}

export interface PersonRow { id: string; name: string; title: string; company: string; has_email: boolean; has_direct_phone: boolean; place: string }
export interface ContactRow { id: string; name: string; title: string; company: string; has_email: boolean; email_verified: boolean; place: string }
export interface Paged<T> { rows: T[]; total: number; page: number; pages: number }

const pages = (total: number) => Math.min(APOLLO_LIMITS.maxPage, Math.ceil(total / APOLLO_LIMITS.perPage));
const totalOf = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };

/**
 * People API Search's reply, cleaned: only the fields named here, text cut, a row without a good id left out. Apollo
 * gives only a first name and an obfuscated last name here; the full name comes with a work email lookup.
 */
export function readPeople(j: unknown, page: number): Paged<PersonRow> {
  const o = (j && typeof j === "object" ? j : {}) as { people?: unknown; total_entries?: unknown };
  const rows: PersonRow[] = [];
  for (const p of Array.isArray(o.people) ? o.people : []) {
    const r = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
    if (!apolloIdOk(r.id)) continue;
    const org = (r.organization && typeof r.organization === "object" ? r.organization : {}) as Record<string, unknown>;
    rows.push({
      id: r.id,
      name: plain([r.first_name, r.last_name_obfuscated ?? r.last_name].filter(Boolean).join(" "), 80),
      title: plain(r.title, 120), company: plain(org.name, 120),
      has_email: r.has_email === true, has_direct_phone: r.has_direct_phone === true,
      place: plain([r.city, r.state, r.country].filter((x) => typeof x === "string" && x).join(", "), 80),
    });
    if (rows.length >= APOLLO_LIMITS.perPage) break;
  }
  const total = Math.max(totalOf(o.total_entries), rows.length);
  return { rows, total, page, pages: pages(total) };
}

/** Search for Contacts' reply, cleaned: never the email address, only whether there is one and whether Apollo verified it. */
export function readContacts(j: unknown, page: number): Paged<ContactRow> {
  const o = (j && typeof j === "object" ? j : {}) as { contacts?: unknown; pagination?: { total_entries?: unknown } };
  const rows: ContactRow[] = [];
  for (const c of Array.isArray(o.contacts) ? o.contacts : []) {
    const r = (c && typeof c === "object" ? c : {}) as Record<string, unknown>;
    if (!apolloIdOk(r.id)) continue;
    const email = typeof r.email === "string" && r.email.includes("@");
    rows.push({
      id: r.id,
      name: plain(r.name ?? [r.first_name, r.last_name].filter(Boolean).join(" "), 80),
      title: plain(r.title, 120), company: plain(r.organization_name, 120),
      has_email: email, email_verified: email && r.email_status === "verified",
      place: plain([r.city, r.state, r.country].filter((x) => typeof x === "string" && x).join(", "), 80),
    });
    if (rows.length >= APOLLO_LIMITS.perPage) break;
  }
  const total = Math.max(totalOf(o.pagination?.total_entries), rows.length);
  return { rows, total, page, pages: pages(total) };
}

/**
 * What a pasted key's two answers say: the people search must answer (200), and the probe we never use must be refused
 * (401 or 403). A key that reaches the probe is a master key or one given more endpoints than the profile names.
 */
export function keyProblem(people: number, contacts: number, probe: number): string | null {
  if (people === 401 || contacts === 401) return "Apollo refused this key";
  const tick = `Make a key with only ${KEY_ENDPOINTS.join(", ")} ticked`;
  if (people === 403) return `this key can't use People API Search. ${tick}`;
  if (contacts === 403) return `this key can't use Search for Contacts. ${tick}`;
  const ok = (s: number) => (s >= 200 && s < 300) || s === 422 || s === 429; // Apollo answered: the key works, the request or rate is the issue
  if (!ok(people) || !ok(contacts)) return `Apollo answered ${ok(people) ? contacts : people}; try again in a minute`;
  if (probe >= 200 && probe < 300) return `this key reaches more of Apollo than OPERATOR needs (a master key, or extra endpoints ticked). ${tick}`;
  return null;
}
