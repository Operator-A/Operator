// Connections › Web › Sites (docs/browser.md, agents browse the web slice 2), to the approved mockup's Sites board:
// where agents may look (Any public site / Only these sites), each listed site with its sign-in, the agents who open it
// signed in and its action, and Sign in to a site. Reads in one round; the controls are a small client part.
import { listSites, readReachSetting } from "@/core/browser-sites";
import { reachLine, siteView } from "@/core/browser-site-rules";
import { mcpStatus } from "@/integrations/mcp";
import type { CrewFloor } from "@/dashboard/data";
import { SitesPanel } from "@/dashboard/components/browserSitesPanel";

export async function SitesTab({ f, canSet }: { f: CrewFloor; canSet: boolean }) {
  const [sites, reach, st] = await Promise.all([listSites().catch(() => null), readReachSetting(), mcpStatus("browser").catch(() => null)]);
  if (!sites) return <span className="cx-intro">Sites aren’t set up yet. The owner applies the browser_sites migration first; until then every agent looks signed out at any public site.</span>;
  const names: Record<string, string> = Object.fromEntries(Object.entries(f.agents).map(([id, a]) => [id, a.name]));
  const looks = Object.keys(f.grants).filter((a) => f.grants[a].includes("browser_look")).map((id) => ({ id, name: names[id] ?? id }));
  const connected = !!st?.connected && !st.paused;
  return (
    <SitesPanel
      reach={reach}
      lines={{ any: reachLine("any", sites.length), only: reachLine("only", sites.length) }}
      rows={sites.map((s) => siteView(s, names))}
      looks={looks}
      canSet={canSet}
      connected={connected}
    />
  );
}
