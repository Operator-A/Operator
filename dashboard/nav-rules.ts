// The menu (simpler menu, decided 2026-12-22, docs/control-room.md): Feed is home, Jobs is the map with the job pages under
// it, then the Inbox and the Handbook; Activity and Connections under More; Settings apart at the bottom. Team left the menu
// (its teammates are on Jobs). Pure, so check:nav tests it without a browser.

export interface NavItem { href: string; match: string[]; icon: string; label: string }

/** The top places, in order. The layout adds the Inbox's red count. */
export const NAV_TOP: readonly NavItem[] = [
  { href: "/", match: ["/"], icon: "list", label: "Feed" },
  { href: "/jobs", match: ["/jobs", "/jobs/*"], icon: "layout-grid", label: "Jobs" },
  { href: "/inbox", match: ["/inbox"], icon: "inbox", label: "Inbox" },
  { href: "/handbook", match: ["/handbook", "/handbook/*"], icon: "book-open", label: "Handbook" },
  // Skills (docs/skills.md): the business's written ways to do a task
  { href: "/skills", match: ["/skills", "/skills/*"], icon: "sparkles", label: "Skills" },
];

/** Old Home addresses from before the split (the Overview's ?view=): the Map is Jobs now, the Feed and the List are Home. */
export const HOME_VIEWS: Readonly<Record<string, string>> = { map: "/jobs", feed: "/", list: "/" };
