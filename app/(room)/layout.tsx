import Link from "next/link";
import { cookies } from "next/headers";
import { toConnect } from "@/dashboard/connections";
import { getFloor, requireSession } from "@/dashboard/data";
import { INBOX_HREF, redOfFloor } from "@/dashboard/inbox-rules";
import { isLive } from "@/dashboard/status";
import { HeaderPop, LiveRefresher, MenuButton, MenuRoot, SideLink, SideMenu, ThemeToggle, type RecentRun } from "@/dashboard/components/client";
import { Icon } from "@/dashboard/components/Icon";
import { SignOutButton } from "@/dashboard/components/signOut";
import { BusinessFace, BusinessRows, DrawerBusinesses, NewBusinessRow } from "@/dashboard/components/businessMenu";
import { switchBusiness } from "@/dashboard/businessActions";
import { myBusinesses } from "@/dashboard/signin";
import { companySeat, headOf } from "@/core/org";
import { AskBar, AskFab } from "@/dashboard/components/askBar";
import { deptHue, headAgentId, needsByDept } from "@/dashboard/dept-rules";
import { SideDept } from "@/dashboard/components/deptTabs";
import { addDeptHref } from "@/dashboard/company-rules";
import { loadBusiness } from "@/core/business";
import { UNKNOWN_BUSINESS, initials } from "@/core/business-rules";
import { ROLE_LABELS, atLeast } from "@/core/roles";
import { liveRows, minsWord, workingWord } from "@/dashboard/header-rules";
import { ACTIVITY_HREF } from "@/dashboard/activity-rules";
import { alertCount } from "@/core/ops";
import { SIDE_COOKIE, parseSide } from "@/dashboard/compact-rules";
import { CompactWatch } from "@/dashboard/components/compact";

// a message to Avery (the Company page) or to a head (a department page) is a run on that page. Every Control Room page
// has the same limit (click-speed slice 5): Vercel groups pages with the same settings into one function, so a click
// from one page to another lands on a copy that is already warm instead of starting a new one.
export const maxDuration = 300;

