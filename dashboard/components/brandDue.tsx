import Link from "next/link";
import { dueLine, type BrandDue } from "@/core/brand-onboarding-rules";

// The Company page's "Finish your brand book" card (brand book onboarding slice 1, decided 2026-12-03), ported from the
// approved mockup: a ring with kept of five, the line from code, and Continue to the next step. It shows until the
// five interview sections are kept, and can't be dismissed.
export function BrandDueCard({ d }: { d: BrandDue }) {
  const pct = Math.round((d.kept / d.of) * 100);
  return (
    <section className="ov-card bd-due" aria-labelledby="bd-due-h">
      <div className="bd-ring" role="img" aria-label={`${d.kept} of ${d.of} sections kept`} style={{ background: `conic-gradient(#7C8CF8 0 ${pct}%, var(--soft) ${pct}% 100%)` }}><span>{d.kept}/{d.of}</span></div>
      <div className="bd-body">
        <div className="bd-top"><span className="bd-tag">To finish</span><b id="bd-due-h">Finish your brand book</b></div>
        <span className="bd-line">{dueLine(d)}</span>
      </div>
      <Link href={d.next?.href ?? "/?tab=brand"} className="bd-go">{d.next?.state === "draft" ? "Review the draft" : "Continue"}</Link>
    </section>
  );
}
