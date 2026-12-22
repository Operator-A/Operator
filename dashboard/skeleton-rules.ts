// Which loading screen stands for which page (decided 2026-12-15, docs/speed.md "Loading screens match their pages").
// check:skeletons reads this table: every Control Room page that draws something has a loading screen in its own folder,
// drawn by a skeleton in dashboard/components/pageSkels.tsx with the page's outer classes and fixed title.

export interface PageSkel {
  /** The page's folder under app/(room), "" for the Overview. */
  folder: string;
  /** The skeleton in dashboard/components/pageSkels.tsx its loading.tsx draws. */
  skel: string;
  /** The component the page draws, as file:function (a page's own default export counts). */
  page: string;
  /** The classes both the page and its skeleton start their outer frame with. */
  frame: string;
  /** The words the page's h1 always shows, if any (a job's name comes from data, so it has none). */
  title?: string;
  /** When `page` is a shared part (Settings' section heading), the tag the folder's page.tsx must draw. */
  via?: string;
  /** Another view the same folder draws (New skill, the Products chapter), held to the same skeleton. */
  alt?: { page: string; frame: string; title?: string };
}

const SETTINGS = (folder: string): PageSkel => ({ folder, skel: "SettingsSkel", page: "dashboard/components/settingsHead.tsx:SectionHead", frame: "set-head", via: "<SectionHead" });

