import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getCrewFloor, requireSession } from "@/dashboard/data";
import { CONN_BY_ID, isConnId } from "@/dashboard/connections";
import { connPage } from "@/dashboard/connection-page";
import { tabOf } from "@/core/connection-tools-rules";
import { ConnectionPage } from "@/dashboard/components/connectionPage";
import { SignIns } from "@/dashboard/components/connectionSignIns";
import { SkelPane } from "@/dashboard/components/skeletons";
import { SitesTab } from "@/dashboard/components/browserSites";
import { listSites } from "@/core/browser-sites";
import { atLeast } from "@/core/roles";
import { isCustomId, serverOfToolId } from "@/core/custom-mcp-rules";
import { getCustomServer, mcpLog, mcpStatus } from "@/integrations/mcp";
import { CustomDetail } from "@/dashboard/components/CustomServers";
import { controlsOn } from "@/dashboard/session";
import Link from "next/link";
import { safeBack } from "@/core/need-rules";
import { toolStepUses, type ToolStepUse } from "@/core/jobmaps";
import { loadCaps } from "@/core/gateway";

// a setup check (card 281) runs on the Sign-ins tab after its button answers, inside this request's time
export const maxDuration = 300;

// One connection's own page (docs/connections.md, connections at a glance, decided 2026-12-05), in place of
// the pane beside the grid: Tools lists every tool its sign-ins reach and the job steps that use each (a writing step's Ask me / Allow is set there); Sign-ins (?tab=signins)
// holds Connect, keys and pickers. The tools read in one round; the sign-ins call their services, so they stream
// in behind a skeleton (docs/speed.md). Connect and its callback live under the sign-in's own id beside this page.
export default async function Connection({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; problem?: string; connected?: string; from?: string; back?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (isCustomId(id)) return <CustomPage id={id} sp={sp} />;
  if (!isConnId(id)) notFound();
  const c = CONN_BY_ID[id];
  const floor = getCrewFloor();
  const [f, me, d, sites, caps] = await Promise.all([floor, requireSession(), connPage(c, floor), c.sites ? listSites().catch(() => null) : null, loadCaps().catch(() => null)]);
  const tab = tabOf(sp.tab);
  const note = sp.problem ? { ok: false, text: sp.problem.slice(0, 300) } : sp.connected ? { ok: true, text: `Connected. Its tools are on the Tools tab; pick them on a job’s steps${c.mcp === "klaviyo" ? ", and pick the list Email list size counts below" : ""}.` } : null;
  return (
    <ConnectionPage d={d} f={f} tab={tab} canSet={atLeast(me.role, "owner")} canAct={atLeast(me.role, "approver")} undo={caps?.undo_window_minutes.value ?? 10} fromSetup={sp.from === "start"} back={safeBack(sp.back)} siteCount={sites?.length ?? 0}
      sites={c.sites ? <Suspense fallback={<SkelPane />}><SitesTab f={f} canSet={atLeast(me.role, "owner")} /></Suspense> : null}
      signIns={<Suspense fallback={<SkelPane />}><SignIns c={c} f={f} role={me.role} note={note} /></Suspense>} />
  );
}

/**
 * A server the owner added (connections at a glance slice 5): the same page frame as a built-in connection, in place
 * of the pane beside the grid. Its own controls (connect, tools on, labels, pins) are as they were.
 */
async function CustomPage({ id, sp }: { id: string; sp: { problem?: string; connected?: string } }) {
  const [f, c, uses] = await Promise.all([getCrewFloor(), getCustomServer(id).catch(() => null), toolStepUses().catch((): ToolStepUse[] => [])]);
  if (!c) notFound();
  const [status, log] = await Promise.all([mcpStatus(c.id), mcpLog(c.id, 10)]);
  const note = sp.problem ? { ok: false, text: sp.problem.slice(0, 300) } : sp.connected ? { ok: true, text: "Connected. Its tools are listed below, all off." } : null;
  // the jobs whose steps read one of its turned-on tools
  const usedBy = [...new Set(uses.filter((u) => u.tools.some((t) => serverOfToolId(t) === c.id)).map((u) => u.job))];
  return (
    <div className="cx">
      <Link href="/connections" className="cx-back"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>Connections</Link>
      <CustomDetail tz={f.tz} c={c} status={status} log={log} controls={controlsOn()} note={note} usedBy={usedBy} />
    </div>
  );
}