export default async function RoomLayout({ children }: { children: React.ReactNode }) {
  // one round for everything the frame shows (card 202, docs/speed.md); a bad session still redirects before anything is drawn
  const [floor, jar, biz, me, broken, mine] = await Promise.all([getFloor(), cookies(), loadBusiness().catch(() => UNKNOWN_BUSINESS), requireSession(), alertCount().catch(() => 0), requireSession().then((m) => myBusinesses(m, ""))]);
  // the business menu (business switcher slice 1): every business this sign-in can open, the current one checked
  const bizRows = mine.map((b) => (b.current ? { ...b, name: biz.name, initials: initials(biz.name) } : b));
  const canAddBiz = atLeast(me.role, "owner");
  const org = floor.chart; // read once with the floor (card 302)
  const theme = jar.get("cr_theme")?.value === "dark" ? "dark" : "light";
  // the sidebar folded or open, as the person left it on this browser (decided 2026-12-09); untouched, CSS decides by width
  const sideMode = parseSide(jar.get(SIDE_COOKIE)?.value);
  // the top bar (slice 9): one working pill for the runs live now; the bell opens the Inbox (inbox slice 1)
  const live = liveRows(floor.runs, floor.byId, org, floor.now);
  // runs from the last 10 minutes, so the refresher can poll while one is live and say when it ends
  const recent: RecentRun[] = floor.runs
    .filter((r) => floor.now - Date.parse(r.started_at) < 10 * 6e4)
    .map((r) => ({ id: r.id, name: floor.byId[r.agent_id]?.name ?? r.agent_id, status: r.status, live: isLive(r, floor.now) }));
  // the red count: everything to Approve or Answer in the Inbox (decided 2026-12-09), from the floor's counts, no extra read
  const waiting = redOfFloor(floor);
  // Today and the Inbox first; Activity and Connections under the departments; Settings sits apart at the bottom of the sidebar
  const nav = [
    // Today is the old Company page with the Inbox strip on top (inbox slice 1)
    { href: "/", match: ["/", "/agents/*"], icon: "layout-dashboard", label: "Today" },
    // the Inbox carries the red count: what the Company › Approvals tab held, and what the bell listed
    { href: INBOX_HREF, match: [INBOX_HREF, "/proposals*"], icon: "inbox", label: "Inbox", count: waiting ? String(waiting) : undefined, red: true },
    // Jobs (docs/job-maps.md, slice 1): maps of steps OPERATOR runs; slice 2 makes it the home page
    { href: "/jobs", match: ["/jobs", "/jobs/*"], icon: "workflow", label: "Jobs" },
    // Projects (docs/projects.md, slice 1): goals with a finish line, a board of tasks and an owner agent
    { href: "/projects", match: ["/projects", "/projects/*"], icon: "clipboard-list", label: "Projects" },
    // the Handbook (handbook slice 1): what every agent reads, which was Company > Brand
    { href: "/handbook", match: ["/handbook", "/handbook/*"], icon: "book-open", label: "Handbook" },
    // Skills (docs/skills.md, skills library slice 1): the business's written ways to do a task, switched on per agent
    { href: "/skills", match: ["/skills", "/skills/*"], icon: "sparkles", label: "Skills" },
  ];
  // Activity is the Ops check and Runs on one page (docs/ops.md): a red dot only while something cheap to count is broken (failed or late jobs, paused connections)
  const more = [
    { href: ACTIVITY_HREF, match: [ACTIVITY_HREF, "/runs*"], icon: "activity", label: "Activity", dot: broken ? `${broken} need${broken === 1 ? "s" : ""} a look` : undefined },
    // Packs (packs slice 4): every department and agent pack this business can add
    { href: "/packs", match: ["/packs", "/packs/*"], icon: "package", label: "Packs" },
    { href: "/connections", match: "/connections", icon: "plug", label: "Connections", note: toConnect(floor.health, floor.grants), noteColor: "var(--ink2)" },
  ];
  const moreList = <><span className="side-h6">More</span>{more.map((it) => <SideLink key={it.label} {...it} />)}</>;
  // each department under its own name, with its head and a red count of what waits on you there (docs/department-pages.md)
  const deptNeeds = org ? needsByDept(org.departments.map((d) => d.id), floor.approvalOwners.map((o) => o.dept)).byDept : {};
  const depts = (org?.departments ?? []).map((d, i) => {
    const head = headAgentId(org!, d.id), seat = headOf(org!, d.id);
    const who = head ? floor.byId[head]?.name : seat?.holder === "owner" ? "You" : null;
    return { href: `/dept/${d.id}`, name: d.name, sub: who ? `${who} · ${seat?.title ?? "Head"}` : "No head yet", hue: deptHue(i), count: deptNeeds[d.id] ?? 0 };
  });
  // Add a department opens its sheet on the Company page: Avery's interview first, then department packs (packs slice 3)
  const deptList = <><span className="side-h6">Departments</span>{depts.map((it) => <SideDept key={it.href} {...it} />)}<SideLink href={addDeptHref()} match={[]} icon="plus" label="Add a department" /></>;
  const deptGroup = deptList && <div className="side-group">{deptList}</div>;
  // the Ask your team bar (docs/handoffs.md, slice 3): the chief of staff's name from the chart already read, no fetch
  const seat = org ? companySeat(org) : null;
  const chief = (seat?.holder === "agent" && seat.agentId && floor.byId[seat.agentId]?.name) || "Avery";

  return (
    <div className="page">
      <div className="ws">
        <MenuRoot>
        <header className="topbar">
          {/* phones: the menu button at the left opens the sidebar below as a drawer from the left */}
          <MenuButton alert={!!waiting} />
          {/* wide screens: the business name opens the business menu; phones keep it as a link home and switch from the drawer */}
          <div className="wide-only">
            <HeaderPop label="Switch business" className="brand biz-btn" panelClass="biz" trigger={<BusinessFace name={biz.name} initials={initials(biz.name)} />}>
              <h5>Your businesses</h5>
              <BusinessRows rows={bizRows} action={switchBusiness} />
              {/* business switcher slice 2: owners can make another business under their sign-in */}
              {canAddBiz && <><div className="biz-sep" /><NewBusinessRow /></>}
            </HeaderPop>
          </div>
          {/* phones: the OPERATOR mark, a link home (decided 2026-12-09); the business is at the top of the drawer */}
          <Link href="/" className="brand phone-only" aria-label="OPERATOR home">
            <span className="brand-mark" aria-hidden="true" />
            <span className="brand-word">OPERATOR</span>
          </Link>
          <div className="top-right">
            <HeaderPop label="What’s running now" className={"hp-live" + (live.length ? "" : " quiet")} trigger={<><i className="hp-pulse" /><span className="hp-n">{live.length || ""}</span><span className="hp-word">{workingWord(live.length)}</span></>}>
              <h5>{live.length ? "Running now" : "Nothing is running"}</h5>
              {live.map((r) => (
                <Link key={r.id} href={r.href} className="hp-row" style={r.hue ? ({ "--hue": r.hue } as React.CSSProperties) : undefined}>
                  <i /><b>{r.name} · {r.role}</b><em>{minsWord(r.mins)}</em><span>{r.dept ? `${r.dept}: its checklist posts in the chat.` : "Opens its runs."}</span>
                </Link>
              ))}
              {!live.length && <span className="hp-foot">Agents show here while they work.</span>}
            </HeaderPop>
            {/* the bell opens the Inbox (inbox slice 1): its pip is the same red count as the menu */}
            <Link href={INBOX_HREF} className="round hp-bell" aria-label={waiting ? `Inbox: ${waiting} wait for you` : "Inbox"} title="Inbox"><Icon name="bell" />{waiting > 0 && <span className="hp-pip">{waiting}</span>}</Link>
            <HeaderPop label="Your account" className="hp-me" panelClass="narrow" trigger={me.email.slice(0, 1).toUpperCase()}>
              <div className="hp-who"><b>{me.email}</b>{ROLE_LABELS[me.role]}</div>
              <div className="hp-theme"><ThemeToggle initial={theme} wide /></div>
              <Link href="/settings" className="hp-mi"><Icon name="settings" size={16} />Settings</Link>
              <SignOutButton look="menu" />
            </HeaderPop>
          </div>
        </header>
        <div className="body">
          <SideMenu mode={sideMode}>
            {/* the top places and departments scroll inside the panel when they don't fit; Settings stays pinned */}
            <div className="side-scroll">
              <DrawerBusinesses rows={bizRows} action={switchBusiness} name={biz.name} initials={initials(biz.name)} canAdd={canAddBiz} />
              <div className="side-group">
                {nav.map((it) => <SideLink key={it.label} {...it} />)}
              </div>
              {deptGroup}
              <div className="side-group">{moreList}</div>
            </div>
            <SideLink href="/settings" match="/settings*" icon="settings" label="Settings" />
            {/* phones: your initial's menu is hidden in the top bar, so who you are, light or dark and Sign out end the drawer */}
            <div className="side-me phone-only">
              <div className="hp-who"><b>{me.email}</b>{ROLE_LABELS[me.role]}</div>
              <ThemeToggle initial={theme} wide />
              <SignOutButton />
            </div>
          </SideMenu>
          <main className="main"><AskBar chief={chief} /><CompactWatch />{children}<AskFab chief={chief} /></main>
          <LiveRefresher runs={recent} />
        </div>
        </MenuRoot>
      </div>
    </div>
  );
}
