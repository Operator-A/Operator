import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getCrewFloor, requireSession } from "@/dashboard/data";
import { CONN_BY_ID, isConnId } from "@/dashboard/connections";
import { connPage } from "@/dashboard/connection-page";
import { tabOf } from "@/core/connection-tools-rules";
import { ConnectionPage } from "@/dashboard/components/connectionPage";
import { SignIns } from "@/dashboard/components/connectionSignIns";
import { SkelPane } from "@/dashboard/components/skeletons";
import { atLeast } from "@/core/roles";

// a setup check (card 281) runs on the Sign-ins tab after its button answers, inside this request's time
export const maxDuration = 300;

// One connection's own page (docs/connections.md, connections at a glance, decided 2026-12-05), in place of
// the pane beside the grid: Tools lists every tool its sign-ins reach, who has each and how (the owner sets it there); Sign-ins (?tab=signins)
// holds Connect, keys and pickers. The tools read in one round; the sign-ins call their services, so they stream
// in behind a skeleton (docs/speed.md). Connect and its callback live under the sign-in's own id beside this page.
export default async function Connection({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; problem?: string; connected?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!isConnId(id)) notFound();
  const c = CONN_BY_ID[id];
  const floor = getCrewFloor();
  const [f, me, d] = await Promise.all([floor, requireSession(), connPage(c, floor)]);
  const tab = tabOf(sp.tab);
  const note = sp.problem ? { ok: false, text: sp.problem.slice(0, 300) } : sp.connected ? { ok: true, text: `Connected. Pick what each agent may do on the Tools tab${c.mcp === "klaviyo" ? ", and pick the list Email list size counts below" : ""}.` } : null;
  return (
    <ConnectionPage d={d} f={f} tab={tab} canSet={atLeast(me.role, "owner")}
      signIns={<Suspense fallback={<SkelPane />}><SignIns c={c} f={f} role={me.role} note={note} /></Suspense>} />
  );
}
