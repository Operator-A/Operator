"use client";
// The shrinking header (decided 2026-12-09, the approved mockup; docs/control-room.md, "More room"): on the Company and
// department pages only the pane scrolls, so this watches that pane and marks the page frame `data-tight` once it has
// scrolled. CSS does the rest (the Ask bar slides into the header row, the title drops to one line), on wide screens
// only. One passive listener and an attribute: no React state, so a scroll never re-renders anything.
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { nextTight } from "@/dashboard/compact-rules";

const PANES = ".dp-scroll, .dp-log";

export function CompactWatch() {
  const ref = useRef<HTMLSpanElement>(null);
  const path = usePathname();
  useEffect(() => {
    const main = ref.current?.parentElement;
    if (!main) return;
    let tight = false;
    const set = (t: boolean) => { if (t !== tight) { tight = t; main.toggleAttribute("data-tight", t); } };
    set(false);
    const onScroll = (e: Event) => {
      const pane = e.target;
      if (!(pane instanceof HTMLElement) || !pane.matches(PANES) || !main.contains(pane)) return;
      set(nextTight(tight, pane.scrollTop, pane.scrollHeight - pane.clientHeight));
    };
    // a new tab starts at its top, so the header grows back with it
    const onClick = (e: MouseEvent) => { if ((e.target as Element | null)?.closest?.(".dp-tabs a")) set(false); };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    main.addEventListener("click", onClick);
    return () => { document.removeEventListener("scroll", onScroll, { capture: true }); main.removeEventListener("click", onClick); main.removeAttribute("data-tight"); };
  }, [path]);
  return <span ref={ref} hidden />;
}
