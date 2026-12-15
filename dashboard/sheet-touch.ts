// Bottom sheets on a phone (decided 2026-12-15): two touch rules every sheet in the app follows.
// 1. A tap that closes something never also taps what sits under it. A layer that closes when a finger goes DOWN outside
//    it (Radix Select's sheet, the top bar's panels) is gone before the finger lifts, so the phone's click lands on
//    whatever was beneath: a field on the step sheet under the "Who does it" list, a link under the bell's panel.
//    `holdNextTap()` swallows that one tap: the touch's end (so no field takes focus) and the click that follows.
// 2. Swipe down to close. `swipeDown` lets the sheet follow the finger down from its grab handle, or from anywhere
//    once its list is scrolled to the top; let go past a quarter of its height (or with a flick) and it slides away and
//    closes, short of that and it springs back. Native listeners, not React's: a sheet drawn in a portal (the Select's
//    list, Add a read) bubbles React events up to the sheet under it, and only the top sheet may move.
// The DOM side, with no React, so check:sheet-touch runs it in Chromium with real touches; the hook is in
// components/sheetTouch.ts.
const HOLD_MS = 700;

/** Swallow the end of the touch that is closing a layer, and the click a phone makes from it. Called while that touch
 *  is still down; `lifted` when it has already ended (only a stray click can follow then). */
export function holdNextTap(lifted = false) {
  if (typeof window === "undefined") return;
  const opts = { capture: true, passive: false } as const;
  const stop = (e: Event) => { if (e.cancelable) e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };
  const onEnd = (e: Event) => { stop(e); window.removeEventListener("touchend", onEnd, opts); };
  const onClick = (e: Event) => { stop(e); done(); };
  const done = () => {
    window.removeEventListener("touchend", onEnd, opts);
    window.removeEventListener("click", onClick, opts);
    clearTimeout(t);
  };
  if (!lifted) window.addEventListener("touchend", onEnd, opts);
  window.addEventListener("click", onClick, opts);
  const t = setTimeout(done, lifted ? 350 : HOLD_MS);
}

/** Close on a pointer that went down outside, without the same tap reaching what is under it (a finger only: a mouse's
 *  click lands where its press began, which the open layer had blocked). */
export function closeOnPressOutside(e: { pointerType?: string } | Event) {
  const kind = (e as { pointerType?: string }).pointerType ?? ((e as CustomEvent<{ originalEvent?: PointerEvent }>).detail?.originalEvent?.pointerType);
  if (kind && kind !== "mouse") holdNextTap();
}

const START = 8; // px down before it counts as a drag and not a tap or a scroll
const FLICK = 0.6; // px per ms

/** Let a bottom sheet follow a finger down and close past a quarter of its height or on a flick. `close` is read when it
 *  closes; `media`, when given, must match at the touch's start. Returns the cleanup. */
export function swipeDown(el: HTMLElement, close: () => void, media?: string): () => void {
  let y0 = 0, dy = 0, py = 0, pt = 0, v = 0, can = false, drag = false, gone = false;
  const reset = () => { el.style.transition = ""; el.style.transform = ""; el.style.animation = ""; };
  // the scrollers between the finger and the sheet: dragging starts only once they are all at their top
  const atTop = (target: HTMLElement) => {
    for (let n: HTMLElement | null = target; n; n = n === el ? null : n.parentElement) {
      if (n.scrollTop > 0 && n.scrollHeight > n.clientHeight + 1) return false;
    }
    return true;
  };
  const down = (e: TouchEvent) => {
    if (gone || e.touches.length !== 1 || (media && !window.matchMedia(media).matches)) { can = false; return; }
    const t = e.target as HTMLElement;
    // a field keeps its own touch (moving the caret, picking text)
    can = !t.closest("input, textarea, select, [contenteditable='true'], iframe") && atTop(t);
    y0 = py = e.touches[0].clientY; pt = e.timeStamp; dy = 0; v = 0; drag = false;
  };
  const move = (e: TouchEvent) => {
    if (!can) return;
    const y = e.touches[0].clientY;
    dy = y - y0;
    if (e.timeStamp > pt) { v = (y - py) / (e.timeStamp - pt); py = y; pt = e.timeStamp; } // speed at the end, for a flick
    if (!drag) {
      if (dy < -2) { can = false; return; } // a scroll up the list
      if (dy < START) return;
      drag = true;
      el.style.animation = "none";
      el.style.transition = "none";
    }
    if (e.cancelable) e.preventDefault();
    el.style.transform = `translateY(${dy - START}px)`;
  };
  const up = () => {
    if (!drag) { can = false; return; }
    drag = false; can = false;
    holdNextTap(true); // the lift that ends a drag is not a tap on a row
    if (dy > Math.min(160, el.offsetHeight / 4) || (v > FLICK && dy > 30)) {
      gone = true;
      el.style.transition = "transform .2s cubic-bezier(.3, 0, .8, .15)";
      el.style.transform = "translateY(105%)";
      setTimeout(() => { gone = false; close(); setTimeout(reset, 80); }, 190); // a sheet that stays drawn (hidden) opens in place next time
    } else {
      el.style.transition = "transform .25s cubic-bezier(.2, .8, .2, 1)";
      el.style.transform = "";
      // its rise animation stays off, or it would play again
      setTimeout(() => { if (!drag) { el.style.transition = ""; el.style.transform = ""; } }, 260);
    }
  };
  el.addEventListener("touchstart", down, { passive: true });
  el.addEventListener("touchmove", move, { passive: false });
  el.addEventListener("touchend", up);
  el.addEventListener("touchcancel", up);
  return () => {
    el.removeEventListener("touchstart", down);
    el.removeEventListener("touchmove", move);
    el.removeEventListener("touchend", up);
    el.removeEventListener("touchcancel", up);
  };
}
