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
import { BLANK_LINE, JOB_CHAT_CAPS, START_CHIPS, diffMaps, libraryIntro, type ChatTurn } from "@/core/job-chat-rules";

// New job (docs/job-maps.md, slices 1 and 4a; the chat decided 2026-12-14). Owner only. Talk the job through with OPERATOR
// (a draft's chat at `?draft=<id>`, its map beside it), or a library job (`?from=<id>`) or a blank map (`?blank=1`) open
// on the map with OPERATOR's code-written opening beside it, or a draft a member's Claude sent through draft_job in the
// editor. Every map is words read through readMap, and nothing is granted until Save map. One read round.
const opening = (text: string, extra: Partial<ChatTurn> = {}): ChatTurn => ({ id: "opening", role: "operator", text, ask: "", chips: [], change: null, at: "", ...extra });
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
    const cat = jobCatalog();
    const m = readMap(libraryMap(lib), cat).map;
    const labels = Object.fromEntries(Object.entries(cat.tools).map(([k, v]) => [k, v.label]));
    const change = diffMaps({ ...m, steps: [] }, m, labels);
    const seed = { kind: "library" as const, map: m, turns: [opening(libraryIntro(lib.title).text, { ...libraryIntro(lib.title), change: change ? { ...change, head: "From the library", items: change.items.map((c) => ({ ...c, tag: null })) } : null })] };
    return <JobChat draft={null} seed={seed} picks={[]} total={0} chips={START_CHIPS} menu={menu} caps={caps} />;
  }
  if (q.blank === "1") {
    const seed = { kind: "blank" as const, map: { title: "", why: "", budgetUsd: JOBMAP_CAPS.budgetUsd.start, steps: [] }, turns: [opening(BLANK_LINE)] };
    return <JobChat draft={null} seed={seed} picks={[]} total={0} chips={START_CHIPS} menu={menu} caps={caps} />;
  }
  const { cards } = await libraryCards(menu);
  const picks = firstPicks(cards).map((c) => ({ id: c.id, title: c.title, blurb: c.blurb, department: c.department, squares: c.squares }));
  return <JobChat draft={null} picks={picks} total={cards.length} chips={START_CHIPS} menu={menu} caps={caps} />;
}
