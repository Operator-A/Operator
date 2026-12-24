import Link from "next/link";
import { cookies } from "next/headers";
import { jobTools, toConnect } from "@/dashboard/connections";
import { toolStepUses, type ToolStepUse } from "@/core/jobmaps";
import { getCounts, getFrame, getHealth, requireSession } from "@/dashboard/data";
import { INBOX_HREF, redOfFloor } from "@/dashboard/inbox-rules";
import { isLive } from "@/dashboard/status";
import { HeaderPop, LiveRefresher, MenuButton, MenuRoot, SideLink, SideMenu, ThemeToggle, type RecentRun } from "@/dashboard/components/client";
import { Icon } from "@/dashboard/components/Icon";
import { SUPPORT_LINKS } from "@/core/support-links";
import { SignOutButton } from "@/dashboard/components/signOut";
import { BusinessFace, BusinessRows, DrawerBusinesses, NewBusinessRow } from "@/dashboard/components/businessMenu";
import { switchBusiness } from "@/dashboard/businessActions";
import { myBusinesses } from "@/dashboard/signin";
import { loadBusiness } from "@/core/business";
import { UNKNOWN_BUSINESS, initials } from "@/core/business-rules";
import { ROLE_LABELS, atLeast } from "@/core/roles";
import { liveRows, minsWord, workingWord } from "@/dashboard/header-rules";
import { ACTIVITY_HREF } from "@/dashboard/activity-rules";
import { alertCount } from "@/core/ops";
import { SIDE_COOKIE, parseSide } from "@/dashboard/compact-rules";
import { CompactWatch } from "@/dashboard/components/compact";
import { PhoneTitle } from "@/dashboard/components/phoneTitle";
import { ThinkingRoot } from "@/dashboard/components/thinking";
import { thinkingView } from "@/dashboard/thinking";
import { THINKING_START } from "@/core/thinking-rules";
import { NAV_TOP } from "@/dashboard/nav-rules";
import { ReportDock } from "@/dashboard/components/deptReport";
import { liveReports } from "@/core/dept-reports";

// a message to Avery (the Company page) or to a head (a department page) is a run on that page. Every Control Room page
// has the same limit (click-speed slice 5): Vercel groups pages with the same settings into one function, so a click
// from one page to another lands on a copy that is already warm instead of starting a new one.
export const maxDuration = 300;

export default async function RoomLayout({ children }: { children: React.ReactNode }) {
  // one round for everything the frame shows (card 202, docs/speed.md); a bad session still redirects before anything is drawn
  // the frame's own small crew read (rule 19): recent runs and agents' names, not the whole roster; the counts and tools beside it
  // the thinking model switcher (docs/thinking-model.md): the pick and every model's cost, in the same round
  // department reports (slice 1): the ones started in the last 30 minutes, for the pill that follows you across pages
  // the saved jobs' step tools, for the Connections count (the same tiles the Connections page shows as Not set up)
  const [floor, counts, healthOf, jar, biz, me, broken, mine, thinking, reports, uses] = await Promise.all([getFrame(), getCounts(), getHealth(), cookies(), loadBusiness().catch(() => UNKNOWN_BUSINESS), requireSession(), alertCount().catch(() => 0), requireSession().then((m) => myBusinesses(m, "")),
    requireSession().then((m) => thinkingView(atLeast(m.role, "owner"))).catch(() => ({ model: null, picked: null, effort: THINKING_START.effort, canEdit: false, groups: [] })),
    liveReports().catch(() => []), toolStepUses().catch((): ToolStepUse[] => [])]);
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
  const waiting = redOfFloor(counts);
  // the menu (dashboard/nav-rules.ts, simpler menu, decided 2026-12-22): Feed is home, then Jobs, the Inbox with the red
  // count (everything to Approve or Answer) and the Handbook; Settings sits apart at the bottom
  const nav = NAV_TOP.map((it) => (it.href === INBOX_HREF ? { ...it, count: waiting ? String(waiting) : undefined, red: true } : it));
  // Activity is the Ops check and Runs on one page (docs/ops.md): a red dot only while something cheap to count is broken (failed or late jobs, paused connections)
  const connect = toConnect(healthOf, jobTools(uses));
  const more = [
    { href: ACTIVITY_HREF, match: [ACTIVITY_HREF, "/runs*"], icon: "activity", label: "Activity", dot: broken ? `${broken} need${broken === 1 ? "s" : ""} a look` : undefined },
    { href: "/connections", match: "/connections", icon: "plug", label: "Connections", count: connect ? String(connect) : undefined, hint: connect ? `${connect} to connect` : undefined },
  ];
  const moreList = <><span className="side-h6">More</span>{more.map((it) => <SideLink key={it.label} {...it} />)}</>;
  return (
    <div className="page">
      <div className="ws">
        <MenuRoot>
        <ThinkingRoot view={thinking}>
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
          {/* phones: the floating pill (decided 2026-12-14): the page's name over the business and how many runs work now */}
          <PhoneTitle biz={biz.name} working={live.length} />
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
              <div className="side-group">{moreList}</div>
            </div>
            <SideLink href="/settings" match="/settings*" icon="settings" label="Settings" />
            {/* OPERATOR is free (decided 2026-12-15): a star and a tip, plain links out under Settings; icons only when folded */}
            <div className="side-support">
              {SUPPORT_LINKS.map((l) => (
                <a key={l.key} href={l.href} target="_blank" rel="noopener noreferrer" className="side-item" title={l.label}>
                  <Icon name={l.icon} size={17} /><span className="side-t">{l.label}</span>
                </a>
              ))}
            </div>
            {/* phones: your initial's menu is hidden in the top bar, so who you are, light or dark and Sign out end the drawer */}
            <div className="side-me phone-only">
              <div className="hp-who"><b>{me.email}</b>{ROLE_LABELS[me.role]}</div>
              <ThemeToggle initial={theme} wide />
              <SignOutButton />
            </div>
          </SideMenu>
          <main className="main"><CompactWatch />{children}</main>
          <LiveRefresher runs={recent} />
          <ReportDock initial={reports} />
        </div>
        </ThinkingRoot>
        </MenuRoot>
      </div>
    </div>
  );
}
