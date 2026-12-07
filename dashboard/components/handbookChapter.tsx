import Link from "next/link";
import { ABOUT, HANDBOOK_HREF, brandCards, handbookEditHref, handbookHref, nextUp, preview, sectionOf, type CardState, type Kept, type SectionId } from "@/core/handbook-rules";
import type { BrandRow } from "@/core/handbook-rules";
import { brandWalkHref } from "@/core/brand-onboarding-rules";

// A Handbook chapter (handbook slice 1; Company > Brand before it): Policies or Voice. A back link to the Handbook, a
// progress header, then the chapter's sections as cards (one column on a phone), each with its state, a preview of
// what's kept, and one button. Counts and states come from core/handbook-rules.ts.

const CHIP: Record<CardState, { cls: string; word: string }> = {
  kept: { cls: "kept", word: "Kept" }, draft: { cls: "draft", word: "Draft" }, locked: { cls: "wait", word: "Locked" }, new: { cls: "wait", word: "Not started" },
};

/** Where Start goes: the interview (slice 3), or the form for How you look. */
// an interview section starts in the walk (brand book onboarding slice 2), which moves on to the next section after Keep
const startHref = (id: SectionId) => (sectionOf(id).interview ? brandWalkHref(id) : handbookEditHref(id));

const day = (iso: string | null | undefined, tz: string) => (iso ? new Date(iso).toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" }) : "");

const BACK = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>;

export function ChapterPane({ title, about, ids, kept, drafts, keptRows, tz }: { title: string; about: string; ids: readonly SectionId[]; kept: Kept; drafts: Partial<Record<SectionId, BrandRow>>; keptRows: Partial<Record<SectionId, BrandRow>>; tz: string }) {
  const cards = brandCards(kept, drafts, ids);
  const SECTIONS = ids;
  const n = cards.filter((c) => kept[c.id]).length;
  const d = cards.filter((c) => c.state === "draft").length;
  const next = nextUp(cards);
  const cta = next ? (next.state === "draft" ? { href: handbookHref(next.id), word: `Review the ${sectionOf(next.id).title} draft` } : { href: startHref(next.id), word: sectionOf(next.id).interview ? `Start ${sectionOf(next.id).title}` : `Fill in ${sectionOf(next.id).title}` }) : null;
  return (
    <div className="dp hb bb">
      <div className="hb-sh">
        <Link href={HANDBOOK_HREF} className="hb-back" aria-label="Back to Handbook">{BACK}</Link>
        <div className="hb-hl"><span className="bb-lab">Handbook</span><h1>{title}</h1></div>
      </div>
      <section className="bb-head">
        <div className="bb-hl">
          <b className="bb-big">{n} of {SECTIONS.length} sections kept</b>
          <p>{about}</p>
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
            : <Link key={c.id} href={c.state === "new" ? startHref(c.id) : handbookHref(c.id)} className="bb-card">{body}</Link>;
        })}
      </div>
    </div>
  );
}
