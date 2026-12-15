"use client";
// Bottom sheets on a phone (decided 2026-12-15): a tap that closes something never also taps what sits under it, and a
// swipe down closes a sheet. The touch handling is in dashboard/sheet-touch.ts; this is its React side.
import { useCallback, useEffect, useRef } from "react";
import { swipeDown } from "@/dashboard/sheet-touch";

export { closeOnPressOutside, holdNextTap } from "@/dashboard/sheet-touch";

/** Swipe down to close a bottom sheet. Put the returned ref on the element that slides (the sheet itself); it works from
 *  the moment that element is drawn, in a portal or not. `media`: only where the element is drawn as a bottom sheet. */
export function useSwipeDown<T extends HTMLElement>({ onClose, media }: { onClose: () => void; media?: string }): (el: T | null) => (() => void) | undefined {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  return useCallback((el: T | null) => (el ? swipeDown(el, () => close.current(), media) : undefined), [media]);
}
