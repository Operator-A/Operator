import Link from "next/link";
import { CHAPTERS, chapterLink, chapterState, preview, waitingList, type BrandRow, type CardState, type Kept, type SectionId } from "@/core/handbook-rules";
import type { RulePage } from "@/core/rule-page-rules";
import { productsLine } from "@/core/product-facts-rules";
import { ActionButton } from "@/dashboard/components/client";
import { confirmStillTrue, keepBrand } from "@/dashboard/brandActions";
import { DeptTiles } from "@/dashboard/components/rules";

// The Handbook page's view (handbook slice 1, docs/handbook.md), to the approved mockup's "Handbook (desktop)" and
// "Handbook (phone)": what every agent reads, as chapter cards (About us, Products and prices, Policies, Voice), then the
// Departments (saved rules slice 1, docs/rules.md: one tile per job label, to its rules page), then every draft waiting for
// the owner's Keep and, from slice 4, every kept section the owner hasn't looked at in 90 days, with "Yes, still true".

const SEG: Record<CardState, string> = { kept: "k", draft: "d", new: "", locked: "" };

type Depts = { tiles: { key: string; name: string; jobs: string[]; page: RulePage | null }[]; missing: boolean; waiting?: Record<string, number> };

export function HandbookView({ kept, drafts, stale, owner, products, depts }: { kept: Kept; drafts: Partial<Record<SectionId, BrandRow>>; stale: Partial<Record<SectionId, { id: string; days: number }>>; owner: boolean; depts: Depts; products: { productCollections: readonly string[]; productFields: readonly string[]; offerTerms: string | null } }) {
  const waiting = waitingList(drafts, stale);
  const staleIds = new Set(Object.keys(stale));
  const n = waiting.length;
  return (
    <div className="dp hb">
      <div className="hb-head">
        <div className="hb-hl">
          <h1>Handbook</h1>
          <p>What every agent reads. Nothing counts until you keep it.</p>
        </div>
        {n > 0 && (
          <a href="#waiting" className="hb-wait">
            <span className="hb-wait-t"><b>{n} edit{n === 1 ? "" : "s"} wait{n === 1 ? "s" : ""} for you</b><span className="hb-wait-s">{waiting.map((w) => w.what.split(":")[0]).join(", ")}</span></span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
          </a>
        )}
      </div>

      <div className="hb-grid">
        {CHAPTERS.map((c) => {
          if (c.id === "departments") return null;
          const st = chapterState(c, kept, drafts, products.productCollections.length, staleIds);
          const href = chapterLink(c.id);
          const line = c.id === "about" ? preview("about", kept.about) || c.sub : c.id === "voice" ? [kept.story?.line ? `“${String(kept.story.line)}”` : "", c.sub].filter(Boolean).join(" ") : c.id === "products" ? productsLine(products) : c.sub;
          const foot = c.id === "products" ? "Read live from Shopify on every run"
            : c.id === "about" ? (kept.about ? `${Object.keys(kept.about).length} of 4 fields` : "A short interview or form")
            : c.id === "voice" ? "Why, who, story, sound, topics, look" : null;
          const body = (
            <>
              <span className="hb-ct"><b>{c.title}</b><span className={`hb-chip ${st.chip.cls}`}>{st.chip.word}</span></span>
              <span className="hb-cl">{line}</span>
              {c.id === "policies"
                ? <span className="hb-bar" role="img" aria-label={`${st.kept} of ${st.of} kept`}>{st.bar.map((b, i) => <i key={i} className={SEG[b]} />)}</span>
                : foot && <span className="hb-cf">{foot}</span>}
            </>
          );
          const cls = `hb-card${st.drafts ? " hot" : ""}${c.soon ? " soon" : ""}`;
          return href ? <Link key={c.id} href={href} className={cls}>{body}</Link> : <div key={c.id} className={cls}>{body}</div>;
        })}
      </div>

      <DeptTiles tiles={depts.tiles} missing={depts.missing} waiting={depts.waiting ?? {}} />

      <section id="waiting" className="hb-panel" aria-label="Waiting for you">
        <b className="hb-h">Waiting for you</b>
        {n === 0 && <p className="hb-none">Nothing waits. When you, Claude or an agent drafts a section, it shows here until you keep it. So does a section you haven’t looked at in 90 days.</p>}
        {waiting.map((w) => (
          <div key={w.id} className="hb-row">
            <span className="hb-rt"><b>{w.what}</b><span>{w.who}</span></span>
            <Link href={w.href} className="hb-look">Look</Link>
            {w.button === "Keep"
              ? <ActionButton className="hb-keep" action={keepBrand.bind(null, w.id)} disabled={!owner} title={owner ? undefined : "Only an owner can keep a draft"}>Keep</ActionButton>
              : <ActionButton className="hb-keep" action={confirmStillTrue.bind(null, w.id)} disabled={!owner} title={owner ? undefined : "Only an owner can confirm it"}>Yes, still true</ActionButton>}
          </div>
        ))}
      </section>
    </div>
  );
}
