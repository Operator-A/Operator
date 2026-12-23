import "server-only";
// Where job steps write Notion pages (every connector tool in jobs slice 2, decided 2026-12-23): the default page on
// Connections › Notion, and a check with Notion that OPERATOR can reach a page, made when the owner saves a job and again
// before each real start. Rules in core/job-report-rules.ts.
import { mcpStatus, saveMcpSetting } from "@/integrations/mcp";
import { notionConnected, notionPageText } from "@/integrations/notion";
import { DEFAULT_PAGE, defaultPageOf, pageLabel, type StepPage } from "@/core/job-report-rules";

/** The default page for job pages, or null when none is set or Notion isn't connected. */
export async function defaultJobPage(): Promise<StepPage | null> {
  const s = await mcpStatus("notion");
  return s?.connected ? defaultPageOf(s.settings) : null;
}

/** One page checked with Notion: its title when OPERATOR can reach it, else why not. */
export async function checkPage(id: string): Promise<{ ok: true; page: StepPage } | { ok: false; why: string }> {
  if (!(await notionConnected())) return { ok: false, why: "Notion isn't connected. Connect it on Connections › Notion first." };
  try {
    const got = await notionPageText(id, 1);
    return { ok: true, page: { id, label: pageLabel(got.title) } };
  } catch {
    return { ok: false, why: "OPERATOR can't reach that page. In Notion, open it, then ··· › Connections and add OPERATOR’s integration." };
  }
}

/** Each page checked once, at the same time: true when OPERATOR can reach it. */
export async function reachPages(ids: readonly string[]): Promise<Map<string, boolean>> {
  const got = await Promise.all(ids.map(async (id) => [id, (await checkPage(id)).ok] as const));
  return new Map(got);
}

/** Saves (or clears, with null) the default page. The caller checked the member is an owner and the page with Notion. */
export async function saveDefaultPage(page: StepPage | null): Promise<void> {
  await saveMcpSetting("notion", DEFAULT_PAGE.id, page?.id ?? null);
  await saveMcpSetting("notion", DEFAULT_PAGE.name, page?.label ?? null);
}
