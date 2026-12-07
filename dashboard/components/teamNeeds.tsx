// What needs you, team lines (hire, train and retire slice 3), as in the approved mockup's Team board: a run to rate,
// an agent that finished training, and OPERATOR's retire suggestions. A tag, a bold line, a short sub and the word for
// what to do; each opens the agent's page. Every word comes from core/lifecycle-rules.ts (lifeNeeds); this only draws.
import Link from "next/link";
import { lifeNeeds, type LifeRow } from "@/core/lifecycle-rules";
import { agentHref } from "@/dashboard/agent-page-rules";

const TAG: Record<"rate" | "ready" | "retire", string> = { rate: "t", ready: "g", retire: "o" };

export function TeamNeeds({ rows, tz }: { rows: readonly LifeRow[]; tz: string }) {
  const clock = (at: string) => new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz }).format(new Date(at));
  const { lines, moreRate } = lifeNeeds(rows, clock);
  if (!lines.length) return null;
  return (
    <section className="lf-needs" aria-labelledby="lf-needs-h">
      <h2 id="lf-needs-h">What needs you</h2>
      {lines.map((l) => (
        <Link key={`${l.kind}-${l.agentId}`} href={agentHref(l.agentId, l.kind === "rate" ? "runs" : null)} className="lf-need">
          <span className={`tg ${TAG[l.kind]}`}>{l.tag}</span><b>{l.title}</b><span className="sb">{l.sub}</span><span className="ac">{l.act}</span>
        </Link>
      ))}
      {moreRate > 0 && <p className="lf-more">and {moreRate} more {moreRate === 1 ? "run" : "runs"} to rate</p>}
    </section>
  );
}
