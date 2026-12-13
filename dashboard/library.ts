import "server-only";
// The job library's reads (docs/job-maps.md, jobs slice 4a): each built-in job read through readMap like the editor's, with
// what it needs from the business's connections. One read round (the editor's menu).
import { LIBRARY, libraryMap, libraryTools, type LibraryJob } from "@/core/job-library";
import { communityJobs, findLibraryJob } from "@/core/jobs-catalog";
import { sharedLine, type JobSource } from "@/core/job-catalog-rules";
import { byDepartment, fits, needsOf, squaresOf, type LibraryCard } from "@/core/job-library-rules";
import { readMap, type JobMap } from "@/core/jobmap-rules";
import { jobCatalog } from "@/core/jobmaps";
import { editorMenu, type EditorMenu } from "@/dashboard/jobmaps";

const sourceOf = (j: LibraryJob): JobSource | null => ("from" in j && j.from ? (j.from as JobSource) : null);
function cardOf(j: LibraryJob, map: JobMap, menu: EditorMenu): LibraryCard {
  const needs = needsOf(libraryTools(j), menu.groups);
  const from = sourceOf(j);
  return { id: j.id, title: j.title, blurb: j.blurb, department: j.department, squares: squaresOf(map), needs, fits: fits(needs), steps: map.steps.length, ...(from ? { shared: sharedLine(from) } : {}) };
}
/**
 * Every library job as a card, built in first and then community jobs that passed their checks, with the menu it was read
 * against (the New job page and setup both show them). `community: false` leaves the shared ones out (setup's picks).
 */
export async function libraryCards(menu?: EditorMenu, community = true): Promise<{ cards: LibraryCard[]; menu: EditorMenu }> {
  const [m, shared] = await Promise.all([menu ?? editorMenu(), community ? communityJobs() : null]);
  const cat = jobCatalog();
  return { cards: [...LIBRARY, ...(shared?.jobs ?? [])].map((j) => cardOf(j, readMap(libraryMap(j), cat).map, m)), menu: m };
}
export const libraryGroups = (cards: readonly LibraryCard[]) => byDepartment(cards);

export interface LibraryPage { job: LibraryJob; map: JobMap; card: LibraryCard; labels: Record<string, string>; models: Record<string, string>; from: JobSource | null }
/** One library job's page: its map as the editor would read it, labels for its tools and models, and what it needs. */
export async function libraryPage(id: string): Promise<LibraryPage | null> {
  const [j, menu] = await Promise.all([findLibraryJob(id), editorMenu()]);
  if (!j) return null;
  const map = readMap(libraryMap(j), jobCatalog()).map;
  const labels = Object.fromEntries([...menu.reads, ...menu.actions].map((t) => [t.id, t.label]));
  const models = Object.fromEntries(menu.models.map((m) => [m.id, m.label]));
  return { job: j, map, card: cardOf(j, map, menu), labels, models, from: sourceOf(j) };
}
