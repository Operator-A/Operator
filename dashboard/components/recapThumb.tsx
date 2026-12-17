// A run's recap as one row (run recaps slice 3, docs/run-recaps.md): a small thumbnail (its first picture, else its first
// number) and the recap's headline. Plain markup with no hooks, so the server lists and the Overview's client map share it.
// Code worked out the line and the thumbnail (core/recap-rules.ts recapCard); a headline from a step is the agent's words.
import type { RecapCard } from "@/core/recap-rules";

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
