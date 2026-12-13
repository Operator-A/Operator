import { redirect } from "next/navigation";
import { requireSession } from "@/dashboard/data";
import { editorMenu } from "@/dashboard/jobmaps";
import { libraryCards, libraryGroups } from "@/dashboard/library";
import { JobEditor } from "@/dashboard/components/jobsClient";
import { NewJobHome } from "@/dashboard/components/library";
import { atLeast } from "@/core/roles";
import { JOBMAP_CAPS, readMap } from "@/core/jobmap-rules";
import { jobCatalog } from "@/core/jobmaps";
import { libraryJob, libraryMap } from "@/core/job-library";
import { readLibraryId } from "@/core/job-library-rules";

// New job (docs/job-maps.md, slices 1 and 4a). Owner only. The library, or a blank map, or a library job in the editor as
// a new job (`?from=<id>`): the map is the library's words read through readMap, and nothing is granted until Save map.
// One read round.
export default async function NewJob({ searchParams }: { searchParams: Promise<{ from?: string; blank?: string; show?: string }> }) {
  const [me, menu, q] = await Promise.all([requireSession(), editorMenu(), searchParams]);
  if (!atLeast(me.role, "owner")) redirect("/");
  const from = readLibraryId(q.from);
  const lib = from ? libraryJob(from) : undefined;
  if (lib) {
    const m = readMap(libraryMap(lib), jobCatalog()).map;
    return <JobEditor id={null} title={m.title} why={m.why} department={m.department} budget={m.budgetUsd} steps={m.steps} start={m.start} menu={menu}
      banner={{ label: "From the library", text: `“${lib.title}” as a new job. Check each step: open one to change who does it, what it reads and what it hands on. Nothing runs and no step gets a tool until you Save map.` }} />;
  }
  if (q.blank === "1") return <JobEditor id={null} title="" why="" budget={JOBMAP_CAPS.budgetUsd.start} steps={[]} menu={menu} />;
  const { cards } = await libraryCards(menu);
  const filter = q.show === "fits" ? "fits" : "all";
  const shown = filter === "fits" ? cards.filter((c) => c.fits) : cards;
  return <NewJobHome groups={libraryGroups(shown)} total={cards.length} fitting={cards.filter((c) => c.fits).length} filter={filter} />;
}
