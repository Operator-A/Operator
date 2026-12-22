// A run's recap as one row (run recaps slice 3, docs/run-recaps.md): a small thumbnail (its first picture, else its first
// number) and the recap's headline. Plain markup with no hooks, so the server lists and the Overview's client map share it.
// Code worked out the line and the thumbnail (core/recap-rules.ts recapCard); a headline from a step is the agent's words.
import type { RecapCard } from "@/core/recap-rules";
import type { SummaryMark } from "@/core/run-summary-rules";

const MARK: Readonly<Record<SummaryMark, { say: string; d: string }>> = {
  did: { say: "Did", d: "M5 12l5 5 9-10" },
  not: { say: "Didn’t", d: "M6 12h12" },
  gap: { say: "Got in the way", d: "M12 6v7M12 18h.01" },
};

/** A run's lines, each with its mark (did, didn't, a gap): the Feed card's and the Recap header's (clearer run cards). */
export function RunLines({ lines }: { lines: readonly { mark: SummaryMark; text: string }[] }) {
  if (!lines.length) return null;
  return (
    <ul className="of-lines">
      {lines.map((l, i) => (
        <li key={i}>
          <span className={`of-mark ${l.mark}`} role="img" aria-label={MARK[l.mark].say}><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={MARK[l.mark].d} /></svg></span>
          <span>{l.text}</span>
        </li>
      ))}
    </ul>
  );
}

export function RecapThumb({ card, size = "m" }: { card: RecapCard | null | undefined; size?: "s" | "m" }) {
  const t = card?.thumb;
  if (!t) return <span className={`rc-thumb ${size} none`} aria-hidden="true" />;
  if (t.kind === "picture") return t.url
    // eslint-disable-next-line @next/next/no-img-element -- a short signed link from the private bucket, not a static asset
    ? <img className={`rc-thumb ${size}`} src={t.url} alt="" loading="lazy" decoding="async" />
    : <span className={`rc-thumb ${size} none`} aria-hidden="true" />;
  return <span className={`rc-thumb ${size} num`} title={t.label}><b>{t.value}</b><i>{t.label}</i></span>;
}

/** The thumbnail and the headline, in one line. */
export function RecapLine({ card, size = "m" }: { card: RecapCard | null | undefined; size?: "s" | "m" }) {
  if (!card) return null;
  return <span className={`rc-row ${size}`}><RecapThumb card={card} size={size} /><span className="rc-row-t">{card.line}</span></span>;
}
