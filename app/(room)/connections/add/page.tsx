import Link from "next/link";
import { requireSession } from "@/dashboard/data";
import { AddServerCard } from "@/dashboard/components/CustomServers";
import { knownServer } from "@/core/connector-rules";
import { controlsOn } from "@/dashboard/session";

// Add a server by its address (docs/custom-servers.md), on a page of its own (connections at a glance slice 5) in
// place of the pane beside the grid. `known` is a server from the list in code, picked on Find a tool.
export default async function AddServer({ searchParams }: { searchParams: Promise<{ known?: string }> }) {
  const [sp] = await Promise.all([searchParams, requireSession()]);
  return (
    <div className="cx">
      <Link href="/connections" className="cx-back"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>Connections</Link>
      <AddServerCard controls={controlsOn()} known={knownServer(sp.known)} />
    </div>
  );
}
