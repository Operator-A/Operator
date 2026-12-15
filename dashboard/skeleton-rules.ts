// Which loading screen stands for which page (decided 2026-12-15, docs/speed.md "Loading screens match their pages").
// check:skeletons reads this table: every Control Room page that draws something has a loading screen in its own folder,
// drawn by a skeleton in dashboard/components/pageSkels.tsx with the page's outer classes and fixed title.

export interface PageSkel {
  /** The page's folder under app/(room), "" for the Overview. */
  folder: string;
  /** The skeleton in dashboard/components/pageSkels.tsx its loading.tsx draws. */
  skel: string;
  /** The component the page draws, as file:function. */
  page: string;
  /** The classes both the page and its skeleton start their outer frame with. */
  frame: string;
  /** The words the page's h1 always shows, if any (a job's name comes from data, so it has none). */
  title?: string;
}

export const PAGE_SKELS: readonly PageSkel[] = [
  { folder: "", skel: "OverviewSkel", page: "dashboard/components/jobs.tsx:JobsHome", frame: "dp jb ov-page", title: "Overview" },
  { folder: "jobs/[id]", skel: "JobSkel", page: "dashboard/components/jobs.tsx:JobPage", frame: "dp jb" },
  { folder: "jobs/[id]/edit", skel: "EditSkel", page: "dashboard/components/jobsClient.tsx:JobEditor", frame: "dp jb" },
  { folder: "jobs/new", skel: "NewJobSkel", page: "dashboard/components/jobChat.tsx:JobChat", frame: "dp jb jc", title: "New job" },
  { folder: "jobs/library", skel: "LibrarySkel", page: "dashboard/components/library.tsx:LibraryHome", frame: "dp jb lb", title: "Job library" },
  { folder: "jobs/library/[id]", skel: "LibraryJobSkel", page: "dashboard/components/library.tsx:LibraryJobView", frame: "dp jb lb" },
  { folder: "team", skel: "TeamSkel", page: "dashboard/components/team.tsx:TeamHome", frame: "dp jb tm", title: "Team" },
  { folder: "team/[id]", skel: "TeammateSkel", page: "dashboard/components/team.tsx:TeammateView", frame: "dp jb tm" },
];

/** Pages that only send you on to another page: they draw nothing, so they need no loading screen of their own. */
export const REDIRECT_ONLY: readonly string[] = ["approvals", "jobs", "runs", "status", "handbook/walk"];

/**
 * Pages whose loading screens are matched in the next slice (the spec's slice 2). Each is checked once it moves into
 * PAGE_SKELS; until then it keeps the loading screen it has.
 */
export const NOT_YET: readonly string[] = [
  "activity", "connections", "connections/[id]", "connections/add", "connections/ai/[kind]", "connections/claude-tasks",
  "connections/find", "handbook", "handbook/[section]", "handbook/chapter/[chapter]", "handbook/interview/[section]",
  "handbook/walk/[section]", "inbox", "runs/[id]", "settings", "settings/[section]", "settings/apps", "settings/audit",
  "settings/business", "settings/channels", "settings/limits", "settings/people", "settings/schedule", "settings/system",
  "skills", "skills/[id]", "skills/browse",
];

/** The source of one exported function (from its `export function` line to the next top-level `export`). */
export function functionSource(src: string, name: string): string | null {
  const start = src.search(new RegExp(`^export (async )?function ${name}\\b`, "m"));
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
export const hasTitle = (src: string, title: string) => src.includes(`<h1>${title}</h1>`) || src.includes(`title="${title}"`);
