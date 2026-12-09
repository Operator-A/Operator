// More room for the content on a wide screen (decided 2026-12-09, the approved mockup): the Company and department
// header shrinks once the page's content scrolls, and the sidebar folds into a rail of icons and department dots.
// Pure rules only, so `npm run check:compact` can test them without a browser. docs/control-room.md, "More room".

/** The cookie that remembers the sidebar on this browser; the layout reads it with the theme, so the first paint is right. */
export const SIDE_COOKIE = "cr_side";
/** A year: the choice is the person's, kept until they change it. */
export const SIDE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** rail: folded by the person; open: opened by the person; auto: never touched, so it folds on narrow laptops only. */
export type SideMode = "rail" | "open" | "auto";

export const parseSide = (v: string | undefined | null): SideMode => (v === "rail" || v === "open" ? v : "auto");

/** Below this width an untouched sidebar starts as the rail (decision 2 of the spec). The CSS uses the same number. */
export const AUTO_RAIL_MAX_WIDTH = 1100;

/** Whether the sidebar shows as the rail now. */
export const isRail = (mode: SideMode, width: number) => mode === "rail" || (mode === "auto" && width <= AUTO_RAIL_MAX_WIDTH);

/** The button flips what the person sees, and from then on their choice is kept whatever the width. */
export const toggledSide = (mode: SideMode, width: number): SideMode => (isRail(mode, width) ? "open" : "rail");

/** Shrinks after this many pixels of scroll, grows back under the second: the gap stops it flickering at the edge. */
export const TIGHT_AT = 40;
export const LOOSE_AT = 8;
/** The header gives back about this much height; a pane with less spare scroll than this never shrinks it, or the
 *  taller pane could pull the scroll back under LOOSE_AT and set it bouncing. */
export const MIN_ROOM = 160;

/** The next tight state for a scroll position. `room` is how far the pane can scroll (scrollHeight - clientHeight). */
export function nextTight(tight: boolean, scrollTop: number, room: number): boolean {
  if (tight) return scrollTop >= LOOSE_AT;
  return scrollTop > TIGHT_AT && room > MIN_ROOM;
}
