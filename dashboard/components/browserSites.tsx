// Connections › Web › Sites (docs/browser.md, agents browse the web slice 2), to the approved mockup's Sites board:
// where agents may look (Any public site / Only these sites), each listed site with its sign-in and its action, and
// Sign in to a site. Every job step that looks at web pages opens a signed-in site signed in (decided 2026-12-18), so
// there is nothing to pick per step. Reads in one round; the controls are a small client part.
import { listSites, readReachSetting } from "@/core/browser-sites";
import { reachLine, siteView } from "@/core/browser-site-rules";
import { mcpStatus } from "@/integrations/mcp";
import { SitesPanel } from "@/dashboard/components/browserSitesPanel";

export async function SitesTab({ canSet }: { canSet: boolean }) {
  const [sites, reach, st] = await Promise.all([listSites().catch(() => null), readReachSetting(), mcpStatus("browser").catch(() => null)]);
  if (!sites) return <span className="cx-intro">Sites aren’t set up yet. The owner applies the browser_sites migration first; until then every step looks signed out at any public site.</span>;
  const connected = !!st?.connected && !st.paused;
  return (
    <SitesPanel
      reach={reach}
      lines={{ any: reachLine("any", sites.length), only: reachLine("only", sites.length) }}
      rows={sites.map((s) => siteView(s))}
      canSet={canSet}
      connected={connected}
    />
  );
}
