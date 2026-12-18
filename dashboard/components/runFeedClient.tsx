"use client";
// The run feed's motion (run feed slice 1, decided 2026-12-18, mockup "Job run chat feed"): a line that wasn't there when
// the page last drew rises in, and a step's mark pops when its state changes. The first draw of a page animates nothing,
// so the server's markup and the browser's match; classes are added before paint, by the DOM, with no state. All of it is
// off under prefers-reduced-motion (the CSS).
import { useLayoutEffect, useRef, type ReactNode } from "react";

/** What this tab has already shown, by run: the lines (data-rise) and the marks' states (data-pop). */
const SEEN = new Map<string, Set<string>>();

export function FeedRise({ runId, sig, children }: { runId: string; sig: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const first = !SEEN.has(runId);
    const seen = SEEN.get(runId) ?? new Set<string>();
    SEEN.set(runId, seen);
    for (const n of el.querySelectorAll<HTMLElement>("[data-rise], [data-pop]")) {
      const key = n.dataset.rise ? `r:${n.dataset.rise}` : `p:${n.dataset.pop}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!first) n.classList.add(n.dataset.rise ? "rise" : "pop");
    }
  }, [runId, sig]);
  return <div ref={box} className="rf-list">{children}</div>;
}
