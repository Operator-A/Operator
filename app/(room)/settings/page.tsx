// Settings > General (docs/settings.md): time zone, theme, who is signed in; then the org switch and how this OPERATOR
// runs, and last the one line asking for a star or a tip (decided 2026-12-15). The switch had its own Schedule section until it was all that was left there (decided 2026-12-15).
import { cookies } from "next/headers";
import { SignOutButton } from "@/dashboard/components/signOut";
import { getOrgSwitch, getTz, requireSession } from "@/dashboard/data";
import { turnOffOrg, turnOrgBackOn } from "@/dashboard/actions";
import { OrgSwitch } from "@/dashboard/components/OrgSwitch";
import { dbLock } from "@/core/db";
import { ROLE_LABELS, ROLE_WORDS } from "@/core/roles";
import { controlsOn } from "@/dashboard/session";
import { ThemeToggle } from "@/dashboard/components/client";
import { TimeZoneForm } from "@/dashboard/components/settingsForms";
import { SectionHead } from "@/dashboard/components/settingsHead";
import { saveTimeZone } from "@/dashboard/orgActions";
import { DEFAULT_TZ } from "@/core/time";
import { settings } from "@/core/settings";
import { NO_SETTINGS } from "@/core/settings-rules";
import { SUPPORT_LINE, SUPPORT_LINKS } from "@/core/support-links";

const onOff = (on: boolean) => <span className="pill sm" style={on ? { background: "var(--mint-soft)", color: "var(--mint-ink)" } : { background: "var(--soft)", color: "var(--ink2)" }}>{on ? "On" : "Off"}</span>;

/** A label (with a short line under it) on the left, its control on the right; stacks on a phone. */
const line = (k: React.ReactNode, v: React.ReactNode, first?: boolean) => (
  <div className={"set-row" + (first ? "" : " rule")}><span className="set-row-k">{k}</span>{v}</div>
);

export const maxDuration = 300;

export default async function General() {
  const [orgSwitch, me, own, jar, tz] = await Promise.all([getOrgSwitch(), requireSession(), settings().catch(() => NO_SETTINGS), cookies(), getTz()]);
  const theme = jar.get("cr_theme")?.value === "dark" ? "dark" : "light";
  const lock = dbLock();
  return (
    <>
      <SectionHead title="General" sub="How this OPERATOR looks and runs for you." />
      <div className="card set-card">
        {line(<>Time zone<span className="muted set-hint">Every time shown here, today’s email and spend limits, and when schedules start.</span></>, <TimeZoneForm initial={own.timeZone ?? DEFAULT_TZ} canEdit={me.role === "owner"} save={saveTimeZone} />, true)}
        {line("Theme", <ThemeToggle initial={theme} wide />)}
        {line(<>Signed in as <span style={{ overflowWrap: "anywhere" }}>{me.email}</span><span className="muted set-hint">{ROLE_LABELS[me.role]}: {ROLE_WORDS[me.role]}</span></>, <SignOutButton look="button" />)}
      </div>
      <span className="set-group" id="org">How it runs</span>
      <OrgSwitch tz={tz} org={orgSwitch} controls={controlsOn()} turnOn={turnOrgBackOn} turnOff={turnOffOrg} />
      <div className="card set-card">
        {line(<>Controls<span className="muted set-hint">Real runs, turning the business back on and raising caps. Whoever runs this OPERATOR turns them on.</span></>, onOff(controlsOn()), true)}
        {line(<>Database lock<span className="muted set-hint">{lock.on ? "The database itself only lets this business’s rows through, on top of the app’s own checks." : lock.problem ?? "Off: the app’s own checks keep each business to its rows. Turn on with SUPABASE_SIGNING_KEY and SUPABASE_PUBLISHABLE_KEY in Vercel (docs/tenancy.md, slice 2b)."}</span></>, onOff(lock.on))}
      </div>
      <span className="set-group" id="support">Support OPERATOR</span>
      <div className="card set-card">
        {line(<>Free and open source<span className="muted set-hint">{SUPPORT_LINE}</span></>, (
          <span className="set-support">
            {SUPPORT_LINKS.map((l) => <a key={l.key} className="btn sm outline" href={l.href} target="_blank" rel="noopener noreferrer">{l.label}</a>)}
          </span>
        ), true)}
      </div>
    </>
  );
}
