// One render at a time for the polls (docs/speed.md rule 18, decided 2026-12-24). Browser only: imported by client
// components. Every poll that wants the page drawn again (the frame's LiveRefresher, a job's JobPulse, the Jobs map)
// asks here instead of drawing the page again itself. Asks inside REFRESH_GAP_MS of the last render become one
// render at the end of the gap, so two polls seeing one change, or steps changing one after another, cost one render.
// A page with its own poll says so (pagePoller), and the frame's poll then leaves that page to it.
import { refreshWait } from "./live-rules";

let last = 0;
let waiting: ReturnType<typeof setTimeout> | null = null;
let pollers = 0;
let latest: (() => void) | null = null;

/** Draws the page again now, or once at the end of the gap when one was drawn moments ago. */
export function askRefresh(refresh: () => void): void {
  latest = refresh;
  if (waiting) return;
  const go = () => { waiting = null; last = Date.now(); const r = latest; latest = null; r?.(); };
  const wait = refreshWait(Date.now(), last);
  if (wait === 0) go(); else waiting = setTimeout(go, wait);
}

/** A page's own poll is mounted; call the returned function when it goes. */
export function pagePoller(): () => void {
  pollers++;
  let gone = false;
  return () => { if (!gone) { gone = true; pollers--; } };
}

/** Whether the page on screen has its own poll that draws it when its steps change. */
export const pagePolling = () => pollers > 0;
