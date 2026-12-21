"use client";
// Shown the moment a Control Room link is clicked, while the next page renders on the server (card 201, docs/speed.md).
// The sidebar and top bar stay as they are: this fills only the main column. It is also the line Next.js pre-loads
// dynamic pages up to, so a click never waits on a blank pause. The Overview gets its own frame, the map or the feed as
// the link asks (decided 2026-12-15; the feed replaced the list, decided 2026-12-21); a page without a loading screen of its own gets the plain frame below.
import { usePathname, useSearchParams } from "next/navigation";
import { OverviewSkel } from "@/dashboard/components/pageSkels";

export default function Loading() {
  const path = usePathname();
  const v = useSearchParams().get("view");
  const view = v === "feed" || v === "list" ? "feed" : "map";
  if (path === "/") return <OverviewSkel view={view} />;
  return (
    <div className="skel-page" role="status" aria-live="polite" aria-label="Loading">
      <div className="skel skel-title" />
      <div className="skel skel-line" style={{ width: "42%" }} />
      <div className="skel-grid">
        <div className="skel skel-card" />
        <div className="skel skel-card" />
        <div className="skel skel-card" />
      </div>
      <div className="skel skel-card tall" />
    </div>
  );
}
