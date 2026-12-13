// The Company page (docs/department-pages.md, slice 8): Avery's page, home in place of the Desk. Which tab
// is open, its address, and the words typed in by its links. Pure: no database, no network, so
// `npm run check:dept` can test it.

/** The Company page's tabs, the same shape as a department's. Overview comes first and opens by default (overview slice 3). */
export const COMPANY_TABS = ["overview", "departments", "goals"] as const;
export type CompanyTab = (typeof COMPANY_TABS)[number];

/** Ask the chief of staff: the Ask page ("Pages instead of drawers" slice 3). `t` is the tab Back returns to; `say` is typed in. */
export const companyAskHref = (t: CompanyTab = "overview", say?: string) => {
  const q = [t === "overview" ? null : `from=${t}`, say ? `say=${encodeURIComponent(say)}` : null].filter(Boolean);
  return `/ask${q.length ? `?${q.join("&")}` : ""}`;
};

/** Company > Departments shows cards (the default) or the living org chart, and the chart's editor (slice 11). */
export const DEPT_VIEWS = ["cards", "chart", "edit"] as const;
export type DeptView = (typeof DEPT_VIEWS)[number];
export const deptView = (raw: unknown): DeptView => (DEPT_VIEWS as readonly string[]).includes(String(raw)) ? (raw as DeptView) : "cards";
