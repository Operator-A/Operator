"use client";
// Shown the moment a Control Room link is clicked, while the next page renders on the server
// (card 201, docs/speed.md). The sidebar, top bar and Avery's chat stay as they are: this fills
// only the main column. It is also the line Next.js pre-loads dynamic pages up to, so a click
// never waits on a blank pause. The Overview gets the full-height frame (DeptSkel); on a phone the
// frame's own floating pill header stays above it while it loads (decided 2026-12-14).
import { usePathname } from "next/navigation";
import { DeptSkel } from "@/dashboard/components/skeletons";

export default function Loading() {
  if (usePathname() === "/") return <DeptSkel />;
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
