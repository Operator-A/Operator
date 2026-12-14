"use client";
// The phone header's title pill (decided 2026-12-14, the approved mockup): the page's name over the business and how many
// runs are working. A tap brings the page back to its top: the window, or the page's own scroller on full-height pages.
import { usePathname } from "next/navigation";
import { phoneTitle, workingLine } from "@/dashboard/phone-header-rules";

const SCROLLERS = ".dp-scroll, .dp-log, .jb";

export function PhoneTitle({ biz, working }: { biz: string; working: number }) {
  const title = phoneTitle(usePathname() ?? "/");
  const busy = workingLine(working);
  const top = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    document.querySelectorAll<HTMLElement>(SCROLLERS).forEach((el) => el.scrollTo({ top: 0, behavior: "smooth" }));
  };
  return (
    <button type="button" className="ph-ttl phone-only" onClick={top} aria-label={`${title}, back to top`}>
      <b>{title}</b>
      <span>
        <span className="ph-biz">{biz}</span>
        {busy && <><span aria-hidden="true">·</span><i className="ph-dot" aria-hidden="true" />{busy}</>}
      </span>
    </button>
  );
}
