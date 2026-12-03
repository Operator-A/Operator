import Link from "next/link";
import { ABOUT, SECTIONS, brandCards, brandEditHref, brandHref, nextUp, preview, sectionOf, type CardState, type Kept, type SectionId } from "@/core/brand-rules";
import type { BrandRow } from "@/core/brand-rules";
import { brandWalkHref } from "@/core/brand-onboarding-rules";

// Company > Brand (docs/brand-book.md, slice 2), to the approved mockup's Brand tab: a progress header, then the six
// sections as cards in a 3 by 2 grid (one column on a phone), each with its state, a preview of what's kept, and one
// button. Counts and states come from core/brand-rules.ts.

const CHIP: Record<CardState, { cls: string; word: string }> = {
  kept: { cls: "kept", word: "Kept" }, draft: { cls: "draft", word: "Draft" }, locked: { cls: "wait", word: "Locked" }, new: { cls: "wait", word: "Not started" },
};

/** Where Start goes: the interview (slice 3), or the form for How you look. */
// an interview section starts in the walk (brand book onboarding slice 2), which moves on to the next section after Keep
const startHref = (id: SectionId) => (sectionOf(id).interview ? brandWalkHref(id) : brandEditHref(id));

const day = (iso: string | null | undefined, tz: string) => (iso ? new Date(iso).toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" }) : "");

export function BrandPane({ kept, drafts, keptRows, tz }: { kept: Kept; drafts: Partial<Record<SectionId, BrandRow>>; keptRows: Partial<Record<SectionId, BrandRow>>; tz: string }) {
  const cards = brandCards(kept, drafts);
  const n = cards.filter((c) => kept[c.id]).length;
  const d = cards.filter((c) => c.state === "draft").length;
  const next = nextUp(cards);
  const cta = next ? (next.state === "draft" ? { href: brandHref(next.id), word: `Review the ${sectionOf(next.id).title} draft` } : { href: startHref(next.id), word: sectionOf(next.id).interview ? `Start ${sectionOf(next.id).title}` : `Fill in ${sectionOf(next.id).title}` }) : null;
  return (
    <div className="dp-scroll bb">
      <section className="bb-head">
        <div className="bb-hl">
          <span className="bb-lab">Your brand book</span>
          <b className="bb-big">{n} of {SECTIONS.length} sections kept</b>
          <p>Every agent reads the kept sections on each run. Drafts wait here until you keep them.</p>
          <div className="bb-bar" role="img" aria-label={`${n} kept, ${d} waiting as drafts, of ${SECTIONS.length}`}>
            <i style={{ width: `${(n / SECTIONS.length) * 100}%` }} /><i className="d" style={{ width: `${(d / SECTIONS.length) * 100}%` }} />
          </div>
        </div>
        {cta && <div className="bb-hr"><Link href={cta.href} className="bb-btn dark big">{cta.word}</Link></div>}
      </section>
      <div className="bb-grid">
        {cards.map((c) => {
          const s = sectionOf(c.id), chip = CHIP[c.state], draft = drafts[c.id], row = keptRows[c.id];
          const line = preview(c.id, kept[c.id]);
          const body = (
            <>
              <div className="bb-top"><span className={`bb-num ${c.state === "kept" ? "k" : c.state === "draft" ? "d" : ""}`}>{s.n}</span><span className={`bb-chip ${chip.cls}`}>{chip.word}</span></div>
              <div><b className="bb-ttl">{s.title}</b><span className="bb-sub">{s.sub}</span></div>
              {line ? <p className="bb-q">{line}</p> : null}
              <p>{c.state === "draft" ? "A draft is waiting. Nothing changes for agents until you keep it." : line ? null : ABOUT[c.id]}</p>
              <div className="bb-foot">
                <span className="bb-meta">{c.state === "locked" ? `Opens when ${c.waits.join(" and ")} ${c.waits.length === 1 ? "is" : "are"} kept` : draft ? `Drafted ${day(draft.created_at, tz)}` : row ? `Kept ${day(row.kept_at, tz)} · version ${row.version}` : s.interview ? "Not started" : "A short form"}</span>
                {c.state !== "locked" && <span className={`bb-btn${c.state === "draft" ? " dark" : ""}`}>{c.state === "draft" ? "Review draft" : c.state === "kept" ? "Open" : "Start"}</span>}
              </div>
            </>
          );
          return c.state === "locked"
            ? <div key={c.id} className="bb-card locked">{body}</div>
            : <Link key={c.id} href={c.state === "new" ? startHref(c.id) : brandHref(c.id)} className="bb-card">{body}</Link>;
        })}
      </div>
    </div>
  );
}
