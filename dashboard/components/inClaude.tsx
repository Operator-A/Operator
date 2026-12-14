"use client";
// A job step a Claude task is doing (decided 2026-12-14, to the approved mockup's "In Claude" box): how long since OPERATOR
// started it, ticking each second, and a link to the session on claude.ai. The job page's own pulse redraws the page when
// finish_run lands, so this box only keeps time. Nothing here changes the step.
import { useEffect, useState } from "react";
import { FINISH, elapsedWords } from "@/core/routine-rules";

export function InClaude({ task, url, firedAt, finishedAt, going }: { task: string; url: string; firedAt: string; finishedAt: string | null; going: boolean }) {
  const start = Date.parse(firedAt);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!going) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [going]);
  const end = finishedAt ? Date.parse(finishedAt) : now;
  const took = Number.isNaN(start) ? null : elapsedWords(end - start);
  return (
    <div className={`jb-inner jb-claude${going ? " live" : ""}`} role={going ? "status" : undefined} aria-live={going ? "polite" : undefined}>
      <div className="jb-row wrap">
        <span className="jb-chip claude">{going ? `In Claude${took ? ` · ${took}` : ""}` : `${took ?? "Some time"} in Claude`}</span>
        <span className="jb-grow" />
        <a href={url} target="_blank" rel="noopener noreferrer" className="jb-btn">Open session</a>
      </div>
      {going && <span>{task} is working in Claude with its own connectors. The job goes on by itself when it sends its result back (OPERATOR waits up to {FINISH.withinHours} hours).</span>}
    </div>
  );
}
