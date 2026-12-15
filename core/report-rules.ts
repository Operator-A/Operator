// A saved report's shape (overview slice 2): what get_report reads back. Nothing writes new reports since the clean slate
// (decided 2026-12-15). Pure: no database.

export type ReportPeriod = "day" | "week";
/** A chip under a line: which run, whose, when, how it went. Kept with the line, so the page needs no join. */
export interface Cite { id: string; agent: string; at: string; failed: boolean }
export interface Line { section: "happened" | "look"; text: string; runs: Cite[] }
/** The company's own reports are kept under this scope. */
export const COMPANY_SCOPE = "company";
export interface CoCite extends Cite { deptId: string; dept: string }
export interface CoLine { section: "short" | "todo"; text: string; runs: CoCite[] }
