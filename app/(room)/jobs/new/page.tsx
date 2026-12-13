import { redirect } from "next/navigation";
import { requireSession } from "@/dashboard/data";
import { editorMenu } from "@/dashboard/jobmaps";
import { libraryCards, libraryGroups } from "@/dashboard/library";
import { JobEditor } from "@/dashboard/components/jobsClient";
import { NewJobHome } from "@/dashboard/components/library";
import { atLeast } from "@/core/roles";
import { JOBMAP_CAPS, readMap } from "@/core/jobmap-rules";
import { jobCatalog } from "@/core/jobmaps";
import { libraryMap } from "@/core/job-library";
import { findLibraryJob } from "@/core/jobs-catalog";
import { readLibraryId } from "@/core/job-library-rules";
import { loadDraft } from "@/core/job-drafts";
import { SOURCE_WORDS } from "@/core/job-draft-rules";

// New job (docs/job-maps.md, slices 1, 4a and 4b). Owner only. The describe box and the library, or a blank map, or a
// library job in the editor as a new job (`?from=<id>`), or a draft from the owner's words or their Claude (`?draft=<id>`):
// either map is words read through readMap, and nothing is granted until Save map. One read round.
export default async function NewJob({ searchParams }: { searchParams: Promise<{ from?: string; blank?: string; show?: string; draft?: string }> }) {
  const q = await searchParams;
  const [me, menu, draft] = await Promise.all([requireSession(), editorMenu(), q.draft ? loadDraft(q.draft) : null]);
  if (!atLeast(me.role, "owner")) redirect("/");
  if (draft) {
    const m = readMap(draft.map, jobCatalog()).map;
    const n = m.steps.length;
    return <JobEditor id={null} title={m.title} why={m.why} department={m.department} budget={m.budgetUsd} steps={m.steps} start={m.start} menu={menu}
      banner={{ label: SOURCE_WORDS[draft.source], text: `A model wrote ${n === 1 ? "this step" : `these ${n} steps`}${draft.source === "words" ? " from what you said" : ""}. Check each one: open a step to change who does it, what it reads and what it hands on. Nothing runs and no step gets a tool until you Save map.`, words: draft.words || undefined, left: draft.left }} />;
  }
  const from = readLibraryId(q.from);
  const lib = from ? await findLibraryJob(from) : undefined;
  if (lib) {
    const m = readMap(libraryMap(lib), jobCatalog()).map;
    return <JobEditor id={null} title={m.title} why={m.why} department={m.department} budget={m.budgetUsd} steps={m.steps} start={m.start} menu={menu}
      banner={{ label: "from" in lib ? "From the community library" : "From the library", text: `“${lib.title}” as a new job. Check each step: open one to change who does it, what it reads and what it hands on. Nothing runs and no step gets a tool until you Save map.` }} />;
  }
  if (q.blank === "1") return <JobEditor id={null} title="" why="" budget={JOBMAP_CAPS.budgetUsd.start} steps={[]} menu={menu} />;
  const { cards } = await libraryCards(menu);
  const filter = q.show === "fits" ? "fits" : "all";
  const shown = filter === "fits" ? cards.filter((c) => c.fits) : cards;
  return <NewJobHome groups={libraryGroups(shown)} total={cards.length} fitting={cards.filter((c) => c.fits).length} filter={filter} />;
}
