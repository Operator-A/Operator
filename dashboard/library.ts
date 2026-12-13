import "server-only";
// The job library's reads (docs/job-maps.md, jobs slice 4a): each built-in job read through readMap like the editor's, with
// what it needs from the business's connections. One read round (the editor's menu).
import { LIBRARY, libraryJob, libraryMap, libraryTools, type LibraryJob } from "@/core/job-library";
import { byDepartment, fits, needsOf, squaresOf, type LibraryCard } from "@/core/job-library-rules";
import { readMap, type JobMap } from "@/core/jobmap-rules";
import { jobCatalog } from "@/core/jobmaps";
import { editorMenu, type EditorMenu } from "@/dashboard/jobmaps";

function cardOf(j: LibraryJob, map: JobMap, menu: EditorMenu): LibraryCard {
  const needs = needsOf(libraryTools(j), menu.groups);
  return { id: j.id, title: j.title, blurb: j.blurb, department: j.department, squares: squaresOf(map), needs, fits: fits(needs), steps: map.steps.length };
}
/** Every library job as a card, with the menu it was read against (the New job page and setup both show them). */
export async function libraryCards(menu?: EditorMenu): Promise<{ cards: LibraryCard[]; menu: EditorMenu }> {
  const m = menu ?? (await editorMenu());
  const cat = jobCatalog();
  return { cards: LIBRARY.map((j) => cardOf(j, readMap(libraryMap(j), cat).map, m)), menu: m };
}
export const libraryGroups = (cards: readonly LibraryCard[]) => byDepartment(cards);

export interface LibraryPage { job: LibraryJob; map: JobMap; card: LibraryCard; labels: Record<string, string>; models: Record<string, string> }
/** One library job's page: its map as the editor would read it, labels for its tools and models, and what it needs. */
export async function libraryPage(id: string): Promise<LibraryPage | null> {
  const j = libraryJob(id);
  if (!j) return null;
  const menu = await editorMenu();
  const map = readMap(libraryMap(j), jobCatalog()).map;
  const labels = Object.fromEntries([...menu.reads, ...menu.actions].map((t) => [t.id, t.label]));
  const models = Object.fromEntries(menu.models.map((m) => [m.id, m.label]));
  return { job: j, map, card: cardOf(j, map, menu), labels, models };
}
