// The org switch on Settings > Schedule (docs/org-schedule.md): while it is on, saved job schedules start on their own
// (docs/job-maps.md); off, nothing starts by itself. Turning it off is always allowed.
import type { ActionResult } from "@/dashboard/actions";
import type { OrgState } from "@/core/org-switch";
import { when } from "@/dashboard/format";
import { zoneLabel } from "@/core/time";
import Link from "next/link";
import { ActionButton } from "./client";
import { Icon } from "./Icon";

type Act = () => Promise<ActionResult>;

export function OrgSwitch({ org, controls, turnOn, turnOff, tz }: { tz: string; org: OrgState; controls: boolean; turnOn: Act; turnOff: Act }) {
  return (
    <section className="card" aria-label="The org" style={{ background: "var(--dark)", color: "#fff", border: 0, borderRadius: 24, padding: "24px 26px", display: "flex", flexDirection: "row", flexWrap: "wrap", gap: 20, alignItems: "center" }}>
      <div className="row" style={{ gap: 16, flex: "1 1 380px", minWidth: 0, alignItems: "center" }}>
        <span aria-hidden style={{ width: 52, height: 52, borderRadius: 999, background: "var(--dark2)", display: "grid", placeItems: "center", flex: "none", color: org.on ? "var(--mint)" : "#8A8A93" }}><Icon name="power" size={24} /></span>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
          <span style={{ fontSize: 21, fontWeight: 700, letterSpacing: "-.01em" }}>{org.on ? "Your business is on" : "Your business is off"}</span>
          <span style={{ fontSize: 13.5, color: "#C3C3CB", lineHeight: 1.5 }}>
            {org.on
              ? "Jobs on a schedule start on their own at their time. Jobs you start by hand start when you tap Start."
              : "Nothing starts on its own. Jobs on a schedule wait until you turn it back on; you can still start a job by hand."}
          </span>
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
        {org.on ? (
          <ActionButton className="btn danger on-dark" action={turnOff}
            confirm={{ title: "Turn off your business?", body: "Scheduled jobs stop starting on their own. Turning it back on brings back the same schedules.", confirmLabel: "Turn it off", kind: "danger" }}>
            Turn it off
          </ActionButton>
        ) : org.at ? (
          <ActionButton className="btn primary" action={turnOn} disabled={!controls}
            title={!controls ? "Real runs are switched off on this OPERATOR. Whoever runs it can turn them on." : undefined}
            confirm={{ title: "Turn your business back on?", body: "Jobs on a schedule start on their own again at their next time.", confirmLabel: "Turn it back on" }}>
            Turn it back on
          </ActionButton>
        ) : (
          <Link href="/jobs/new" className="btn primary">Map your first job</Link>
        )}
        {!org.on && !controls && <span style={{ fontSize: 12, color: "#C3C3CB" }}>Needs real runs switched on</span>}
        {org.on && org.at && <span style={{ fontSize: 12, color: "#C3C3CB" }}>On since {when(org.at, tz)} {zoneLabel(tz, org.at)}</span>}
      </div>
    </section>
  );
}
