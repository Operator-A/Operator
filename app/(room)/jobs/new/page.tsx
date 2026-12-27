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
import { foldJob, jobTalk, loadTalk, mapOfJob, openChats } from "@/core/job-chat";
import { getJob } from "@/core/jobmaps";
import { SOURCE_WORDS } from "@/core/job-draft-rules";
import { BLANK_LINE, JOB_CHAT_CAPS, JOB_LINE, SAVED_LINE, START_CHIPS, diffMaps, libraryIntro, talkMapFrom, unsavedCount, type ChatTurn } from "@/core/job-chat-rules";
import { orgTz } from "@/core/tz";
import { readSay } from "@/core/dept-report-rules";

// New job (docs/job-maps.md, slices 1 and 4a; the chat decided 2026-12-14). Owner only. Talk the job through with OPERATOR
// (a draft's chat at `?draft=<id>`, its map beside it), or a library job (`?from=<id>`) or a blank map (`?blank=1`) open
// on the map with OPERATOR's code-written opening beside it, or a draft a member's Claude sent through draft_job in the
// editor. Picking a chat up again (decided 2026-12-14): New job lists the chats never saved; `?job=<id>` is a saved job's
// chat (the one it was made in, else a fresh one on its map), whose Save changes saves a new version of that job. `?say=` puts words in the box, unsent (a department report's suggestion); `?fold=<job>` folds another saved job into this one (merge jobs, decided 2026-12-27). Every map
// is words read through readMap, and nothing is granted until the owner saves. One read round. Each chat has its own key, so
// moving between them on this one page (a Continue row, Talk to OPERATOR) starts that chat afresh instead of keeping the last one's state.
const opening = (text: string, extra: Partial<ChatTurn> = {}): ChatTurn => ({ id: "opening", role: "operator", text, ask: "", chips: [], change: null, at: "", ...extra });
const day = (at: string, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric" }).format(Date.parse(at));
export default async function NewJob({ searchParams }: { searchParams: Promise<{ from?: string; blank?: string; draft?: string; job?: string; say?: string; fold?: string }> }) {
  const q = await searchParams;
  const [me, menu, draft, saved, folding] = await Promise.all([requireSession(), editorMenu(), q.draft ? loadTalk(q.draft) : null, q.job ? getJob(q.job) : null, q.fold ? foldJob(q.fold) : null]);
  if (!atLeast(me.role, "owner")) redirect("/");
  const caps = { usd: JOB_CHAT_CAPS.usd, chars: JOB_CHAT_CAPS.chars };
  if (draft && draft.source === "claude") {
    const m = readMap(draft.map, jobCatalog()).map;
    const n = m.steps.length;
    return <JobEditor id={null} title={m.title} why={m.why} department={m.department} budget={m.budgetUsd} steps={m.steps} start={m.start} menu={menu}
      banner={{ label: SOURCE_WORDS.claude, text: `A model wrote ${n === 1 ? "this step" : `these ${n} steps`}. Check each one: open a step to change who does it, what it reads and what it hands on. Nothing runs and no step gets a tool until you Save map.`, left: draft.left }} />;
  }
  // a report's suggestion (department reports slice 1): its words wait in the box, unsent, for the owner to change or send
  const say = readSay(q.say, JOB_CHAT_CAPS.chars);
  // a saved job's chat: the job as saved now is the map; the talk is the chat it was made in (or last talked in), if any
  const job = saved && !("missing" in saved) ? saved.job : null;
  const linked = draft?.jobId ? await getJob(draft.jobId) : null;
  const of = job ?? (linked && !("missing" in linked) ? linked.job : null);
  if (of) {
    const talk = job ? await jobTalk(job.id) : draft;
    // the chat's own map when it holds changes newer than the job's last save, so Save changes saves what the talk changed
    const opensOn = talk ? talkMapFrom({ unsaved: unsavedCount(talk.turns), chatAt: talk.updatedAt, jobAt: of.updated_at }) : "job";
    const map = readMap(opensOn === "chat" && talk ? talk.map : mapOfJob(of), jobCatalog()).map;
    const tz = await orgTz();
    const info = { id: of.id, title: of.title };
    // merge jobs (decided 2026-12-27): `?fold=<job>` is another saved job to fold into this one, read on the server
    const fold = folding && folding.id !== of.id ? { id: folding.id, title: folding.title, squares: folding.squares } : undefined;
    if (!talk) return <JobChat key={`job-${info.id}`} draft={null} job={info} seed={{ kind: "job", map, turns: [opening(JOB_LINE)] }} picks={[]} total={0} chips={START_CHIPS} menu={menu} caps={caps} say={say} fold={fold} />;
    const t = talk.turns;
    const isSaved = (x?: ChatTurn) => x?.role === "note" && x.text.startsWith(SAVED_LINE);
    const turns = [
      ...(t.length && !isSaved(t[0]) ? [{ ...opening(`From when you made it · ${day(t[0].at, tz)}`), id: "made", role: "note" as const }] : []),
      ...t,
      ...(isSaved(t[t.length - 1]) ? [opening(JOB_LINE)] : []),
    ];
    return <JobChat key={`job-${info.id}-${talk.id}`} draft={{ id: talk.id, turns, map, left: [] }} job={info} startLive={map} picks={[]} total={0} chips={START_CHIPS} menu={menu} caps={caps} say={say} fold={fold} />;
  }
  if (draft) return <JobChat key={`draft-${draft.id}`} draft={{ id: draft.id, turns: draft.turns, map: readMap(draft.map, jobCatalog()).map, left: draft.left }} picks={[]} total={0} chips={START_CHIPS} menu={menu} caps={caps} />;
  const from = readLibraryId(q.from);
  const lib = from ? await findLibraryJob(from) : undefined;
  if (lib) {
    const cat = jobCatalog();
    const m = readMap(libraryMap(lib), cat).map;
    const labels = Object.fromEntries(Object.entries(cat.tools).map(([k, v]) => [k, v.label]));
    const change = diffMaps({ ...m, steps: [] }, m, labels);
    const seed = { kind: "library" as const, map: m, turns: [opening(libraryIntro(lib.title).text, { ...libraryIntro(lib.title), change: change ? { ...change, head: "From the library", items: change.items.map((c) => ({ ...c, tag: null })) } : null })] };
    return <JobChat key={`from-${lib.id}`} draft={null} seed={seed} picks={[]} total={0} chips={START_CHIPS} menu={menu} caps={caps} />;
  }
  if (q.blank === "1") {
    const seed = { kind: "blank" as const, map: { title: "", why: "", budgetUsd: JOBMAP_CAPS.budgetUsd.start, steps: [] }, turns: [opening(BLANK_LINE)] };
    return <JobChat key="blank" draft={null} seed={seed} picks={[]} total={0} chips={START_CHIPS} menu={menu} caps={caps} />;
  }
  const [{ cards }, open] = await Promise.all([libraryCards(menu), openChats()]);
  const picks = firstPicks(cards).map((c) => ({ id: c.id, title: c.title, blurb: c.blurb, department: c.department, squares: c.squares }));
  return <JobChat key="start" draft={null} picks={picks} total={cards.length} chats={open.chats} chips={START_CHIPS} menu={menu} caps={caps} say={say} />;
}