export const PAGE_SKELS: readonly PageSkel[] = [
  { folder: "", skel: "OverviewSkel", page: "dashboard/components/jobs.tsx:JobsHome", frame: "dp jb ov-page", title: "Overview" },
  { folder: "jobs/[id]", skel: "JobSkel", page: "dashboard/components/jobs.tsx:JobPage", frame: "dp jb" },
  { folder: "jobs/[id]/edit", skel: "EditSkel", page: "dashboard/components/jobsClient.tsx:JobEditor", frame: "dp jb" },
  { folder: "jobs/new", skel: "NewJobSkel", page: "dashboard/components/jobChat.tsx:JobChat", frame: "dp jb jc", title: "New job" },
  { folder: "jobs/library", skel: "LibrarySkel", page: "dashboard/components/library.tsx:LibraryHome", frame: "dp jb lb", title: "Job library" },
  { folder: "jobs/library/[id]", skel: "LibraryJobSkel", page: "dashboard/components/library.tsx:LibraryJobView", frame: "dp jb lb" },
  { folder: "team", skel: "TeamSkel", page: "dashboard/components/team.tsx:TeamHome", frame: "dp jb tm", title: "Team" },
  { folder: "team/[id]", skel: "TeammateSkel", page: "dashboard/components/team.tsx:TeammateView", frame: "dp jb tm" },
  // loading screens slice 2 (decided 2026-12-15)
  { folder: "activity", skel: "ActivitySkel", page: "app/(room)/activity/page.tsx:Activity", frame: "stack act", title: "Activity" },
  { folder: "inbox", skel: "InboxSkel", page: "dashboard/components/inbox.tsx:InboxView", frame: "dp ibx", title: "Inbox" },
  { folder: "runs/[id]", skel: "RunSkel", page: "app/(room)/runs/[id]/page.tsx:Replay", frame: "card dark" },
  { folder: "connections", skel: "ConnectionsSkel", page: "app/(room)/connections/page.tsx:Connections", frame: "cg-head", title: "Connections" },
  { folder: "connections/[id]", skel: "ConnectionSkel", page: "dashboard/components/connectionPage.tsx:ConnectionPage", frame: "cx" },
  { folder: "connections/add", skel: "AddServerSkel", page: "app/(room)/connections/add/page.tsx:AddServer", frame: "cx" },
  { folder: "connections/ai/[kind]", skel: "AiSkel", page: "app/(room)/connections/ai/[kind]/page.tsx:AiPage", frame: "cx" },
  { folder: "connections/claude-tasks", skel: "ClaudeTasksSkel", page: "app/(room)/connections/claude-tasks/page.tsx:ClaudeTasksPage", frame: "cx", title: "Connections" },
  { folder: "connections/find", skel: "FindToolSkel", page: "app/(room)/connections/find/page.tsx:FindATool", frame: "stack", title: "Find a tool" },
  { folder: "handbook", skel: "HandbookSkel", page: "dashboard/components/handbookPage.tsx:HandbookView", frame: "dp hb", title: "Handbook" },
  { folder: "handbook/[section]", skel: "HandbookSectionSkel", page: "dashboard/components/handbookSection.tsx:HandbookSectionView", frame: "dp hbs" },
  { folder: "handbook/chapter/[chapter]", skel: "ChapterSkel", page: "dashboard/components/handbookChapter.tsx:ChapterPane", frame: "dp hb bb",
    alt: { page: "dashboard/components/handbookProducts.tsx:ProductsChapterView", frame: "dp hbs hbp", title: "Products and prices" } },
  { folder: "handbook/dept/[name]", skel: "RulesSkel", page: "dashboard/components/rules.tsx:DeptRulesView", frame: "dp rl" },
  { folder: "jobs/[id]/rules", skel: "RulesSkel", page: "dashboard/components/rules.tsx:JobRulesView", frame: "dp rl" },
  { folder: "handbook/interview/[section]", skel: "InterviewSkel", page: "app/(room)/handbook/interview/[section]/page.tsx:BrandInterviewPage", frame: "dp bbi" },
  { folder: "handbook/walk/[section]", skel: "WalkSkel", page: "app/(room)/handbook/walk/[section]/page.tsx:BrandWalkPage", frame: "dp bw" },
  { folder: "skills", skel: "SkillsSkel", page: "dashboard/components/skills.tsx:SkillsLibrary", frame: "dp sk", title: "Skills" },
  { folder: "skills/[id]", skel: "SkillSkel", page: "dashboard/components/skills.tsx:SkillPage", frame: "dp sk",
    alt: { page: "dashboard/components/skills.tsx:NewSkill", frame: "dp sk" } },
  { folder: "skills/browse", skel: "BrowseSkillsSkel", page: "dashboard/components/skills.tsx:SkillsBrowse", frame: "dp sk", title: "Browse more" },
  // Shared brain (only where many businesses are hosted) draws its cards inside the same Settings frame
  { ...SETTINGS("settings/brain"), via: undefined },
  // Businesses' confirm page (admin business owners only) draws its own heading inside the same Settings frame
  { ...SETTINGS("settings/businesses/[id]"), via: undefined },
  ...["settings", "settings/apps", "settings/audit", "settings/business", "settings/channels", "settings/limits",
    "settings/people", "settings/businesses", "settings/system"].map(SETTINGS),
];

/** Pages that only send you on to another page: they draw nothing, so they need no loading screen of their own. */
export const REDIRECT_ONLY: readonly string[] = ["approvals", "jobs", "runs", "status", "handbook/walk"];

/** The source of one exported function (from its `export function` line to the next top-level `export`). */
export function functionSource(src: string, name: string): string | null {
  const start = src.search(new RegExp(`^export (default )?(async )?function ${name}\\b`, "m"));
  if (start < 0) return null;
  const rest = src.slice(start + 1);
  const next = rest.search(/^export /m);
  return next < 0 ? src.slice(start) : src.slice(start, start + 1 + next);
}

/** Whether a component's source draws an element whose classes start with `frame` (a plain or a template class). */
export function hasFrame(src: string, frame: string): boolean {
  const esc = frame.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:className=|\\? |: )"${esc}[ "]|className=\\{\`${esc}[ $\`]`).test(src);
}

/** Whether a component's source shows the fixed title in its h1. */
export const hasTitle = (src: string, title: string) => new RegExp(`<h1( className="[^"]*")?>${title}</h1>`).test(src) || src.includes(`title="${title}"`);
