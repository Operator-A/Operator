"use client";
// The phone header's title pill (decided 2026-12-14, the approved mockup): the page's name over the business and how many
// runs are working. A tap brings the page back to its top: the window, or the page's own scroller on full-height pages.
// On the Overview and a job's pages (decided 2026-12-21, docs/thinking-model.md) the second line is the thinking model and
// a tap opens the switcher instead.
import { usePathname } from "next/navigation";
import { phoneTitle, workingLine } from "@/dashboard/phone-header-rules";
import { usePhoneTitleNow } from "@/dashboard/phone-title-store";
import { thinkingPill } from "@/dashboard/thinking-view";
import { ThinkingLine, useThinking } from "@/dashboard/components/thinking";

const SCROLLERS = ".dp-scroll, .dp-log, .jb";

export function PhoneTitle({ biz, working }: { biz: string; working: number }) {
  // a page may name itself (a saved job's chat names the job and what isn't saved yet)
  const own = usePhoneTitleNow();
  const path = usePathname();
  const title = own?.title ?? phoneTitle(path ?? "/");
  const busy = own ? null : workingLine(working);
  const think = useThinking();
  if (think && thinkingPill(path ?? "/")) {
    return (
      <button type="button" className="ph-ttl phone-only" onClick={() => think.open()} aria-haspopup="dialog" aria-label={`${title}. Thinking with ${think.label}, ${think.effort}. Change`}>
        <b>{title}</b>
        <ThinkingLine />
      </button>
    );
  }
  const top = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    document.querySelectorAll<HTMLElement>(SCROLLERS).forEach((el) => el.scrollTo({ top: 0, behavior: "smooth" }));
  };
  return (
    <button type="button" className="ph-ttl phone-only" onClick={top} aria-label={`${title}, back to top`}>
      <b>{title}</b>
      <span>
        <span className="ph-biz">{own?.sub ?? biz}</span>
        {busy && <><span aria-hidden="true">·</span><i className="ph-dot" aria-hidden="true" />{busy}</>}
      </span>
    </button>
  );
}
