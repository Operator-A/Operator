// Report tools on job steps (every connector tool in jobs slice 2, decided 2026-12-23). Pure rules, tested without a database
// (scripts/check-job-reports.ts). A step may tick three of the catalog's report tools next to its reads: code delivers them once
// the step finishes, from its result, with no approval card, because each only reaches the owner (an email to the owner email
// on Settings), the business's own Notion (a page under a page the owner picked) or its own leads list. A practice run delivers
// nothing. Where a Notion page goes is the owner's pick, saved with the job (the step's own page) or on Connections › Notion (the
// default page): never a model's words, a mail or a web page.
import { notionPageId } from "@/core/notion-blocks";

/** The report tools a job step may tick. Every other report tool stays code's own (briefs, books, the desk). */
export const STEP_REPORTS = ["report_notion_page", "report_email_owner", "report_leads"] as const;
export type StepReport = (typeof STEP_REPORTS)[number];
export const isStepReport = (id: string): id is StepReport => (STEP_REPORTS as readonly string[]).includes(id);

/** The report that writes a Notion page: the only one that needs a page to go under. */
export const NOTION_REPORT: StepReport = "report_notion_page";

/** The Notion connection's settings that hold the default page for job pages (Connections › Notion). */
export const DEFAULT_PAGE = { id: "jobPage", name: "jobPageName" } as const;

/** A Notion page a step writes under: its id (32 hex, no dashes) and its title as Notion gave it when it was checked. */
export interface StepPage { id: string; label: string }

const LABEL_MAX = 80;
/** A page's title as kept: one line, cut, never empty. */
export const pageLabel = (title: unknown): string => (typeof title === "string" ? title.replace(/\s+/g, " ").trim().slice(0, LABEL_MAX) : "") || "Notion page";

/**
 * A step's own page from the saved map or the editor: an object with an id (or a pasted link), else nothing. The label is
 * kept only as words to show; the save reads the title from Notion again (checkStepPages).
 */
export function readStepPage(raw: unknown): StepPage | undefined {
  if (typeof raw === "string") { const id = notionPageId(raw); return id ? { id, label: "Notion page" } : undefined; }
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" ? notionPageId(r.id) : null;
  return id ? { id, label: pageLabel(r.label) } : undefined;
}

/** A default page saved on the Notion connection's settings, or null. */
export function defaultPageOf(settings: Readonly<Record<string, string>> | null | undefined): StepPage | null {
  const id = settings?.[DEFAULT_PAGE.id] ? notionPageId(settings[DEFAULT_PAGE.id]) : null;
  return id ? { id, label: pageLabel(settings?.[DEFAULT_PAGE.name]) } : null;
}

/** Where a step that writes a Notion page writes: its own page, else the default, else nowhere (null). */
export function pageFor(step: { tools: readonly string[]; page?: StepPage }, def: StepPage | null): StepPage | null {
  if (!step.tools.includes(NOTION_REPORT)) return null;
  return step.page ?? def;
}

/** The pages a map's steps write under, each once: what a save and a start check with Notion. */
export function pagesToCheck(steps: readonly { tools?: readonly string[]; page?: StepPage }[], def: StepPage | null): string[] {
  const out = new Set<string>();
  for (const s of steps) {
    if (!s.tools) continue;
    const p = pageFor({ tools: s.tools, page: s.page }, def);
    if (p) out.add(p.id);
  }
  return [...out];
}

/**
 * Why a step that writes a Notion page can't start, or null: no page anywhere, or a page OPERATOR can't reach now. `reach` is
 * each checked page's answer (true when it can be written under); a page missing from it wasn't checked, so isn't refused.
 */
export function pageProblem(step: { tools: readonly string[]; page?: StepPage }, def: StepPage | null, reach?: ReadonlyMap<string, boolean>): string | null {
  if (!step.tools.includes(NOTION_REPORT)) return null;
  const p = pageFor(step, def);
  if (!p) return "Write a Notion page has no page to go under. Pick one on the step, or set a default page on Connections › Notion.";
  if (reach?.get(p.id) === false) return `OPERATOR can't reach the Notion page “${p.label}”. Share it with OPERATOR in Notion, or pick another page.`;
  return null;
}

/** The step's line for what code does once it's done, in the editor and on the run feed. */
export function afterWords(tools: readonly string[], page: StepPage | null): string | null {
  const out: string[] = [];
  if (tools.includes(NOTION_REPORT)) out.push(page ? `a Notion page under “${page.label}”` : "a Notion page");
  if (tools.includes("report_email_owner")) out.push("an email to you");
  if (tools.includes("report_leads")) out.push("new leads saved to the leads list");
  return out.length ? `When this step is done: ${out.join(", ")}.` : null;
}
