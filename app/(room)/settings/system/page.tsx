// Settings > System (connections at a glance slice 5, decided 2026-12-05): what OPERATOR itself runs on, the agents'
// database and the token vault, moved here from the bottom of Connections. Read only: both are set in the host's settings.
import { getHealth, requireSession } from "@/dashboard/data";
import { BEHIND_THE_SCENES } from "@/dashboard/connections";
import { Icon } from "@/dashboard/components/Icon";
import { SectionHead } from "@/dashboard/components/settingsHead";

export default async function System() {
  const [h] = await Promise.all([getHealth(), requireSession()]);
  return (
    <>
      <SectionHead title="System" sub="What OPERATOR itself runs on. Set in the host’s settings, not here." />
      <div className="card set-card pad">
        {BEHIND_THE_SCENES.map((b, i) => (
          <div key={b.key} className={"row" + (i ? " rule" : "")} style={{ gap: 12, padding: "10px 0", alignItems: "flex-start" }}>
            <Icon name={b.icon} size={16} style={{ marginTop: 2, flex: "none" }} />
            <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2 }}><span style={{ fontSize: 14, fontWeight: 600 }}>{b.name}</span><span className="ink2" style={{ fontSize: 12.5 }}>{h[b.key] ? b.about : b.setup}</span></span>
            <span className="pill sm" style={{ background: h[b.key] ? "var(--mint-soft)" : "var(--red-soft)", color: h[b.key] ? "var(--mint-ink)" : "var(--red-ink)" }}>{h[b.key] ? "Set up" : "Not set up"}</span>
          </div>
        ))}
      </div>
    </>
  );
}
