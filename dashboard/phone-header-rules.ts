// The phone header's title pill (decided 2026-12-14, docs/control-room.md): the page's name on the first line, the business
// and how many runs are working on the second. Pure, so check:phone-header tests it without a browser.

// longest prefix first: a job page reads "Job", a new job "New job", the Overview's list still "Overview"
const TITLES: [string, string][] = [
  ["/jobs/new", "New job"],
  ["/jobs/", "Job"],
  ["/jobs", "Overview"],
  ["/team", "Team"],
  ["/inbox", "Inbox"],
  ["/approvals", "Inbox"],
  ["/handbook", "Handbook"],
  ["/skills", "Skills"],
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
  if (p === "/") return "Overview";
  for (const [pre, name] of TITLES) if (p === pre || p.startsWith(pre.endsWith("/") ? pre : `${pre}/`)) return name;
  return "OPERATOR";
}

/** The second line's working words: none when nothing runs, so the line is just the business. */
export function workingLine(n: number): string | null {
  return n > 0 ? `${n} working` : null;
}
