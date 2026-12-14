import { redirect } from "next/navigation";
import { requireSession } from "@/dashboard/data";
import { editorMenu } from "@/dashboard/jobmaps";
import { libraryCards } from "@/dashboard/library";
import { JobEditor } from "@/dashboard/components/jobsClient";
import { JobChat } from "@/dashboard/components/jobChat";
import { atLeast } from "@/core/roles";
import { JOBMAP_CAPS, readMap } from "@/core/jobmap-rules";
import { jobCatalog } from "@/core/jobmaps";
import { libraryMap } from "@/core/job-library";
import { findLibraryJob } from "@/core/jobs-catalog";
import { firstPicks, readLibraryId } from "@/core/job-library-rules";
import { loadTalk } from "@/core/job-chat";
import { SOURCE_WORDS } from "@/core/job-draft-rules";
import { JOB_CHAT_CAPS, START_CHIPS } from "@/core/job-chat-rules";

// New job (docs/job-maps.md, slices 1 and 4a; the chat decided 2026-12-14). Owner only. Talk the job through with OPERATOR
// (a draft's chat at `?draft=<id>`, its map beside it), or a library job in the editor as a new job (`?from=<id>`), or a
// blank map (`?blank=1`), or a draft a member's Claude sent through draft_job. Every map is words read through readMap, and
// nothing is granted until Save map. One read round.
export default async function NewJob({ searchParams }: { searchParams: Promise<{ from?: string; blank?: string; draft?: string }> }) {
  const q = await searchParams;
  const [me, menu, draft] = await Promise.all([requireSession(), editorMenu(), q.draft ? loadTalk(q.draft) : null]);
  if (!atLeast(me.role, "owner")) redirect("/");
  const caps = { usd: JOB_CHAT_CAPS.usd, chars: JOB_CHAT_CAPS.chars };
  if (draft && draft.source === "claude") {
    const m = readMap(draft.map, jobCatalog()).map;
    const n = m.steps.length;
    return <JobEditor id={null} title={m.title} why={m.why} department={m.department} budget={m.budgetUsd} steps={m.steps} start={m.start} menu={menu}
      banner={{ label: SOURCE_WORDS.claude, text: `A model wrote ${n === 1 ? "this step" : `these ${n} steps`}. Check each one: open a step to change who does it, what it reads and what it hands on. Nothing runs and no step gets a tool until you Save map.`, left: draft.left }} />;
  }
  if (draft) return <JobChat draft={{ id: draft.id, turns: draft.turns, map: readMap(draft.map, jobCatalog()).map, left: draft.left }} picks={[]} total={0} chips={START_CHIPS} menu={menu} caps={caps} />;
  const from = readLibraryId(q.from);
  const lib = from ? await findLibraryJob(from) : undefined;
  if (lib) {
    const m = readMap(libraryMap(lib), jobCatalog()).map;
    return <JobEditor id={null} title={m.title} why={m.why} department={m.department} budget={m.budgetUsd} steps={m.steps} start={m.start} menu={menu}
      banner={{ label: "from" in lib ? "From the community library" : "From the library", text: `“${lib.title}” as a new job. Check each step: open one to change who does it, what it reads and what it hands on. Nothing runs and no step gets a tool until you Save map.` }} />;
  }
  if (q.blank === "1") return <JobEditor id={null} title="" why="" budget={JOBMAP_CAPS.budgetUsd.start} steps={[]} menu={menu} />;
  const { cards } = await libraryCards(menu);
  const picks = firstPicks(cards).map((c) => ({ id: c.id, title: c.title, blurb: c.blurb, department: c.department, squares: c.squares }));
  return <JobChat draft={null} picks={picks} total={cards.length} chips={START_CHIPS} menu={menu} caps={caps} />;
}
