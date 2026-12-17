// Settings in sections (docs/settings.md): the title and the section menu around each section's page.
import { SettingsNav } from "@/dashboard/components/settingsNav";
import { sectionMenu } from "@/dashboard/settings-sections";
import { adminOrgId, hostsManyBusinesses } from "@/core/admin-org";
import { seesBusinesses } from "@/core/remove-business-rules";
import { requireSession } from "@/dashboard/data";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const me = hostsManyBusinesses() ? await requireSession() : null;
  const menu = sectionMenu(hostsManyBusinesses(), seesBusinesses(me, adminOrgId()));
  return (
    <div className="stack">
      <h1 className="h1">Settings</h1>
      <div className="set-wrap">
        <SettingsNav sections={menu} />
        <div className="set-body">{children}</div>
      </div>
    </div>
  );
}
