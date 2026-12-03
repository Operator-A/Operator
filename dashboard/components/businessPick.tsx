"use client";
// A business menu row's button (business switcher slice 1): dims at once while the switch posts, so a tap shows
// before the other business's page arrives (docs/speed.md).
import { useFormStatus } from "react-dom";

export function BusinessPick({ current, children }: { current: boolean; children: React.ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={"biz-row" + (current ? " on" : "")} role="menuitemradio" aria-checked={current} aria-busy={pending} disabled={current || pending}>
      {children}
    </button>
  );
}
