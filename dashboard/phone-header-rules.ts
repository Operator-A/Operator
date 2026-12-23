// The phone header's title pill (decided 2026-12-14, docs/control-room.md): the page's name on the first line, the business
// and how many runs are working on the second. Pure, so check:phone-header tests it without a browser.

// longest prefix first: a job page reads "Job", a new job "New job", a teammate's page "Teammate"; home is the Feed
const TITLES: [string, string][] = [
  ["/jobs/new", "New job"],
  ["/jobs/teammates/", "Teammate"],
  ["/jobs/", "Job"],
  ["/jobs", "Jobs"],
  ["/reports/", "Report"],
  ["/inbox", "Inbox"],
  ["/approvals", "Inbox"],
  ["/handbook", "Handbook"],
  ["/activity", "Activity"],
  ["/runs", "Activity"],
  ["/status", "Activity"],
  ["/live", "Running now"],
  ["/connections", "Connections"],
  ["/settings", "Settings"],
];

/** The first line of the pill: the page's name, from its path. */
export function phoneTitle(path: string): string {
  const p = (path.split(/[?#]/)[0] || "/").replace(/\/+$/, "") || "/";
  if (p === "/") return "Feed";
  // a department's rules page (saved rules slice 1) is named for the department, to the mockup; a job's rules, "Rules"
  const dept = p.match(/^\/handbook\/dept\/([^/]+)$/);
  if (dept) { let n = dept[1]; try { n = decodeURIComponent(n); } catch { /* keep it as it came */ } return n.length > 24 ? `${n.slice(0, 23)}…` : n; }
  if (/^\/jobs\/[^/]+\/rules$/.test(p)) return "Rules";
  for (const [pre, name] of TITLES) if (p === pre || p.startsWith(pre.endsWith("/") ? pre : `${pre}/`)) return name;
  return "OPERATOR";
}

/** The second line's working words: none when nothing runs, so the line is just the business. */
export function workingLine(n: number): string | null {
  return n > 0 ? `${n} working` : null;
}

// The back arrow (decided 2026-12-14, the owner: "on nested pages, we should have a back arrow instead of the hamburger menu"):
// a page you drill into (a job, its edit, New job, a run, one connection...) gets a round back arrow where the menu
// was, going up one level; a page the menu lists keeps the menu. Where a step up isn't just "drop the last part", it is named.
const PARENTS: [RegExp, string | ((m: RegExpMatchArray) => string)][] = [
  [/^\/jobs\/library\/[^/]+$/, "/jobs/library"], // a library job: back to the library
  [/^\/jobs\/library$/, "/jobs/new"], // the library opens from New job
  [/^\/jobs\/([^/]+)\/edit$/, (m) => `/jobs/${m[1]}`], // a job's editor: back to the job
  [/^\/jobs\/([^/]+)\/rules$/, (m) => `/jobs/${m[1]}`], // a job's rules (saved rules slice 1): back to the job
  [/^\/jobs\/teammates\/[^/]+$/, "/jobs"], // a teammate: they're listed on Jobs
  [/^\/jobs\/[^/]+$/, "/jobs"], // a job or New job: back to Jobs
  [/^\/runs\/[^/]+$/, "/activity"], // a run opens from Activity
  [/^\/reports\/[^/]+$/, "/"], // a department's report opens from the Feed (and Jobs)
  [/^\/handbook\/interview\/([^/]+)$/, (m) => `/handbook/${m[1]}`], // the interview opens from its section
  [/^\/handbook\/walk\/[^/]+$/, "/handbook/walk"],
];

/** Where the back arrow goes, or null on a page the menu lists (it keeps the menu button). */
export function phoneParent(path: string): string | null {
  const p = (path.split(/[?#]/)[0] || "/").replace(/\/+$/, "") || "/";
  const parts = p.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  for (const [re, to] of PARENTS) {
    const m = p.match(re);
    if (m) return typeof to === "string" ? to : to(m);
  }
  return `/${parts[0]}`;
}

/** The back arrow's link: the parent as you last left it (a filter, a step), else the parent itself. */
export function backHref(parent: string, seen: ReadonlyMap<string, string>): string {
  return seen.get(parent) ?? parent;
}

/** The transition type the back arrow's navigation carries; the page template and globals.css slide on it. */
export const BACK_SLIDE = "nav-back";
